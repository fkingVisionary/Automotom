import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { baseEnv, defineEnv, loadConfig } from "@ecosystem/config";
import {
  checkRuntimeRole,
  closeDatabase,
  createDatabase,
  databaseEnv,
  schema,
  type CliIo,
  type Database,
} from "@ecosystem/database";
import { createLogger, setLogPolicy } from "@ecosystem/logging";
import { eq } from "drizzle-orm";

import {
  activateMandate,
  mandateHash,
  parseMandate,
  registerMandate,
  resumeMandate,
  terminateMandate,
} from "./owner.js";
import { forwardPreflight } from "./preflight.js";
import { researchQuality } from "./quality.js";
import { getMandate } from "./read.js";
import { stewardStep } from "./steward.js";

// The mandate commands (`pnpm mandate <command>`), run from the repository
// root with an operator's DATABASE_URL: register, activate and resume as the
// tables' owner (the database refuses anyone else); terminate as the owner
// or the API's role; step and show as any login that may read the ledger
// (a step also needs the API's role to act).

export const mandateCommandEnv = defineEnv({ ...baseEnv, ...databaseEnv });

/** A refused command. Its messages are fixed text, with no values. */
export class MandateCommandError extends Error {
  static {
    this.prototype.name = "MandateCommandError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

export interface MandateIo extends CliIo {
  readonly args: readonly string[];
  /** The repository root, which relative paths are read from. */
  readonly cwd: string;
}

const USAGE = `Usage: mandate <command> [options]
  hash --file <mandate.json>                                  check a mandate and print the SHA-256 it is declared by
  register --file <mandate.json> --sha256 <hash> --supervisor <email> [--supersedes <name>]
                                                              register a declared mandate (owner only)
  activate --name <name>                                      activate a registered mandate (owner only)
  resume --name <name>                                        resume a paused mandate (owner only)
  terminate --name <name> --reason <text>                     end a mandate, for a stated reason
  step --name <name>                                          one step of the mandate's loop (the API's role)
  show --name <name>                                          the mandate as the command centre shows it
  forward-preflight --name <name> --registration <file.json>  check, read-only, that the forward predictions
                                                              to be scored are the registered ones
  quality                                                     every research mandate's quality record, read-only`;

type Options = Record<string, string | undefined>;

function parse(args: readonly string[], names: readonly string[]): Options {
  try {
    return parseArgs({
      args: [...args],
      options: Object.fromEntries(names.map((name) => [name, { type: "string" as const }])),
      strict: true,
      allowPositionals: false,
    }).values;
  } catch {
    throw new MandateCommandError(USAGE);
  }
}

function required(options: Options, name: string): string {
  const value = options[name];
  if (value === undefined || value === "") {
    throw new MandateCommandError(USAGE);
  }
  return value;
}

async function withDatabase(
  io: MandateIo,
  run: (database: Database, production: boolean) => Promise<void>,
): Promise<void> {
  const config = loadConfig(mandateCommandEnv, io.env);
  const database = createDatabase({
    url: config.DATABASE_URL,
    applicationName: "ecosystem-mandate",
  });
  try {
    await run(database, config.NODE_ENV === "production");
  } finally {
    await closeDatabase(database);
  }
}

async function idOf(database: Database, name: string): Promise<string> {
  const [row] = await database
    .select({ id: schema.researchMandates.id })
    .from(schema.researchMandates)
    .where(eq(schema.researchMandates.name, name));
  if (row === undefined) {
    throw new MandateCommandError("No mandate has this name.");
  }
  return row.id;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const readJson = (io: MandateIo, path: string): unknown =>
  JSON.parse(readFileSync(resolve(io.cwd, path), "utf8")) as unknown;

export async function mandateCommand(io: MandateIo): Promise<void> {
  const [command, ...rest] = io.args;
  switch (command) {
    case "hash": {
      const options = parse(rest, ["file"]);
      const content = parseMandate(readJson(io, required(options, "file")));
      io.stdout.write(json({ name: content.name, contentHash: mandateHash(content) }));
      return;
    }
    case "register": {
      const options = parse(rest, ["file", "sha256", "supervisor", "supersedes"]);
      const value = readJson(io, required(options, "file"));
      await withDatabase(io, async (database) => {
        const mandate = await registerMandate(
          database,
          value,
          required(options, "sha256"),
          required(options, "supervisor"),
          options["supersedes"],
        );
        io.stdout.write(json(mandate));
      });
      return;
    }
    case "activate":
    case "resume": {
      const options = parse(rest, ["name"]);
      await withDatabase(io, async (database) => {
        const name = required(options, "name");
        const mandate =
          command === "activate"
            ? await activateMandate(database, name)
            : await resumeMandate(database, name);
        io.stdout.write(json(mandate));
      });
      return;
    }
    case "terminate": {
      const options = parse(rest, ["name", "reason"]);
      await withDatabase(io, async (database) => {
        const mandate = await terminateMandate(
          database,
          required(options, "name"),
          required(options, "reason").slice(0, 500),
        );
        io.stdout.write(json(mandate));
      });
      return;
    }
    case "step": {
      const options = parse(rest, ["name"]);
      await withDatabase(io, async (database, production) => {
        const logger = createLogger({ level: "warn", service: "ecosystem-mandate" });
        // The loop acts as the API's role, as in the scheduler (M4 review).
        if (!(await checkRuntimeRole(database, logger, production, "api"))) {
          throw new MandateCommandError(
            "Refusing to step: in production the loop acts only as a login of the API's role.",
          );
        }
        const report = await stewardStep(
          database,
          await idOf(database, required(options, "name")),
          {
            logger,
          },
        );
        io.stdout.write(json(report));
      });
      return;
    }
    case "show": {
      const options = parse(rest, ["name"]);
      await withDatabase(io, async (database) => {
        const detail = await getMandate(database, await idOf(database, required(options, "name")));
        io.stdout.write(json(detail));
      });
      return;
    }
    case "forward-preflight": {
      const options = parse(rest, ["name", "registration"]);
      await withDatabase(io, async (database) => {
        const report = await forwardPreflight(database, {
          root: io.cwd,
          name: required(options, "name"),
          registrationPath: required(options, "registration"),
        });
        io.stdout.write(json(report));
        if (!report.verified) {
          throw new MandateCommandError(
            "The forward pre-flight did not verify: do not score until every check passes.",
          );
        }
      });
      return;
    }
    case "quality": {
      parse(rest, []);
      await withDatabase(io, async (database) => {
        io.stdout.write(json(await researchQuality(database)));
      });
      return;
    }
    case undefined:
    default:
      throw new MandateCommandError(USAGE);
  }
}
