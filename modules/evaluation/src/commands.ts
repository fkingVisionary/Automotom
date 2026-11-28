import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { baseEnv, defineEnv, loadConfig } from "@ecosystem/config";
import {
  checkRuntimeRole,
  closeDatabase,
  createDatabase,
  databaseEnv,
  type CliIo,
  type Database,
} from "@ecosystem/database";
import { createLogger, setLogPolicy } from "@ecosystem/logging";

import {
  createPrescribedExperiment,
  evaluateAgent,
  registerRule,
  verifyEvaluations,
} from "./evaluate.js";
import { parseRule, ruleHash } from "./rule.js";

// The evaluation service's operator commands (`pnpm evaluation <command>`),
// run from the repository root with an operator's DATABASE_URL:
// register-rule as the tables' owner; prescribe as any login that may create
// experiments; evaluate as an evaluation login (in production it refuses any
// other); verify-evaluations as any login that may read the ledger.

export const evaluationCommandEnv = defineEnv({ ...baseEnv, ...databaseEnv });

/** A refused command. Its messages are fixed text, with no values. */
export class EvaluationCommandError extends Error {
  static {
    this.prototype.name = "EvaluationCommandError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

export interface EvaluationIo extends CliIo {
  readonly args: readonly string[];
  /** The repository root, which relative paths are read from. */
  readonly cwd: string;
}

const USAGE = `Usage: evaluation <command> [options]
  rule-hash --file <rule.json>                       check a rule and print the SHA-256 it is declared by
  register-rule --file <rule.json> --sha256 <hash>   register a declared rule (owner only)
  prescribe --agent <id> --rule <sha256>             create the experiment the rule prescribes for the agent
  evaluate --agent <id> --rule <sha256>              evaluate the agent (an evaluation login)
  verify-evaluations                                 re-verify every evaluation from the persisted evidence`;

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
    throw new EvaluationCommandError(USAGE);
  }
}

function required(options: Options, name: string): string {
  const value = options[name];
  if (value === undefined || value === "") {
    throw new EvaluationCommandError(USAGE);
  }
  return value;
}

async function withDatabase(
  io: EvaluationIo,
  run: (database: Database, production: boolean) => Promise<void>,
): Promise<void> {
  const config = loadConfig(evaluationCommandEnv, io.env);
  const database = createDatabase({
    url: config.DATABASE_URL,
    applicationName: "ecosystem-evaluation",
  });
  try {
    await run(database, config.NODE_ENV === "production");
  } finally {
    await closeDatabase(database);
  }
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export async function evaluationCommand(io: EvaluationIo): Promise<void> {
  const [command, ...rest] = io.args;
  const correlationId = randomUUID();
  switch (command) {
    case "rule-hash": {
      const options = parse(rest, ["file"]);
      const rule = parseRule(
        JSON.parse(readFileSync(resolve(io.cwd, required(options, "file")), "utf8")) as unknown,
      );
      io.stdout.write(json({ name: rule.name, contentHash: ruleHash(rule) }));
      return;
    }
    case "register-rule": {
      const options = parse(rest, ["file", "sha256"]);
      const value = JSON.parse(
        readFileSync(resolve(io.cwd, required(options, "file")), "utf8"),
      ) as unknown;
      await withDatabase(io, async (database) => {
        const rule = await registerRule(database, value, required(options, "sha256"));
        io.stdout.write(json({ ruleId: rule.id, name: rule.name, contentHash: rule.contentHash }));
      });
      return;
    }
    case "prescribe": {
      const options = parse(rest, ["agent", "rule"]);
      await withDatabase(io, async (database) => {
        const experiment = await createPrescribedExperiment(
          database,
          { userId: null, correlationId },
          { agentId: required(options, "agent"), ruleHash: required(options, "rule") },
        );
        io.stdout.write(
          json({
            experimentId: experiment.id,
            specificationHash: experiment.specificationHash,
            units: experiment.unitCount,
          }),
        );
      });
      return;
    }
    case "evaluate": {
      const options = parse(rest, ["agent", "rule"]);
      await withDatabase(io, async (database, production) => {
        const logger = createLogger({ level: "warn", service: "ecosystem-evaluation" });
        if (!(await checkRuntimeRole(database, logger, production, "evaluator"))) {
          throw new EvaluationCommandError(
            "Refusing to evaluate: in production evaluations are made only by an evaluation login.",
          );
        }
        const outcome = await evaluateAgent(
          database,
          { correlationId },
          { agentId: required(options, "agent"), ruleHash: required(options, "rule") },
        );
        io.stdout.write(json(outcome));
      });
      return;
    }
    case "verify-evaluations": {
      parse(rest, []);
      await withDatabase(io, async (database) => {
        const verification = await verifyEvaluations(database);
        io.stdout.write(json(verification));
        if (verification.problems.length > 0) {
          throw new EvaluationCommandError(
            "An evaluation does not reproduce from the persisted evidence.",
          );
        }
      });
      return;
    }
    case undefined:
    default:
      throw new EvaluationCommandError(USAGE);
  }
}
