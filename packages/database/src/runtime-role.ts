import { parseArgs } from "node:util";

import { loadConfig } from "@ecosystem/config";
import { setLogPolicy, type Logger } from "@ecosystem/logging";
import { sql } from "drizzle-orm";

import type { Database } from "./client.js";
import { closeDatabase, createDatabase } from "./client.js";
import { maintenanceEnv, type CliIo } from "./commands.js";

// The runtime role (migration 0008): the API and the workers connect as login
// roles that are members of ecosystem_runtime, which owns nothing and holds
// only the privileges the runtime needs. Migrations and administrative
// commands connect as the tables' owner, through DATABASE_URL of an operator.

/** A refused runtime-role operation. Its messages are fixed text, with no values. */
export class RuntimeRoleError extends Error {
  static {
    this.prototype.name = "RuntimeRoleError";
    setLogPolicy(this, { category: "database", safeMessage: true });
  }
}

/** The NOLOGIN role that holds the runtime's privileges. */
export const RUNTIME_ROLE = "ecosystem_runtime";

const LOGIN_NAME = /^[a-z][a-z0-9_]{2,62}$/;
const MINIMUM_PASSWORD_LENGTH = 24;

/**
 * Creates a login role that is a member of the runtime role and nothing
 * else: no superuser, no CREATEDB or CREATEROLE, no replication, no bypass of
 * row security. Administrators only (it needs CREATEROLE). The password is
 * never logged or returned.
 */
export async function createRuntimeLogin(
  database: Database,
  name: string,
  password: string,
): Promise<void> {
  if (!LOGIN_NAME.test(name) || name === RUNTIME_ROLE) {
    throw new RuntimeRoleError(
      "A runtime login's name is 3 to 63 lower-case letters, digits and underscores, starting with a letter.",
    );
  }
  if (password.length < MINIMUM_PASSWORD_LENGTH) {
    throw new RuntimeRoleError(
      `A runtime login's password has at least ${String(MINIMUM_PASSWORD_LENGTH)} characters.`,
    );
  }
  const client = await database.$client.connect();
  try {
    await client.query(
      `CREATE ROLE ${client.escapeIdentifier(name)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD ${client.escapeLiteral(password)} IN ROLE ${RUNTIME_ROLE}`,
    );
  } finally {
    client.release();
  }
}

/** What the connection's role may do, for the runtime's startup check. */
export interface ConnectionRole {
  readonly role: string;
  readonly superuser: boolean;
  readonly bypassesRowSecurity: boolean;
  readonly createsRoles: boolean;
  /** Tables, functions and sequences in the public schema that the role owns. */
  readonly ownedObjects: number;
  readonly runtimeMember: boolean;
}

export async function describeConnectionRole(database: Database): Promise<ConnectionRole> {
  const rows = await database.execute<{
    role: string;
    superuser: boolean;
    bypass: boolean;
    createrole: boolean;
    owned: number;
    member: boolean;
  }>(sql`
    select r.rolname as role, r.rolsuper as superuser, r.rolbypassrls as bypass,
           r.rolcreaterole as createrole,
           ((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relowner = r.oid)
            + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proowner = r.oid))::int as owned,
           exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid
                    where g.rolname = ${RUNTIME_ROLE} and m.member = r.oid) as member
      from pg_roles r where r.rolname = current_user`);
  const row = rows.rows[0];
  if (row === undefined) {
    throw new RuntimeRoleError("The connection's role could not be described.");
  }
  return {
    role: row.role,
    superuser: row.superuser,
    bypassesRowSecurity: row.bypass,
    createsRoles: row.createrole,
    ownedObjects: row.owned,
    runtimeMember: row.member,
  };
}

/** Why a connection's role is unfit for the runtime: fixed codes, empty when it is fit. */
export function runtimeRoleProblems(role: ConnectionRole): string[] {
  const problems: string[] = [];
  if (role.superuser) {
    problems.push("superuser");
  }
  if (role.bypassesRowSecurity) {
    problems.push("bypasses-row-security");
  }
  if (role.createsRoles) {
    problems.push("creates-roles");
  }
  if (role.ownedObjects > 0) {
    problems.push("owns-schema-objects");
  }
  if (!role.runtimeMember) {
    problems.push("not-a-runtime-member");
  }
  return problems;
}

/**
 * The startup check of a runtime process (the API, a worker): in production
 * it must connect as a login of the runtime role, or it refuses to start
 * (returns false, having logged why). Elsewhere, a connection unfit for
 * production is logged and allowed, for local development.
 */
export async function checkRuntimeRole(
  database: Database,
  logger: Logger,
  production: boolean,
): Promise<boolean> {
  const problems = runtimeRoleProblems(await describeConnectionRole(database));
  if (problems.length === 0) {
    logger.info("connected as a login of the runtime role");
    return true;
  }
  if (production) {
    logger.fatal(
      { problems },
      "refusing to start: in production a runtime process connects as a login of the runtime role",
    );
    return false;
  }
  logger.warn({ problems }, "not connected as a login of the runtime role: unfit for production");
  return true;
}

export interface RuntimeLoginIo extends CliIo {
  readonly args: readonly string[];
  readonly stdin: AsyncIterable<string | Buffer>;
}

/** Reads the first line of piped standard input. */
async function readFirstLine(stdin: AsyncIterable<string | Buffer>): Promise<string> {
  let text = "";
  for await (const chunk of stdin) {
    text += String(chunk);
    if (text.includes("\n")) {
      break;
    }
  }
  return text.split(/\r?\n/, 1)[0] ?? "";
}

/**
 * `pnpm db:create-runtime-login --name <role>`: creates a login for the API or
 * a worker as a member of the runtime role, with the password read from
 * standard input. Run as an administrator (the owner's DATABASE_URL).
 */
export async function createRuntimeLoginCommand(io: RuntimeLoginIo): Promise<void> {
  let name: string | undefined;
  try {
    name = parseArgs({
      args: [...io.args],
      options: { name: { type: "string" } },
      strict: true,
      allowPositionals: false,
    }).values.name;
  } catch {
    name = undefined;
  }
  if (name === undefined) {
    throw new RuntimeRoleError(
      "Usage: db:create-runtime-login --name <role> (the password on standard input).",
    );
  }
  const password = await readFirstLine(io.stdin);
  const config = loadConfig(maintenanceEnv, io.env);
  const database = createDatabase({ url: config.DATABASE_URL, applicationName: "ecosystem-admin" });
  try {
    await createRuntimeLogin(database, name, password);
    io.stdout.write(`Created the runtime login ${name}, a member of ${RUNTIME_ROLE}.\n`);
  } finally {
    await closeDatabase(database);
  }
}
