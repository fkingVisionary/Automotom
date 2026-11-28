import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { recordAudit } from "@ecosystem/audit";
import { schema, type Database, type DatabaseTransaction } from "@ecosystem/database";
import { setLogPolicy } from "@ecosystem/logging";
import {
  COMPLETED_REGISTRATIONS,
  LEDGER,
  parseLedger,
  type CompletedRegistration,
} from "@ecosystem/research";
import { asc, eq } from "drizzle-orm";

// The import of R-A1's two completed registrations into the ledger as
// historical records (M2, item C): their registered files and the files their
// runs made, byte for byte, with their original hashes. Nothing is executed,
// and nothing in the repository is changed. An imported record is
// distinguishable from the platform's own everywhere: origin 'imported',
// purpose 'historical', results of kind 'historical-file', evidence kinds
// 'experiment-imported' and 'attempt-imported'. The runtime role can neither
// make nor change one (migration 0008), and the platform never executes or
// verifies one.

/** A refused import. Its messages are fixed text, with no values. */
export class HistoricalImportError extends Error {
  static {
    this.prototype.name = "HistoricalImportError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");

/** What the repository's history says about each registration, beyond the ledger. */
export interface HistoricalRegistration {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly registration: CompletedRegistration;
  /** The methodology the record names, or the command it was made by. */
  readonly methodology: string;
  /** The research engine it ran on (ENGINE_VERSION at the commit it ran at). */
  readonly engineVersion: string;
  /** The commit it ran at, and the commit that recorded its files. */
  readonly ranAt: string;
  readonly recordedIn: string;
  /** When it ran: the times its result records, or, if it records none, the two commits' times. */
  readonly startedAt: string;
  readonly endedAt: string;
  readonly timesFrom: "result" | "commits";
  /** The seed of each result file's unit, where the unit is one stream. */
  readonly unitSeeds: readonly (string | null)[];
}

const [validation, demoAgent] = COMPLETED_REGISTRATIONS;

/**
 * R-A1's completed registrations as historical records. Their files and
 * hashes come from COMPLETED_REGISTRATIONS (the ledger's constant); the
 * commits and times from git and the results themselves.
 */
export const HISTORICAL_REGISTRATIONS: readonly HistoricalRegistration[] =
  validation === undefined || demoAgent === undefined
    ? []
    : [
        {
          slug: "r-a1-validation-a3",
          name: "R-A1 P2 validation (historical)",
          description:
            "Imported historical record: R-A1's P2 validation, registered in 8caf5b3, run once at c7a16d4 (PASS), recorded in f4a50bf. Never executed by the platform.",
          registration: validation,
          methodology: "r-a1-validate-a3",
          engineVersion: "r-a1-engine-1",
          ranAt: "c7a16d4a6e541cc02c377f5099f7326450d4fd8d",
          recordedIn: "f4a50bf21a03ef41dd73721c7b382ccfdd073a8e",
          startedAt: "2026-11-24T20:38:09.588Z",
          endedAt: "2026-11-24T20:38:32.142Z",
          timesFrom: "result",
          unitSeeds: [null, null],
        },
        {
          slug: "r-a1-agent-ra1-0001",
          name: "R-A1 research agent RA1-0001 (historical)",
          description:
            "Imported historical record: R-A1's first research agent, registered in 8caf5b3, run once at f4a50bf, recorded in dbe2a6f. Never executed by the platform.",
          registration: demoAgent,
          methodology: "r1-single-agent-v1",
          engineVersion: "r-a1-engine-1",
          ranAt: "f4a50bf21a03ef41dd73721c7b382ccfdd073a8e",
          recordedIn: "dbe2a6f5395addbe2c8fdf2fac42f6ff2e2cfc9b",
          startedAt: "2026-11-24T20:39:00Z",
          endedAt: "2026-11-24T20:41:16Z",
          timesFrom: "commits",
          unitSeeds: ["r-a1/agent/1"],
        },
      ];

const IMPORT_WORKER = "r-a1-historical-import";

/** A file of R-A1 as UTF-8 text, after checking its bytes against its registered hash. */
function readRegistered(root: string, file: string, expected: string): string {
  let bytes: Buffer;
  try {
    bytes = readFileSync(resolve(root, "research/r-a1", file));
  } catch {
    throw new HistoricalImportError("A registered or recorded file of R-A1 is missing.");
  }
  if (sha256(bytes) !== expected) {
    throw new HistoricalImportError("A registered or recorded file of R-A1 differs from its hash.");
  }
  const text = bytes.toString("utf8");
  if (sha256(text) !== expected) {
    throw new HistoricalImportError("A registered or recorded file of R-A1 is not UTF-8 text.");
  }
  return text;
}

/** Checks the repository's ledger file still holds every registration unchanged. */
function checkLedger(root: string, registrations: readonly HistoricalRegistration[]): void {
  let entries: CompletedRegistration[] | undefined;
  try {
    entries = parseLedger(readFileSync(resolve(root, LEDGER), "utf8"));
  } catch {
    entries = undefined;
  }
  const holds = (registration: CompletedRegistration): boolean =>
    entries?.some(
      (entry) =>
        entry.file === registration.file &&
        entry.sha256 === registration.sha256 &&
        JSON.stringify(entry.seeds) === JSON.stringify(registration.seeds) &&
        JSON.stringify(entry.results) === JSON.stringify(registration.results),
    ) === true;
  if (!registrations.every((historical) => holds(historical.registration))) {
    throw new HistoricalImportError(
      "The completed-registrations ledger does not hold the registrations unchanged.",
    );
  }
}

export interface ImportedRegistration {
  readonly slug: string;
  readonly experimentId: string;
  readonly specificationHash: string;
  readonly status: "imported" | "already-imported";
  readonly results: readonly {
    readonly file: string;
    readonly attemptId: string;
    readonly contentHash: string;
  }[];
}

export interface HistoricalImportOptions {
  /** The repository root: the files are read from its research/r-a1/. */
  readonly root: string;
  readonly correlationId: string;
  /** R-A1's completed registrations by default; tests give their own, in a scratch root. */
  readonly registrations?: readonly HistoricalRegistration[];
}

/**
 * Imports R-A1's completed registrations as historical records, or, when they
 * are already imported, checks that the ledger holds them unchanged. Run by an
 * administrator (the tables' owner): the runtime role may not import. Every
 * file is checked against its registered hash, and the repository's ledger of
 * completed registrations must hold each registration unchanged, before
 * anything is recorded.
 */
export async function importHistoricalRegistrations(
  database: Database,
  options: HistoricalImportOptions,
): Promise<ImportedRegistration[]> {
  const { root, correlationId } = options;
  const registrations = options.registrations ?? HISTORICAL_REGISTRATIONS;
  if (registrations.length === 0) {
    throw new HistoricalImportError("There is no historical registration to import.");
  }
  checkLedger(root, registrations);
  const imported: ImportedRegistration[] = [];
  for (const historical of registrations) {
    const { registration } = historical;
    const specification = readRegistered(root, registration.file, registration.sha256);
    const results = registration.results.map((result) => ({
      ...result,
      content: readRegistered(root, result.file, result.sha256),
    }));
    imported.push(
      await database.transaction(async (transaction) => {
        const [existing] = await transaction
          .select()
          .from(schema.experiments)
          .where(eq(schema.experiments.specificationHash, registration.sha256));
        if (existing !== undefined) {
          return checkImported(transaction, historical, existing, results);
        }
        const [experiment] = await transaction
          .insert(schema.experiments)
          .values({
            slug: historical.slug,
            name: historical.name,
            description: historical.description,
            purpose: "historical",
            origin: "imported",
            methodology: historical.methodology,
            engineVersion: historical.engineVersion,
            specification,
            specificationHash: registration.sha256,
            unitCount: results.length,
          })
          .returning({ id: schema.experiments.id });
        if (experiment === undefined) {
          throw new Error("The historical experiment was not recorded.");
        }
        const recorded: ImportedRegistration["results"][number][] = [];
        for (const [unit, result] of results.entries()) {
          const seed = historical.unitSeeds[unit] ?? null;
          const [attempt] = await transaction
            .insert(schema.executionAttempts)
            .values({
              experimentId: experiment.id,
              unitIndex: unit,
              unitKind: "run",
              role: "counted",
              origin: "imported",
              seed,
              worker: IMPORT_WORKER,
              status: "completed",
              startedAt: new Date(historical.startedAt),
              endedAt: new Date(historical.endedAt),
              resultHash: result.sha256,
            })
            .returning({ id: schema.executionAttempts.id });
          if (attempt === undefined) {
            throw new Error("The historical attempt was not recorded.");
          }
          await transaction.insert(schema.executionResults).values({
            attemptId: attempt.id,
            experimentId: experiment.id,
            unitIndex: unit,
            kind: "historical-file",
            content: result.content,
            contentHash: result.sha256,
            specificationHash: registration.sha256,
            engineVersion: historical.engineVersion,
            methodology: historical.methodology,
            seed,
          });
          recorded.push({ file: result.file, attemptId: attempt.id, contentHash: result.sha256 });
        }
        await recordAudit(transaction, {
          actor: { type: "system" },
          action: "experiment.historical-imported",
          resourceType: "experiment",
          resourceId: experiment.id,
          outcome: "succeeded",
          correlationId,
          metadata: {
            registration: registration.file,
            registrationSha256: registration.sha256,
            ranAt: historical.ranAt,
            recordedIn: historical.recordedIn,
            timesFrom: historical.timesFrom,
            seeds: registration.seeds.length,
            results: results.length,
          },
        });
        return {
          slug: historical.slug,
          experimentId: experiment.id,
          specificationHash: registration.sha256,
          status: "imported" as const,
          results: recorded,
        };
      }),
    );
  }
  return imported;
}

/** Checks an imported registration against its files: same bytes, same hashes, nothing added. */
async function checkImported(
  transaction: DatabaseTransaction,
  historical: HistoricalRegistration,
  experiment: typeof schema.experiments.$inferSelect,
  results: readonly { file: string; sha256: string; content: string }[],
): Promise<ImportedRegistration> {
  const rows = await transaction
    .select({
      unit: schema.executionAttempts.unitIndex,
      attemptId: schema.executionAttempts.id,
      origin: schema.executionAttempts.origin,
      status: schema.executionAttempts.status,
      content: schema.executionResults.content,
      contentHash: schema.executionResults.contentHash,
      kind: schema.executionResults.kind,
    })
    .from(schema.executionAttempts)
    .leftJoin(
      schema.executionResults,
      eq(schema.executionResults.attemptId, schema.executionAttempts.id),
    )
    .where(eq(schema.executionAttempts.experimentId, experiment.id))
    .orderBy(asc(schema.executionAttempts.unitIndex));
  const intact =
    experiment.origin === "imported" &&
    experiment.purpose === "historical" &&
    experiment.slug === historical.slug &&
    rows.length === results.length &&
    rows.every((row, unit) => {
      const result = results[unit];
      return (
        result !== undefined &&
        row.unit === unit &&
        row.origin === "imported" &&
        row.status === "completed" &&
        row.kind === "historical-file" &&
        row.contentHash === result.sha256 &&
        row.content === result.content
      );
    });
  if (!intact) {
    throw new HistoricalImportError(
      "An imported historical record differs from the registered files.",
    );
  }
  return {
    slug: historical.slug,
    experimentId: experiment.id,
    specificationHash: experiment.specificationHash,
    status: "already-imported",
    results: rows.map((row, unit) => ({
      file: results[unit]?.file ?? "",
      attemptId: row.attemptId,
      contentHash: row.contentHash ?? "",
    })),
  };
}
