import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  canonicalJson,
  forwardRegistrationSchema,
  type ForwardRegistration,
} from "@ecosystem/contracts";
import { checkDatabaseHealth, schema, type Database } from "@ecosystem/database";
import {
  anchorsIn,
  checkAnchor,
  ledgerId,
  verifyEvidence,
  type AnchorCheck,
} from "@ecosystem/experiments";
import {
  databaseToday,
  protectedFingerprints,
  protectedState,
  type ProtectedState,
} from "@ecosystem/hypotheses";
import { setLogPolicy } from "@ecosystem/logging";
import { and, eq, sql } from "drizzle-orm";

// The forward pre-flight (V19): before a hypothesis mandate's forward window
// is scored, and at any time before, it checks that what will be scored is
// what was registered, without reading or scoring anything forward. It reads
// the committed registration file, the evidence anchors committed beside it
// and the ledger, in a read-only transaction; it never fetches a source,
// never steps a mandate and never writes. Scoring opens the day after the
// last registered window closes, and for an extended prediction the day after
// its extension closes: before then the pre-flight reports scoring refused,
// whatever it finds.

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** The registration file committed when the predictions were registered (research/m5/forward-registration.json). */
export interface RegistrationFile {
  readonly mandate: { readonly id: string; readonly name: string; readonly contentHash: string };
  readonly recordedAt: string;
  readonly documentHash: string;
  /** The registration document exactly as the ledger holds it (its canonical JSON is hashed). */
  readonly document: { readonly kind: "forward-registration" } & Readonly<Record<string, unknown>>;
  readonly registrations: readonly ForwardRegistration[];
}

/** A registration file the pre-flight cannot read. Its message is fixed text, with no values. */
export class RegistrationFileError extends Error {
  static {
    this.prototype.name = "RegistrationFileError";
    setLogPolicy(this, { category: "validation", safeMessage: true });
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): value is string => typeof value === "string" && value !== "";

/** Reads a registration file, refusing anything not shaped as one. */
export function parseRegistrationFile(value: unknown): RegistrationFile {
  const refuse = (): never => {
    throw new RegistrationFileError("The registration file is not a forward registration.");
  };
  if (!isRecord(value) || !isRecord(value["mandate"]) || !isRecord(value["document"])) {
    return refuse();
  }
  const { mandate, document, recordedAt, documentHash } = value;
  if (
    !text(mandate["id"]) ||
    !text(mandate["name"]) ||
    !text(mandate["contentHash"]) ||
    !text(recordedAt) ||
    !text(documentHash) ||
    !/^[0-9a-f]{64}$/.test(documentHash) ||
    document["kind"] !== "forward-registration"
  ) {
    return refuse();
  }
  const registrations = forwardRegistrationSchema
    .array()
    .min(1)
    .safeParse(document["registrations"]);
  if (!registrations.success) {
    return refuse();
  }
  return {
    mandate: { id: mandate["id"], name: mandate["name"], contentHash: mandate["contentHash"] },
    recordedAt,
    documentHash,
    document: { ...document, kind: "forward-registration" },
    registrations: registrations.data,
  };
}

/** When a registration's predictions may be scored. */
export interface ForwardScoringDates {
  readonly windowFrom: string;
  readonly windowTo: string;
  readonly extendedTo: string;
  /** The first day scoring may begin: the day after the last window closes. */
  readonly scoringOpens: string;
  /** The first day an extended prediction may be scored: the day after its extension closes. */
  readonly extendedScoringOpens: string;
}

const dayAfter = (date: string): string => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

const latest = (dates: readonly string[]): string => [...dates].sort().at(-1) ?? "";
const earliest = (dates: readonly string[]): string => [...dates].sort().at(0) ?? "";

export function forwardScoringDates(file: RegistrationFile): ForwardScoringDates {
  const registrations = file.registrations;
  const windowTo = latest(registrations.map((entry) => entry.windowTo));
  const extendedTo = latest(registrations.map((entry) => entry.extendedTo));
  return {
    windowFrom: earliest(registrations.map((entry) => entry.windowFrom)),
    windowTo,
    extendedTo,
    scoringOpens: dayAfter(windowTo),
    extendedScoringOpens: dayAfter(extendedTo),
  };
}

export type ScoringState =
  /** The window has not closed: nothing forward may be read or scored. */
  | "refused-window-open"
  /** The window has closed: predictions with enough observations may be scored; short ones are extended. */
  | "window-closed"
  /** Every extension has closed too: every prediction may be decided. */
  | "extension-closed";

export function scoringState(today: string, dates: ForwardScoringDates): ScoringState {
  if (today < dates.scoringOpens) {
    return "refused-window-open";
  }
  return today < dates.extendedScoringOpens ? "window-closed" : "extension-closed";
}

export interface PreflightCheck {
  readonly name: string;
  readonly passed: boolean;
  readonly detail?: Readonly<Record<string, unknown>>;
}

export interface ForwardPreflight {
  readonly mandate: { readonly name: string; readonly id: string; readonly status: string | null };
  readonly registration: { readonly documentHash: string; readonly predictions: number };
  readonly dates: ForwardScoringDates;
  readonly today: string;
  readonly scoring: ScoringState;
  readonly ledger: "available" | "unavailable";
  readonly protectedFunctions: ProtectedState | null;
  readonly checks: readonly PreflightCheck[];
  /** Every check passed: what would be scored is what was registered. */
  readonly verified: boolean;
  readonly reminders: readonly string[];
}

export function readRegistrationFile(root: string, path: string): RegistrationFile {
  return parseRegistrationFile(JSON.parse(readFileSync(resolve(root, path), "utf8")) as unknown);
}

function reminders(dates: ForwardScoringDates, scoring: ScoringState): string[] {
  const lines = [
    `Scoring may begin on ${dates.scoringOpens}, the day after the window closes (${dates.windowTo}); a prediction extended at its close may be scored from ${dates.extendedScoringOpens} (its extension closes ${dates.extendedTo}).`,
    "Scoring is started by a person, never by a restart: run this pre-flight first, and score only if it verifies.",
  ];
  if (scoring === "refused-window-open") {
    lines.push("The window has not closed: nothing forward is read or scored before then.");
  }
  return lines;
}

/**
 * The forward pre-flight of a hypothesis mandate against its committed
 * registration. `today` is the database's date (the date the loop uses); the
 * local clock's date is used only when the ledger is unavailable.
 */
export async function forwardPreflight(
  database: Database,
  input: { readonly root: string; readonly name: string; readonly registrationPath: string },
  now: Date = new Date(),
): Promise<ForwardPreflight> {
  const file = readRegistrationFile(input.root, input.registrationPath);
  const dates = forwardScoringDates(file);
  const checks: PreflightCheck[] = [];
  const documentText = canonicalJson(file.document);
  checks.push({
    name: "the registration file matches its own document hash",
    passed: sha256(documentText) === file.documentHash,
  });
  checks.push({
    name: "the registration file names this mandate",
    passed: file.mandate.name === input.name,
  });
  const health = await checkDatabaseHealth(database, { timeoutMs: 5_000 });
  if (health.status === "unavailable") {
    const today = now.toISOString().slice(0, 10);
    const scoring = scoringState(today, dates);
    checks.push({
      name: "the ledger is reachable",
      passed: false,
      detail: {
        fallback:
          "docs/BACKUP_AND_RESTORE.md, 'Phase B without a hosted database': restore a dump and run this again, or score from the committed registration as that section states",
      },
    });
    return {
      mandate: { name: input.name, id: file.mandate.id, status: null },
      registration: {
        documentHash: file.documentHash,
        predictions: file.registrations.length,
      },
      dates,
      today,
      scoring,
      ledger: "unavailable",
      protectedFunctions: null,
      checks,
      verified: false,
      reminders: reminders(dates, scoring),
    };
  }
  checks.push({
    name: "the ledger's migrations are the shipped ones, applied or pending",
    passed: health.migrations?.state === "up-to-date" || health.migrations?.state === "pending",
    detail: { ...health.migrations },
  });
  const chain = await verifyEvidence(database);
  checks.push({
    name: "the evidence chain is intact",
    passed: chain.intact,
    detail: { records: chain.records, headSequence: chain.headSequence },
  });
  const ledger = await ledgerId(database);
  const anchors: { date: string; anchoredAt: string; check: AnchorCheck }[] = [];
  for (const anchor of anchorsIn(input.root, ledger)) {
    anchors.push({
      date: anchor.date,
      anchoredAt: anchor.anchoredAt,
      check: await checkAnchor(database, anchor),
    });
  }
  // Everything else in one read-only snapshot: nothing here can write.
  return database.transaction(
    async (transaction) => {
      const today = await databaseToday(transaction);
      const scoring = scoringState(today, dates);
      const [mandate] = await transaction
        .select({
          id: schema.researchMandates.id,
          status: schema.researchMandates.status,
          contentHash: schema.researchMandates.contentHash,
        })
        .from(schema.researchMandates)
        .where(eq(schema.researchMandates.name, input.name));
      checks.push({
        name: "the ledger holds the registered mandate, unchanged",
        passed: mandate?.id === file.mandate.id && mandate.contentHash === file.mandate.contentHash,
      });
      const [batch] =
        mandate === undefined
          ? []
          : await transaction
              .select({
                document: schema.hypothesisBatches.document,
                documentHash: schema.hypothesisBatches.documentHash,
                recordedAt: schema.hypothesisBatches.recordedAt,
              })
              .from(schema.hypothesisBatches)
              .where(
                and(
                  eq(schema.hypothesisBatches.mandateId, mandate.id),
                  eq(schema.hypothesisBatches.kind, "forward-registration"),
                ),
              );
      // The registration's time is the ledger's, never the file's alone (the document hash does not cover it).
      const registeredAt = batch?.recordedAt.getTime() ?? null;
      checks.push({
        name: "the ledger's forward registration is the committed one",
        passed:
          batch?.documentHash === file.documentHash &&
          batch.document === documentText &&
          registeredAt !== null &&
          Math.abs(new Date(file.recordedAt).getTime() - registeredAt) < 1,
      });
      checks.push({
        name: "every committed anchor agrees with the ledger, one taken at or after the registration",
        passed:
          registeredAt !== null &&
          anchors.every((anchor) => anchor.check.status === "consistent") &&
          anchors.some((anchor) => new Date(anchor.anchoredAt).getTime() >= registeredAt),
        detail: { anchors: anchors.map((anchor) => ({ date: anchor.date, ...anchor.check })) },
      });
      const state = protectedState(await protectedFingerprints(transaction));
      checks.push({
        name: "the ledger's procurement v1 functions are as at the baseline (0019, or 0019 and 0020)",
        passed: state.state !== null,
        ...(state.state === null ? { detail: { differing: state.differing } } : {}),
      });
      if (mandate !== undefined) {
        const forward = await transaction.execute<{ experiments: number; decisions: number }>(
          sql`select
                (select count(*)::int from public.experiments e
                  where (e.specification::jsonb) ->> 'window' = 'forward'
                    and (e.specification::jsonb) #>> '{mandate,id}' = ${mandate.id}) as experiments,
                (select count(*)::int from public.hypothesis_decisions d
                  where d.mandate_id = ${mandate.id}
                    and d.kind in ('forward-extended', 'forward-validated', 'forward-failed', 'incomplete')) as decisions`,
        );
        const row = forward.rows[0] ?? { experiments: 0, decisions: 0 };
        checks.push({
          name: "nothing forward was read or decided before the window closed",
          passed:
            scoring !== "refused-window-open" || (row.experiments === 0 && row.decisions === 0),
          detail: { forwardExperiments: row.experiments, forwardDecisions: row.decisions },
        });
      }
      return {
        mandate: { name: input.name, id: file.mandate.id, status: mandate?.status ?? null },
        registration: {
          documentHash: file.documentHash,
          predictions: file.registrations.length,
        },
        dates,
        today,
        scoring,
        ledger: "available" as const,
        protectedFunctions: state.state,
        checks,
        verified: checks.every((check) => check.passed),
        reminders: reminders(dates, scoring),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
