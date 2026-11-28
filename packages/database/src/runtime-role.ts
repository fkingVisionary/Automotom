import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { parseArgs } from "node:util";

import { loadConfig } from "@ecosystem/config";
import { setLogPolicy, type Logger } from "@ecosystem/logging";
import { sql } from "drizzle-orm";

import type { Database } from "./client.js";
import { closeDatabase, createDatabase } from "./client.js";
import { maintenanceEnv, type CliIo } from "./commands.js";

// The runtime roles (migrations 0008, 0010 and 0012). The API's logins are
// members of ecosystem_runtime, which queues executions, requests
// verifications and reads; the workers' logins are members of
// ecosystem_worker, the only role that records attempts and results; the
// evaluation service's logins are members of ecosystem_evaluator, the only
// role that records evaluations, and that changes an agent only to retire it
// as an evaluation decided. None owns anything, and a login holds one of them.
// Migrations and administrative commands connect as the tables' owner,
// through an operator's DATABASE_URL.

/** A refused runtime-role operation. Its messages are fixed text, with no values. */
export class RuntimeRoleError extends Error {
  static {
    this.prototype.name = "RuntimeRoleError";
    setLogPolicy(this, { category: "database", safeMessage: true });
  }
}

/** The NOLOGIN role that holds the API's privileges. */
export const RUNTIME_ROLE = "ecosystem_runtime";

/** The NOLOGIN role that holds the workers' privileges. */
export const WORKER_ROLE = "ecosystem_worker";

/** The NOLOGIN role that holds the evaluation service's privileges. */
export const EVALUATOR_ROLE = "ecosystem_evaluator";

/** Which runtime a login is for: the API, a research worker, or the evaluation service. */
export type RuntimeKind = "api" | "worker" | "evaluator";

export const RUNTIME_KINDS: readonly RuntimeKind[] = ["api", "worker", "evaluator"];

const ROLE_OF: Readonly<Record<RuntimeKind, string>> = {
  api: RUNTIME_ROLE,
  worker: WORKER_ROLE,
  evaluator: EVALUATOR_ROLE,
};

const NOT_A_LOGIN_OF: Readonly<Record<RuntimeKind, string>> = {
  api: "not-an-api-login",
  worker: "not-a-worker-login",
  evaluator: "not-an-evaluator-login",
};

const LOGIN_NAME = /^[a-z][a-z0-9_]{2,62}$/;
const MINIMUM_PASSWORD_LENGTH = 24;
/** Printable ASCII without spaces: SASLprep leaves such a password unchanged. */
const PASSWORD_CHARACTERS = /^[\x21-\x7e]+$/;

/**
 * The SCRAM-SHA-256 verifier PostgreSQL stores for a password (RFC 5802,
 * RFC 7677): computed here, so that the password itself is never sent to the
 * server, where a statement can be logged.
 */
export function scramVerifier(
  password: string,
  salt: Buffer = randomBytes(16),
  iterations = 4096,
): string {
  const salted = pbkdf2Sync(Buffer.from(password, "utf8"), salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${String(iterations)}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

/**
 * Creates a login role that is a member of one runtime role and nothing
 * else: no superuser, no CREATEDB or CREATEROLE, no replication, no bypass of
 * row security. Administrators only (it needs CREATEROLE). The password is
 * sent only as its SCRAM verifier, and is never logged or returned.
 */
export async function createRuntimeLogin(
  database: Database,
  name: string,
  password: string,
  kind: RuntimeKind,
): Promise<void> {
  if (!LOGIN_NAME.test(name) || Object.values(ROLE_OF).includes(name)) {
    throw new RuntimeRoleError(
      "A runtime login's name is 3 to 63 lower-case letters, digits and underscores, starting with a letter.",
    );
  }
  if (password.length < MINIMUM_PASSWORD_LENGTH || !PASSWORD_CHARACTERS.test(password)) {
    throw new RuntimeRoleError(
      `A runtime login's password has at least ${String(MINIMUM_PASSWORD_LENGTH)} printable ASCII characters and no spaces.`,
    );
  }
  if (!RUNTIME_KINDS.includes(kind)) {
    throw new RuntimeRoleError(
      "A runtime login is for the API, a worker or the evaluation service.",
    );
  }
  const client = await database.$client.connect();
  try {
    await client.query(
      `CREATE ROLE ${client.escapeIdentifier(name)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD ${client.escapeLiteral(scramVerifier(password))} IN ROLE ${ROLE_OF[kind]}`,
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
  /** Whether it may create temporary tables in this database. */
  readonly createsTemporaryTables: boolean;
  readonly runtimeMember: boolean;
  readonly workerMember: boolean;
  readonly evaluatorMember: boolean;
}

export async function describeConnectionRole(database: Database): Promise<ConnectionRole> {
  const rows = await database.execute<{
    role: string;
    superuser: boolean;
    bypass: boolean;
    createrole: boolean;
    owned: number;
    temporary: boolean;
    member: boolean;
    worker: boolean;
    evaluator: boolean;
  }>(sql`
    select r.rolname as role, r.rolsuper as superuser, r.rolbypassrls as bypass,
           r.rolcreaterole as createrole,
           ((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relowner = r.oid)
            + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proowner = r.oid))::int as owned,
           has_database_privilege(current_user, current_database(), 'TEMPORARY') as temporary,
           exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid
                    where g.rolname = ${RUNTIME_ROLE} and m.member = r.oid) as member,
           exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid
                    where g.rolname = ${WORKER_ROLE} and m.member = r.oid) as worker,
           exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid
                    where g.rolname = ${EVALUATOR_ROLE} and m.member = r.oid) as evaluator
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
    createsTemporaryTables: row.temporary,
    runtimeMember: row.member,
    workerMember: row.worker,
    evaluatorMember: row.evaluator,
  };
}

/** Why a connection's role is unfit for a runtime of this kind: fixed codes, empty when it is fit. */
export function runtimeRoleProblems(role: ConnectionRole, kind: RuntimeKind): string[] {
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
  if (role.createsTemporaryTables) {
    problems.push("creates-temporary-tables");
  }
  const memberships: Readonly<Record<RuntimeKind, boolean>> = {
    api: role.runtimeMember,
    worker: role.workerMember,
    evaluator: role.evaluatorMember,
  };
  if (!memberships[kind]) {
    problems.push(NOT_A_LOGIN_OF[kind]);
  }
  if (Object.values(memberships).filter(Boolean).length > 1) {
    problems.push("holds-several-runtime-roles");
  }
  return problems;
}

/**
 * The startup check of a runtime process (the API, a worker, the evaluation
 * service): in production
 * it must connect as a login of its runtime role, or it refuses to start
 * (returns false, having logged why). Elsewhere, a connection unfit for
 * production is logged and allowed, for local development.
 */
export async function checkRuntimeRole(
  database: Database,
  logger: Logger,
  production: boolean,
  kind: RuntimeKind,
): Promise<boolean> {
  const problems = runtimeRoleProblems(await describeConnectionRole(database), kind);
  if (problems.length === 0) {
    logger.info({ kind }, "connected as a login of the runtime role");
    return true;
  }
  if (production) {
    logger.fatal(
      { kind, problems },
      "refusing to start: in production a runtime process connects as a login of its runtime role",
    );
    return false;
  }
  logger.warn(
    { kind, problems },
    "not connected as a login of the runtime role: unfit for production",
  );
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
 * `pnpm db:create-runtime-login --name <role> --role api|worker|evaluator`:
 * creates a login for the API, a worker or the evaluation service as a member
 * of its runtime role, with the
 * password read from standard input. Run as an administrator (the owner's
 * DATABASE_URL).
 */
export async function createRuntimeLoginCommand(io: RuntimeLoginIo): Promise<void> {
  let name: string | undefined;
  let kind: string | undefined;
  try {
    const values = parseArgs({
      args: [...io.args],
      options: { name: { type: "string" }, role: { type: "string" } },
      strict: true,
      allowPositionals: false,
    }).values;
    name = values.name;
    kind = values.role;
  } catch {
    name = undefined;
  }
  if (name === undefined || !RUNTIME_KINDS.some((known) => known === kind)) {
    throw new RuntimeRoleError(
      "Usage: db:create-runtime-login --name <role> --role api|worker|evaluator (the password on standard input).",
    );
  }
  const password = await readFirstLine(io.stdin);
  const config = loadConfig(maintenanceEnv, io.env);
  const database = createDatabase({ url: config.DATABASE_URL, applicationName: "ecosystem-admin" });
  try {
    await createRuntimeLogin(database, name, password, kind as RuntimeKind);
    io.stdout.write(
      `Created the runtime login ${name}, a member of ${ROLE_OF[kind as RuntimeKind]}.\n`,
    );
  } finally {
    await closeDatabase(database);
  }
}
