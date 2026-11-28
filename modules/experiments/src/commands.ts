import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { baseEnv, defineEnv, loadConfig } from "@ecosystem/config";
import {
  closeDatabase,
  createDatabase,
  databaseEnv,
  schema,
  type CliIo,
  type Database,
} from "@ecosystem/database";
import { setLogPolicy } from "@ecosystem/logging";
import { and, asc, eq } from "drizzle-orm";

import {
  ANCHOR_DIRECTORY,
  anchorPath,
  checkAnchor,
  evidenceAnchorSchema,
  ledgerId,
  takeAnchor,
  verifyEvidence,
} from "./evidence.js";
import { importHistoricalRegistrations } from "./history.js";
import {
  createExperimentFromSpecification,
  getExperiment,
  requestExecution,
  requestVerification,
} from "./ledger.js";

// The ledger's operator commands (`pnpm ledger <command>`), run from the
// repository root with an operator's DATABASE_URL. The historical import
// needs the tables' owner; the others work as any login that may do them.

export const ledgerCommandEnv = defineEnv({ ...baseEnv, ...databaseEnv });

/** A refused command. Its messages are fixed text, with no values. */
export class LedgerCommandError extends Error {
  static {
    this.prototype.name = "LedgerCommandError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

export interface LedgerIo extends CliIo {
  readonly args: readonly string[];
  /** The repository root, which relative paths are read from. */
  readonly cwd: string;
  /** The clock, for anchors; tests give theirs. */
  readonly now?: () => Date;
}

const USAGE = `Usage: ledger <command> [options]
  import-history                                  import R-A1's completed registrations (owner only)
  anchor                                          write today's evidence anchor under ${ANCHOR_DIRECTORY}/
  verify-evidence                                 recompute the chain; check every committed anchor
  create-experiment --file <spec.json> --slug <slug> --name <name> [--description <text>]
  execute --experiment <id> --specification-hash <sha256>
  verify-sample --experiment <id> --count <n> --sample-seed <text>   (n run units, and the evaluation)
  report --experiment <id> [--out <file.json>]`;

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
    throw new LedgerCommandError(USAGE);
  }
}

function required(options: Options, name: string): string {
  const value = options[name];
  if (value === undefined || value === "") {
    throw new LedgerCommandError(USAGE);
  }
  return value;
}

async function withDatabase(
  io: LedgerIo,
  run: (database: Database) => Promise<void>,
): Promise<void> {
  const config = loadConfig(ledgerCommandEnv, io.env);
  const database = createDatabase({
    url: config.DATABASE_URL,
    applicationName: "ecosystem-ledger",
  });
  try {
    await run(database);
  } finally {
    await closeDatabase(database);
  }
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** The anchors committed for a ledger, oldest first. */
function committedAnchors(root: string, ledger: string) {
  const directory = resolve(root, ANCHOR_DIRECTORY, ledger);
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort()
    .map((name) => {
      const parsed = evidenceAnchorSchema.safeParse(
        JSON.parse(readFileSync(join(directory, name), "utf8")),
      );
      if (!parsed.success) {
        throw new LedgerCommandError("A committed evidence anchor is malformed.");
      }
      return parsed.data;
    });
}

/** A deterministic sample of n items: ordered by the SHA-256 of a seed and each id. */
export function sampleBySeed<T extends { readonly id: string }>(
  items: readonly T[],
  count: number,
  seed: string,
): T[] {
  const key = (item: T): string => createHash("sha256").update(`${seed}:${item.id}`).digest("hex");
  return [...items]
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
    .slice(0, count);
}

export async function ledgerCommand(io: LedgerIo): Promise<void> {
  const [command, ...rest] = io.args;
  const correlationId = randomUUID();
  const context = { userId: null, correlationId };
  switch (command) {
    case "import-history": {
      parse(rest, []);
      await withDatabase(io, async (database) => {
        const imported = await importHistoricalRegistrations(database, {
          root: io.cwd,
          correlationId,
        });
        io.stdout.write(json({ imported }));
      });
      return;
    }
    case "anchor": {
      parse(rest, []);
      await withDatabase(io, async (database) => {
        const anchor = await takeAnchor(database, io.now?.() ?? new Date());
        const path = resolve(io.cwd, anchorPath(anchor));
        if (existsSync(path)) {
          throw new LedgerCommandError(
            "Today's evidence anchor already exists; anchors are never replaced.",
          );
        }
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, json(anchor), { flag: "wx" });
        io.stdout.write(json({ written: anchorPath(anchor), anchor }));
      });
      return;
    }
    case "verify-evidence": {
      parse(rest, []);
      await withDatabase(io, async (database) => {
        const chain = await verifyEvidence(database);
        const anchors = [];
        for (const anchor of committedAnchors(io.cwd, await ledgerId(database))) {
          anchors.push({
            date: anchor.date,
            headSequence: anchor.headSequence,
            ...(await checkAnchor(database, anchor)),
          });
        }
        io.stdout.write(json({ chain, anchors }));
        if (!chain.intact || anchors.some((anchor) => anchor.status !== "consistent")) {
          throw new LedgerCommandError(
            "The evidence chain is broken or contradicts a committed anchor.",
          );
        }
      });
      return;
    }
    case "create-experiment": {
      const options = parse(rest, ["file", "slug", "name", "description"]);
      const specification = JSON.parse(
        readFileSync(resolve(io.cwd, required(options, "file")), "utf8"),
      ) as unknown;
      await withDatabase(io, async (database) => {
        const experiment = await createExperimentFromSpecification(
          database,
          context,
          {
            slug: required(options, "slug"),
            name: required(options, "name"),
            description: options["description"],
          },
          specification,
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
    case "execute": {
      const options = parse(rest, ["experiment", "specification-hash"]);
      await withDatabase(io, async (database) => {
        io.stdout.write(
          json(
            await requestExecution(
              database,
              context,
              required(options, "experiment"),
              required(options, "specification-hash"),
            ),
          ),
        );
      });
      return;
    }
    case "verify-sample": {
      const options = parse(rest, ["experiment", "count", "sample-seed"]);
      const count = Number(required(options, "count"));
      if (!Number.isSafeInteger(count) || count < 1) {
        throw new LedgerCommandError(USAGE);
      }
      await withDatabase(io, async (database) => {
        const counted = await database
          .select({
            id: schema.executionAttempts.id,
            unit: schema.executionAttempts.unitIndex,
            kind: schema.executionAttempts.unitKind,
          })
          .from(schema.executionAttempts)
          .where(
            and(
              eq(schema.executionAttempts.experimentId, required(options, "experiment")),
              eq(schema.executionAttempts.role, "counted"),
              eq(schema.executionAttempts.status, "completed"),
            ),
          )
          .orderBy(asc(schema.executionAttempts.unitIndex));
        // A sample of the run units, and the evaluation unit, if there is one.
        const sample = [
          ...sampleBySeed(
            counted.filter((attempt) => attempt.kind === "run"),
            count,
            required(options, "sample-seed"),
          ),
          ...counted.filter((attempt) => attempt.kind === "evaluation"),
        ];
        for (const attempt of sample) {
          await requestVerification(database, context, attempt.id);
        }
        io.stdout.write(
          json({
            requested: sample.length,
            units: sample.map((attempt) => attempt.unit).sort((a, b) => a - b),
          }),
        );
      });
      return;
    }
    case "report": {
      const options = parse(rest, ["experiment", "out"]);
      await withDatabase(io, async (database) => {
        const detail = await getExperiment(database, required(options, "experiment"));
        if (detail === undefined) {
          throw new LedgerCommandError("No experiment has this id.");
        }
        const attempts = await database
          .select({
            role: schema.executionAttempts.role,
            status: schema.executionAttempts.status,
            outcome: schema.executionAttempts.verificationOutcome,
            startedAt: schema.executionAttempts.startedAt,
            endedAt: schema.executionAttempts.endedAt,
            worker: schema.executionAttempts.worker,
          })
          .from(schema.executionAttempts)
          .where(eq(schema.executionAttempts.experimentId, detail.id));
        const tally: Record<string, number> = {};
        for (const attempt of attempts) {
          const key = `${attempt.role}:${attempt.status}${attempt.outcome === null ? "" : `:${attempt.outcome}`}`;
          tally[key] = (tally[key] ?? 0) + 1;
        }
        const report = {
          experimentId: detail.id,
          slug: detail.slug,
          specificationHash: detail.specificationHash,
          progress: detail.progress,
          attempts: tally,
          workers: [...new Set(attempts.map((attempt) => attempt.worker))].sort(),
          evaluation: detail.evaluation,
        };
        const out = options["out"];
        if (out !== undefined) {
          const path = resolve(io.cwd, out);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, json(report), { flag: "wx" });
        }
        io.stdout.write(
          json({
            ...report,
            evaluation:
              detail.evaluation === null
                ? null
                : {
                    attemptId: detail.evaluation.attemptId,
                    resultHash: detail.evaluation.resultHash,
                  },
          }),
        );
      });
      return;
    }
    case undefined:
    default:
      throw new LedgerCommandError(USAGE);
  }
}
