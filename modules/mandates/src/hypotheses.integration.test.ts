import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  canonicalJson,
  COST_ACTIVITIES,
  COST_STAGES,
  type Claim,
  type HypothesisFamily,
  HYPOTHESIS_DECISIONS,
  hypothesisDetailSchema,
  hypothesisRegisterSchema,
  hypothesisTestResultSchema,
  mandateDetailSchema,
  researchQualitySchema,
  type HypothesisGenerateSpecification,
  type HypothesisMandateContent,
  type ProcurementDataSpecification,
  type SourceFetch,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import {
  createHypothesisExperiment,
  requestVerification,
  anchorPath,
  runWorker,
  takeAnchor,
  type SourcePacer,
} from "@ecosystem/experiments";
import {
  claimPatterns,
  claimsOf,
  databaseToday,
  forwardRegistrationDocument,
  hypothesisDetail,
  hypothesisEvaluationPass,
  hypothesisMandate,
  hypothesisRegister,
  recordRefutations,
  registrationsOf,
  sqlStateOf,
  stageExperiments,
  stageUnits,
  type Powered,
} from "@ecosystem/hypotheses";
import { createLogger } from "@ecosystem/logging";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { activateMandate, mandateHash, registerMandate } from "./owner.js";
import { forwardPreflight } from "./preflight.js";
import { researchQuality } from "./quality.js";
import { getMandate } from "./read.js";
import { stewardStep } from "./steward.js";
import { procurementSources, testHypothesisMandate } from "./testing/procurement.js";

// Hypothesis research (M5) on real PostgreSQL 16+, every process as its
// production login: the owner registers and activates; the steward acts as
// the API's login; two worker logins collect, generate and test (one counts,
// the other verifies) through fake sources in TED's and the model provider's
// shapes; the evaluation login decides. The day is a test clock: in this
// disposable database only, public.utc_today() reads a table the test sets,
// so a forward window can close without waiting for it.

let testDatabase: TestDatabase;
let owner: Database;
let api: Database;
let workerA: Database;
let workerB: Database;
let evaluator: Database;
const SUPERVISOR_EMAIL = "hypotheses@example.test";
const TODAY = "2026-11-29";

const logger = createLogger({ level: "silent", service: "ecosystem-hypotheses-test" });
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

async function rows(text: string, values: unknown[] = []): Promise<Record<string, unknown>[]> {
  return (await owner.$client.query<Record<string, unknown>>(text, values)).rows;
}

const scalar = async (text: string, values: unknown[] = []): Promise<unknown> =>
  Object.values((await rows(text, values))[0] ?? {})[0];

const counted = async (text: string, values: unknown[]): Promise<number> =>
  Number(await scalar(text, values));

/** The database's message for a refused statement, under the query wrapper's. */
const databaseMessage = (error: unknown): string => {
  const { cause, message } = error as { cause?: { message?: unknown }; message?: unknown };
  return String(cause?.message ?? message ?? error);
};

/** A function's definition as a migration states it, to put back with CREATE OR REPLACE. */
function definedBy(migration: string, name: string): string {
  const text = readFileSync(
    new URL(`../../../packages/database/migrations/${migration}`, import.meta.url),
    "utf8",
  );
  const found = text
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .map((statement) => {
      const start = statement.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION ${name}\\(`));
      return start < 0 ? null : statement.slice(start);
    })
    .filter((statement): statement is string => statement !== null);
  if (found.length !== 1) {
    throw new Error(`${migration} defines ${name} ${String(found.length)} times.`);
  }
  return (found[0] ?? "").replace(/^CREATE FUNCTION/, "CREATE OR REPLACE FUNCTION");
}

/** The SQLSTATE and message a statement fails with as this login, or "ok". */
async function refusalAs(
  login: Database,
  text: string,
  values: unknown[] = [],
): Promise<{ code: string; message: string }> {
  try {
    await login.$client.query(text, values);
    return { code: "ok", message: "" };
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    return { code: code ?? "unknown", message: message ?? "" };
  }
}

/** The SQLSTATE a statement fails with as this login, or "ok". */
async function as(login: Database, text: string, values: unknown[] = []): Promise<string> {
  try {
    await login.$client.query(text, values);
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

async function statusOf(mandateId: string): Promise<string> {
  return String(await scalar("select status from research_mandates where id = $1", [mandateId]));
}

async function setToday(date: string): Promise<void> {
  await rows("delete from test_clock");
  await rows("insert into test_clock (today) values ($1::date)", [date]);
}

const dayAfter = (date: string): string => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

/** One round of the system: the steward, both workers, the evaluation login. */
async function round(mandateId: string, sources: SourceFetch, pacer?: SourcePacer): Promise<void> {
  await stewardStep(api, mandateId, { logger });
  for (const [database, worker] of [
    [workerA, "worker-a"],
    [workerB, "worker-b"],
  ] as const) {
    await runWorker(database, {
      worker,
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      sources: pacer === undefined ? { sources } : { sources, pacer },
    });
  }
  await hypothesisEvaluationPass(evaluator, logger);
}

/** Runs rounds until the condition holds, or the rounds run out. */
async function driveUntil(
  mandateId: string,
  sources: SourceFetch,
  done: () => Promise<boolean>,
  rounds = 60,
  pacer?: SourcePacer,
): Promise<boolean> {
  for (let index = 0; index < rounds; index += 1) {
    if (await done()) {
      return true;
    }
    await round(mandateId, sources, pacer);
  }
  return done();
}

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  owner = createDatabase({ url: testDatabase.url, applicationName: "ecosystem-owner-test" });
  await runMigrations(owner);
  await rows("create table test_clock (today date)");
  await rows(`create or replace function public.utc_today() returns date
    language sql stable security definer set search_path = pg_catalog, public, pg_temp
    as $$ select coalesce((select today from public.test_clock limit 1), (now() at time zone 'UTC')::date) $$`);
  await setToday(TODAY);
  const login = (kind: "api" | "worker" | "evaluator", name: string) =>
    testDatabase
      .runtimeLogin(kind)
      .then((created) => createDatabase({ url: created.url, applicationName: name }));
  api = await login("api", "ecosystem-api-test");
  workerA = await login("worker", "ecosystem-worker-a-test");
  workerB = await login("worker", "ecosystem-worker-b-test");
  evaluator = await login("evaluator", "ecosystem-evaluator-test");
  await rows(
    "insert into users (email, display_name, role) values ($1, 'Hypothesis Supervisor', 'supervisor')",
    [SUPERVISOR_EMAIL],
  );
}, 120_000);

afterAll(async () => {
  for (const database of [evaluator, workerB, workerA, api, owner]) {
    await closeDatabase(database);
  }
  await testDatabase.drop();
});

describe("a hypothesis mandate, end to end", () => {
  let mandateId: string;
  // From the day after registration, the planted thin cell publishes nothing:
  // a prediction on it falls short of its minimum, is extended, and ends incomplete.
  const { fetch } = procurementSources({
    market: { thinFrom: dayAfter(TODAY), thinLotsPerDay: 0 },
  });
  const events = (kind: string) =>
    counted("select count(*) from mandate_events where mandate_id = $1 and kind = $2", [
      mandateId,
      kind,
    ]);
  const batches = (kind: string) =>
    counted("select count(*) from hypothesis_batches where mandate_id = $1 and kind = $2", [
      mandateId,
      kind,
    ]);
  const batch = async <T>(kind: string): Promise<T> =>
    JSON.parse(
      String(
        await scalar(
          "select document from hypothesis_batches where mandate_id = $1 and kind = $2",
          [mandateId, kind],
        ),
      ),
    ) as T;

  it("is activated by the owner only, and claims its confirmation window", async () => {
    const content = testHypothesisMandate("eae-procurement-test-v1");
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    mandateId = registered.id;
    expect(
      await as(api, "update research_mandates set status = 'active' where id = $1", [mandateId]),
    ).toBe("42501");
    await activateMandate(owner, content.name);
    expect(await statusOf(mandateId)).toBe("active");
    expect(
      await counted("select count(*) from confirmation_windows where mandate_id = $1", [mandateId]),
    ).toBe(1);
  });

  it("explores two generations, then the evaluation login freezes the nominations", async () => {
    expect(
      await driveUntil(mandateId, fetch, async () => (await events("nominations-frozen")) > 0),
    ).toBe(true);
    const generations = await rows(
      "select distinct generation from hypotheses where mandate_id = $1 order by generation",
      [mandateId],
    );
    expect(generations.map((row) => row["generation"])).toEqual([0, 1]);
    // The second generation was shown the first's exploration results, and refines its claims.
    expect(
      await counted(
        "select count(*) from hypotheses where mandate_id = $1 and generation = 1 and jsonb_array_length(parents) > 0",
        [mandateId],
      ),
    ).toBeGreaterThan(0);
    // The model's training may cover the confirmation window: its claims qualify only forward.
    const byGenerator = await rows(
      `select h.forward_only, v.definition #>> '{parameters,generator}' as generator
         from hypotheses h join mandate_members m on m.id = h.proposer_member_id
         join strategy_versions v on v.id = m.strategy_version_id
        where h.mandate_id = $1 and h.generation = 0`,
      [mandateId],
    );
    expect(byGenerator.some((row) => row["generator"] === "model")).toBe(true);
    for (const row of byGenerator) {
      expect(row["forward_only"]).toBe(row["generator"] === "model");
    }
    // The model's claim outside the slice was never registered.
    expect(
      await counted(
        "select count(*) from hypotheses where mandate_id = $1 and claim like '%DEU%'",
        [mandateId],
      ),
    ).toBe(0);
    // Every decision reports the mandate's counters as they stood.
    expect(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and not (counters ? 'registered' and counters ? 'nominated')",
        [mandateId],
      ),
    ).toBe(0);
    // The planted thin cell is nominated.
    expect(
      await counted(
        `select count(*) from hypothesis_decisions d join hypotheses h on h.id = d.hypothesis_id
          where d.mandate_id = $1 and d.kind = 'nominated'
            and h.claim like '%"country":"POL","cpvGroup":"722","procedure":"open"%'`,
        [mandateId],
      ),
    ).toBeGreaterThan(0);
  }, 600_000);

  it("refuses what the freeze closed, and decisions by anyone but an evaluation login", async () => {
    const document = '{"screen":{}}';
    const insert = `insert into hypothesis_decisions (mandate_id, hypothesis_id, kind, document, document_hash, counters, evaluator)
      select $1, id, 'nominated', $2, encode(sha256(convert_to($2, 'UTF8')), 'hex'), '{}', ''
        from hypotheses where mandate_id = $1 and public.hypothesis_latest(id) is null limit 1`;
    if (
      (await counted(
        "select count(*) from hypotheses where mandate_id = $1 and public.hypothesis_latest(id) is null",
        [mandateId],
      )) > 0
    ) {
      expect(await as(evaluator, insert, [mandateId, document])).toBe("EH001");
    }
    expect(await as(api, insert, [mandateId, document])).toBe("42501");
  });

  it("refuses a challenger the confirmation window between the freeze and the batch", async () => {
    expect(await batches("confirmation")).toBe(0);
    const [packages] = await rows(
      `select e.specification, a.ordinal, m.content_hash from experiments e
         join agents a on a.id = ((e.specification::jsonb) #>> '{members,0,agentId}')::uuid
         join research_mandates m on m.id = $1::uuid
        where e.methodology = 'procurement-data-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1::text
          and (e.specification::jsonb) ->> 'source' = 'packages'
        order by e.created_at limit 1`,
      [mandateId],
    );
    if (packages === undefined) {
      throw new Error("The XML challenger read no exploration packages.");
    }
    const base = JSON.parse(String(packages["specification"])) as ProcurementDataSpecification;
    const specification: ProcurementDataSpecification = {
      ...base,
      window: "confirmation",
      purpose: "confirmatory",
      units: ["202600010"],
    };
    const slug = `research-${String(packages["content_hash"]).slice(0, 10)}-${String(packages["ordinal"])}-${sha256(canonicalJson(specification)).slice(0, 8)}`;
    const refusal = await createHypothesisExperiment(
      api,
      { userId: null, correlationId: randomUUID() },
      { slug, name: "challenger reads C early" },
      specification,
    ).catch((error: unknown) => error);
    expect(sqlStateOf(refusal)).toBe("EH002");
    expect(databaseMessage(refusal)).toMatch(/challenger reads the confirmation window only after/);
  });

  it("confirms in one calibrated batch, challenges every confirmed claim three ways, and registers powered predictions", async () => {
    expect(
      await driveUntil(mandateId, fetch, async () => (await batches("forward-registration")) > 0),
    ).toBe(true);
    const confirmation = await batch<{ calibrated: boolean; discoveries: string[] }>(
      "confirmation",
    );
    expect(confirmation.calibrated).toBe(true);
    expect(confirmation.discoveries.length).toBeGreaterThan(0);
    // A second confirmatory batch is refused: the test is never rerun.
    expect(
      await as(
        evaluator,
        `insert into hypothesis_batches (mandate_id, kind, document, document_hash, evaluator)
         values ($1, 'confirmation', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), '')`,
        [mandateId],
      ),
    ).toBe("EH001");
    const confirmed = await rows(
      "select h.id from hypotheses h where h.mandate_id = $1 and public.hypothesis_has(h.id, 'confirmed')",
      [mandateId],
    );
    expect(confirmed.length).toBeGreaterThan(0);
    for (const row of confirmed) {
      const kinds = await rows(
        "select distinct challenge from public.stage_units($1, array['challenge-confirmation']) where hypothesis_id = $2 order by 1",
        [mandateId, row["id"]],
      );
      expect(kinds.map((entry) => entry["challenge"])).toEqual([
        "clustered-uncertainty",
        "dominant-buyer",
        "xml-rederivation",
      ]);
    }
    const registration = await batch<{
      registrations: {
        minimumLots: number;
        expectedLots: number;
        windowFrom: string;
        alpha: number;
      }[];
    }>("forward-registration");
    expect(registration.registrations.length).toBeGreaterThan(0);
    // V17: every confirmed thin-competition claim's power check reports its rest of country
    // on C ("known-rest-v1"), and none whose rest is not known is testable; a premium claim
    // reports none. The predictions share no pattern ("distinct-patterns-v1").
    const powers = await rows(
      `select r.hypothesis_id, r.result, h.family, h.claim
         from public.claim_results($1, 'forward-power', null) r join hypotheses h on h.id = r.hypothesis_id`,
      [mandateId],
    );
    expect(powers.length).toBeGreaterThan(0);
    const patternsOf = new Map<string, string[]>();
    const restNotKnown: string[] = [];
    for (const row of powers) {
      const power = (row["result"] as { power: Record<string, unknown> }).power;
      const rest = power["rest"] as { known: boolean; countries: unknown[] } | null;
      if (row["family"] === "thin-competition") {
        expect(rest?.countries.length).toBeGreaterThan(0);
        // A testable claim's rest is known; one the rule alone makes untestable says so.
        expect(power["testable"] === true ? rest?.known : true).toBe(true);
        if (power["reason"] === "rest-not-known") {
          expect(rest?.known).toBe(false);
          restNotKnown.push(String(row["hypothesis_id"]));
        }
      } else {
        expect(rest).toBeNull();
      }
      patternsOf.set(
        String(row["hypothesis_id"]),
        claimPatterns(row["family"] as HypothesisFamily, JSON.parse(String(row["claim"])) as Claim),
      );
    }
    // The model's claim on 722 and 723 POL has a rest under ten times its lots on C: the
    // database accepted a registration that records it confirmed, not forward-testable.
    expect(restNotKnown.length).toBeGreaterThan(0);
    for (const id of restNotKnown) {
      expect(await scalar("select public.hypothesis_latest($1)", [id])).toBe(
        "not-forward-testable",
      );
    }
    const taken = registration.registrations.flatMap(
      (entry) => patternsOf.get((entry as { hypothesisId?: string }).hypothesisId ?? "") ?? [],
    );
    expect(taken.length).toBeGreaterThanOrEqual(registration.registrations.length);
    expect(new Set(taken).size).toBe(taken.length);
    for (const entry of registration.registrations) {
      expect(entry.expectedLots).toBeGreaterThanOrEqual(entry.minimumLots);
      expect(entry.windowFrom).toBe(dayAfter(TODAY));
      expect(entry.alpha).toBe(0.025);
    }
    expect(await events("forward-registration-closed")).toBe(1);
  }, 600_000);

  it("passes the forward pre-flight before the window opens, read-only, and reports scoring refused", async () => {
    // The registration file and the day's anchor, as M5's demonstration committed them.
    const root = mkdtempSync(join(tmpdir(), "ecosystem-preflight-"));
    try {
      const [row] = await rows(
        `select m.name, m.content_hash, b.document, b.document_hash, b.recorded_at
           from research_mandates m join hypothesis_batches b on b.mandate_id = m.id
          where m.id = $1 and b.kind = 'forward-registration'`,
        [mandateId],
      );
      if (row === undefined) {
        throw new Error("No forward registration was recorded.");
      }
      const file = {
        mandate: { id: mandateId, name: row["name"], contentHash: row["content_hash"] },
        recordedAt: (row["recorded_at"] as Date).toISOString(),
        documentHash: row["document_hash"],
        document: JSON.parse(String(row["document"])) as unknown,
        claims: [],
      };
      writeFileSync(join(root, "registration.json"), JSON.stringify(file));
      // Anchored now, by the real clock, as the registration was recorded (the test clock sets only utc_today()).
      const anchor = await takeAnchor(api, new Date());
      mkdirSync(dirname(join(root, anchorPath(anchor))), { recursive: true });
      writeFileSync(join(root, anchorPath(anchor)), JSON.stringify(anchor));
      const evidenceBefore = await counted("select count(*) from evidence_records", []);
      const preflight = () =>
        forwardPreflight(api, {
          root,
          name: String(row["name"]),
          registrationPath: "registration.json",
        });
      const report = await preflight();
      expect(report.ledger).toBe("available");
      expect(report.today).toBe(TODAY);
      expect(report.scoring).toBe("refused-window-open");
      expect(report.dates.scoringOpens).toBe(dayAfter(report.dates.windowTo));
      expect(report.dates.extendedScoringOpens).toBe(dayAfter(report.dates.extendedTo));
      // Every check passes but one: this test database's clock replaces public.utc_today(),
      // and the pre-flight names it as a change to the scoring path.
      expect(report.checks.filter((check) => !check.passed).map((check) => check.detail)).toEqual([
        { differing: ["utc_today()"] },
      ]);
      expect(report.verified).toBe(false);
      expect(report.protectedFunctions).toBeNull();
      // It wrote nothing, and read nothing forward.
      expect(await counted("select count(*) from evidence_records", [])).toBe(evidenceBefore);
      expect(
        await counted(
          "select count(*) from experiments where (specification::jsonb) ->> 'window' = 'forward' and (specification::jsonb) #>> '{mandate,id}' = $1",
          [mandateId],
        ),
      ).toBe(0);
      // A registration changed after the fact is refused twice: by its own hash and by the ledger's.
      const changed = structuredClone(file) as typeof file & {
        document: { registrations: { minimumLots: number }[] };
      };
      const first = changed.document.registrations[0];
      if (first === undefined) {
        throw new Error("No prediction was registered.");
      }
      first.minimumLots += 1;
      writeFileSync(join(root, "registration.json"), JSON.stringify(changed));
      const refused = await preflight();
      expect(
        refused.checks
          .filter((check) => !check.passed)
          .map((check) => check.name)
          .sort(),
      ).toEqual(
        [
          "the ledger's forward registration is the committed one",
          "the ledger's procurement v1 functions are as at the baseline (0019, or 0019 and 0020)",
          "the registration file matches its own document hash",
        ].sort(),
      );
      // An anchor the ledger contradicts is refused too.
      writeFileSync(join(root, "registration.json"), JSON.stringify(file));
      writeFileSync(
        join(root, anchorPath(anchor)),
        JSON.stringify({ ...anchor, headHash: "0".repeat(64) }),
      );
      const contradicted = await preflight();
      expect(
        contradicted.checks.find((check) => check.name.startsWith("every committed anchor"))
          ?.passed,
      ).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  it("reads the forward window only once it has closed, counts first, then scores every prediction once", async () => {
    const { registrations } = await batch<{
      registrations: { windowTo: string; extendedTo: string }[];
    }>("forward-registration");
    const [first] = registrations;
    if (first === undefined) {
      throw new Error("No prediction was registered.");
    }
    const forwardExperiments = () =>
      counted(
        "select count(*) from experiments where (specification::jsonb) ->> 'window' = 'forward' and (specification::jsonb) #>> '{mandate,id}' = $1",
        [mandateId],
      );
    // Before the window closes, nothing reads it.
    await round(mandateId, fetch);
    expect(await forwardExperiments()).toBe(0);
    await setToday(dayAfter(first.windowTo));
    await driveUntil(
      mandateId,
      fetch,
      async () =>
        (await counted(
          `select count(*) from execution_attempts a join experiments e on e.id = a.experiment_id
            where (e.specification::jsonb) ->> 'stage' = 'forward-count'
              and (e.specification::jsonb) #>> '{mandate,id}' = $1
              and a.role = 'verification' and a.status = 'completed'`,
          [mandateId],
        )) > 0,
      20,
    );
    expect(await forwardExperiments()).toBeGreaterThan(0);
    // A count reads no outcome.
    expect(
      await counted(
        `select count(*) from execution_results r join experiments e on e.id = r.experiment_id
          where (e.specification::jsonb) ->> 'stage' = 'forward-count'
            and (e.specification::jsonb) #>> '{mandate,id}' = $1
            and ((r.content::jsonb) -> 'thin' <> 'null' or (r.content::jsonb) -> 'premium' <> 'null')`,
        [mandateId],
      ),
    ).toBe(0);
    await setToday(dayAfter(first.extendedTo));
    expect(
      await driveUntil(mandateId, fetch, async () => (await statusOf(mandateId)) !== "active", 30),
    ).toBe(true);
    expect(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and kind in ('forward-validated', 'forward-failed', 'incomplete')",
        [mandateId],
      ),
    ).toBe(registrations.length);
    // Incomplete is neither a pass nor a fail: extended once, then entered in Holm's family at p = 1.
    const scoring = await batch<{ outcomes: { decision: string; pValue: number }[] }>(
      "forward-scoring",
    );
    const incomplete = scoring.outcomes.filter((outcome) => outcome.decision === "incomplete");
    expect(incomplete.length).toBeGreaterThan(0);
    expect(incomplete.every((outcome) => outcome.pValue === 1)).toBe(true);
    // The rest of each country is large enough to treat as known, so a prediction is scored too.
    expect(scoring.outcomes.some((outcome) => outcome.decision !== "incomplete")).toBe(true);
    expect(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and kind = 'forward-extended'",
        [mandateId],
      ),
    ).toBeGreaterThan(0);
    expect(await statusOf(mandateId)).toBe("completed");
    await setToday(TODAY);
  }, 600_000);

  it("verified every counted result by another login", async () => {
    expect(
      await counted(
        `select count(*) from execution_attempts c join experiments e on e.id = c.experiment_id
          where (e.specification::jsonb) #>> '{mandate,id}' = $1 and c.role = 'counted' and c.status = 'completed'
            and not exists (select 1 from execution_attempts v where v.verifies_attempt_id = c.id
                             and v.status = 'completed' and v.verification_outcome = 'matched'
                             and v.recorded_by <> c.recorded_by)`,
        [mandateId],
      ),
    ).toBe(0);
  });

  it("is counted by the quality report from the evaluation login's decisions, ranked by nothing", async () => {
    const report = researchQualitySchema.parse(await researchQuality(api));
    expect(report.reading).toMatch(/^Records are not ranked\./);
    const quality = report.mandates.find((entry) => entry.mandate.id === mandateId);
    expect(quality?.methodology).toBe("procurement-hypotheses-v1");
    const decided = (kind: string) =>
      counted(
        "select count(distinct hypothesis_id) from hypothesis_decisions where mandate_id = $1 and kind = $2",
        [mandateId, kind],
      );
    expect(quality?.counts.proposed).toBe(
      await counted("select count(*) from hypotheses where mandate_id = $1", [mandateId]),
    );
    expect(quality?.counts.passedScreening).toBe(await decided("nominated"));
    expect(quality?.counts.confirmed).toBe(await decided("confirmed"));
    expect(quality?.counts.rejected).toBe(await decided("rejected"));
    expect(quality?.counts.refuted).toBe(await decided("refuted"));
    expect(quality?.counts.validationTested).toBe(await decided("forward-registered"));
    expect(quality?.counts.validated).toBe(await decided("forward-validated"));
    expect(quality?.counts.failedValidation).toBe(await decided("forward-failed"));
    expect(quality?.counts.incomplete).toBe(await decided("incomplete"));
    expect(quality?.counts.pendingValidation).toBe(0);
    // Each rate carries the counts it is computed from.
    expect(quality?.rates.rejection).toEqual({
      numerator: quality?.counts.rejected,
      denominator: (quality?.counts.confirmed ?? 0) + (quality?.counts.rejected ?? 0),
      value:
        (quality?.counts.confirmed ?? 0) + (quality?.counts.rejected ?? 0) === 0
          ? null
          : (quality?.counts.rejected ?? 0) /
            ((quality?.counts.confirmed ?? 0) + (quality?.counts.rejected ?? 0)),
    });
    // Every counted result was verified by another login.
    expect(quality?.evidence.countedResults).toBeGreaterThan(0);
    expect(quality?.evidence.verifiedByAnotherLogin.numerator).toBe(
      quality?.evidence.countedResults,
    );
    expect(quality?.evidence.mismatchedVerifications).toBe(0);
    // The fixed limitations say what the claims are not.
    expect(quality?.limitations.join(" ")).toMatch(/not causal findings/);
  });

  it("reads back as the command centre shows it: the register, each claim with its dossier, and the mandate", async () => {
    // As the API's login, through the read models, in their contracts' shapes.
    const register = hypothesisRegisterSchema.parse(await hypothesisRegister(api, mandateId));
    expect(register.stage).toBe("scored");
    expect(register.hypotheses).toHaveLength(register.counters.registered);
    expect(register.counters.registered).toBeLessThanOrEqual(register.budget.hypotheses);
    expect(register.counters.forwardRegistered).toBeLessThanOrEqual(register.budget.forward);
    // Criterion 12 (V17): the costs, as the ledger records them, the API's login reading them.
    const { costs } = register;
    const ledger = await rows(
      `select (select count(*) from provider_calls where mandate_id = $1)::int as calls,
              (select count(*) from provider_calls where mandate_id = $1 and status = 'failed')::int as failed,
              (select count(*) from provider_calls where mandate_id = $1 and status = 'completed' and http_status >= 400)::int as refused,
              (select count(distinct d.hypothesis_id) from hypothesis_decisions d
                where d.mandate_id = $1 and d.kind in ('forward-validated', 'forward-failed', 'incomplete')
                  and exists (select 1 from hypothesis_decisions r
                               where r.hypothesis_id = d.hypothesis_id and r.kind = 'forward-registered'))::int as scored,
              (select count(*) from provider_calls where mandate_id = $1 and cost_usd > 0)::int as priced,
              (select coalesce(sum(cost_usd), 0) from provider_calls where mandate_id = $1)::float8 as usd,
              (select coalesce(sum(bytes), 0) from provider_calls where mandate_id = $1)::float8 as bytes,
              (select coalesce(sum(duration_ms), 0) from provider_calls where mandate_id = $1)::float8 as ms,
              (select count(*) from experiments where (specification::jsonb) #>> '{mandate,id}' = $1::text)::int as experiments,
              (select count(*) from execution_attempts a join experiments e on e.id = a.experiment_id
                where (e.specification::jsonb) #>> '{mandate,id}' = $1::text)::int as attempts`,
      [mandateId],
    );
    const recorded = ledger[0] ?? {};
    expect(costs.total.calls).toBe(recorded["calls"]);
    expect(costs.total.calls).toBeGreaterThan(0);
    expect(costs.total.failedCalls).toBe(recorded["failed"]);
    expect(costs.total.refusedCalls).toBe(recorded["refused"]);
    expect(costs.total.pricedCalls).toBe(recorded["priced"]);
    expect(costs.total.usd).toBeCloseTo(Number(recorded["usd"]), 9);
    expect(costs.total.bytes).toBe(recorded["bytes"]);
    expect(costs.total.sourceMilliseconds).toBe(recorded["ms"]);
    expect(costs.total.experiments).toBe(recorded["experiments"]);
    expect(costs.total.attempts).toBe(recorded["attempts"]);
    expect(costs.total.workerMilliseconds).toBeGreaterThan(0);
    // The activities add up to the total; each stage includes every earlier one.
    const keys = Object.keys(costs.total) as (keyof typeof costs.total)[];
    for (const key of keys) {
      const sum = costs.activities.reduce((value, entry) => value + entry.resources[key], 0);
      expect(sum).toBeCloseTo(costs.total[key], 6);
    }
    expect(costs.stages.map((entry) => entry.stage)).toEqual([...COST_STAGES]);
    expect(costs.activities.map((entry) => entry.activity)).toEqual(
      COST_ACTIVITIES.filter((activity) =>
        costs.activities.some((entry) => entry.activity === activity),
      ),
    );
    expect(costs.activities.map((entry) => entry.activity)).not.toContain("other");
    expect(costs.activities.map((entry) => entry.activity)).toEqual(
      expect.arrayContaining([
        "data-exploration",
        "generation",
        "screen",
        "confirm",
        "forward-score",
      ]),
    );
    const reached = {
      registered: register.counters.registered,
      nominated: register.counters.nominated,
      confirmed: register.counters.confirmed,
      "forward-registered": register.counters.forwardRegistered,
      // Every prediction is scored by now, validated, failed or incomplete.
      "forward-scored": recorded["scored"] as number,
      "forward-validated": register.counters.forwardValidated,
    };
    expect(reached["forward-scored"]).toBe(register.counters.forwardRegistered);
    let previous = costs.stages[0]?.through;
    for (const entry of costs.stages) {
      if (entry.stage !== "challenged") {
        expect(entry.hypotheses).toBe(reached[entry.stage]);
      }
      for (const key of keys) {
        expect(entry.through[key]).toBeGreaterThanOrEqual(previous?.[key] ?? 0);
        expect(entry.perHypothesis === null ? null : entry.perHypothesis[key]).toBe(
          entry.hypotheses === 0 ? null : entry.through[key] / entry.hypotheses,
        );
      }
      previous = entry.through;
    }
    // Every claim confirmed faced the held-out challenges before its power check.
    expect(costs.stages.find((entry) => entry.stage === "challenged")?.hypotheses).toBe(
      register.counters.confirmed,
    );
    // Nothing is left out of the last stage: no activity serves no stage here.
    expect(costs.stages.at(-1)?.through).toEqual(costs.total);
    let dossiers = 0;
    for (const summary of register.hypotheses) {
      const detail = hypothesisDetailSchema.parse(await hypothesisDetail(api, summary.id));
      expect(detail.status).toBe(summary.status);
      expect(detail.informationHash).toBe(sha256(canonicalJson(detail.information)));
      // Every test shown is the claim's own and was held: counted, verified by another login.
      for (const test of detail.tests) {
        expect(test.hypothesisId).toBe(summary.id);
      }
      expect(detail.decisions.map((decision) => decision.kind).at(-1) ?? null).toBe(summary.status);
      const { dossier } = detail;
      if (dossier === null) {
        continue;
      }
      dossiers += 1;
      expect(summary.claim.family).toBe("thin-competition");
      // Eligible for a person's review only when thin competition is forward-validated (5.3).
      expect(dossier.eligibleForReview).toBe(dossier.thinCompetition === "forward-validated");
      expect(dossier.notEstablished).toEqual(["whether a new supplier would win", "at what cost"]);
      // The scoring is over: nothing reads as pending.
      expect(["forward-pending", "confirmation-pending"]).not.toContain(dossier.thinCompetition);
      expect(dossier.contestability.lots).toBeGreaterThan(0);
    }
    // A dossier for each claim whose power check held: at least the planted cell's.
    expect(dossiers).toBeGreaterThan(0);
    expect(
      register.hypotheses.some(
        (summary) =>
          summary.claim.family === "thin-competition" &&
          summary.claim.cells.some(
            (cell) =>
              cell.cpvGroup === "722" && cell.country === "POL" && cell.procedure === "open",
          ),
      ),
    ).toBe(true);
    // The mandate's own page reads a hypothesis mandate's members too.
    const mandate = mandateDetailSchema.parse(await getMandate(api, mandateId));
    expect(new Set(mandate.members.map((member) => member.role))).toEqual(
      new Set(["collector", "proposer", "challenger"]),
    );
    expect(await hypothesisRegister(api, "00000000-0000-4000-8000-000000000000")).toBeUndefined();
    expect(await hypothesisDetail(api, "00000000-0000-4000-8000-000000000000")).toBeUndefined();
  });

  it("has no decision or label meaning a commercial opportunity", () => {
    expect(
      HYPOTHESIS_DECISIONS.filter((kind) => /opportun|winnable|attractive/.test(kind)),
    ).toEqual([]);
  });
});

describe("the testing budget, which nothing resets", () => {
  it("refuses a new version that would confirm on the claimed window", async () => {
    const content = testHypothesisMandate("eae-procurement-test-v2");
    await registerMandate(owner, content, mandateHash(content), SUPERVISOR_EMAIL);
    const refusal = await activateMandate(owner, content.name).catch((error: unknown) => error);
    expect(sqlStateOf(refusal)).toBe("EW001");
    expect(
      await scalar("select status from research_mandates where name = $1", [content.name]),
    ).toBe("registered");
  });

  it("refuses registrations beyond H, and reading the confirmation window before the freeze", async () => {
    const { fetch } = procurementSources();
    const content: HypothesisMandateContent = testHypothesisMandate(
      "eae-procurement-budget-v1",
      (mandate) => ({
        ...mandate,
        data: {
          ...mandate.data,
          windows: {
            exploration: mandate.data.windows.exploration,
            confirmation: { from: "2026-04-01", to: "2026-06-30" },
          },
        },
        families: {
          "thin-competition": { nominations: 2, minimumExcess: 0.1 },
          premium: { nominations: 1 },
        },
        testing: { ...mandate.testing, hypotheses: 3 },
      }),
    );
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const mandateId = registered.id;
    await driveUntil(
      mandateId,
      fetch,
      async () =>
        (await counted("select count(*) from hypotheses where mandate_id = $1", [mandateId])) >= 3,
      15,
    );
    // H is 3: the generators proposed more, and the database registered three.
    expect(
      await counted("select count(*) from hypotheses where mandate_id = $1", [mandateId]),
    ).toBe(3);
    expect(
      await counted(
        `select coalesce(sum(jsonb_array_length((r.content::jsonb) -> 'proposals')), 0) from execution_results r
           join experiments e on e.id = r.experiment_id
          where e.methodology = 'hypothesis-generate-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1`,
        [mandateId],
      ),
    ).toBeGreaterThan(3);
    // The collector may not read the confirmation window before the freeze.
    const [collector] = await rows(
      `select a.id, a.slug, a.ordinal, v.id as version, v.content_hash, v.definition, m.content_hash as mandate_hash
         from mandate_members mm join agents a on a.id = mm.agent_id
         join strategy_versions v on v.id = mm.strategy_version_id
         join research_mandates m on m.id = mm.mandate_id
        where mm.mandate_id = $1 and mm.role = 'collector'`,
      [mandateId],
    );
    const mandate = { id: mandateId, contentHash: String(collector?.["mandate_hash"]) };
    const specification: ProcurementDataSpecification = {
      methodology: "procurement-data-v1",
      engineVersion: "eae-hypothesis-1",
      purpose: "confirmatory",
      seedNamespace: "test/early",
      mandate,
      window: "confirmation",
      source: "search",
      cpvDivisions: content.data.cpvDivisions,
      countries: content.data.countries,
      units: ["2026-04-01"],
      members: [
        {
          agentId: String(collector?.["id"]),
          agentSlug: String(collector?.["slug"]),
          strategyVersionId: String(collector?.["version"]),
          strategyContentHash: String(collector?.["content_hash"]),
          strategy: collector?.[
            "definition"
          ] as ProcurementDataSpecification["members"][number]["strategy"],
        },
      ],
      evaluation: null,
    };
    const slug = `research-${mandate.contentHash.slice(0, 10)}-${String(collector?.["ordinal"])}-${sha256(canonicalJson(specification)).slice(0, 8)}`;
    const refusal = await createHypothesisExperiment(
      api,
      { userId: null, correlationId: "test-early-read" },
      { slug, name: "early read" },
      specification,
    ).catch((error: unknown) => error);
    expect(sqlStateOf(refusal)).toBe("EH002");
  }, 600_000);
});

describe("the information each role may read, and the nominations' limit", () => {
  // A mandate of its own, driven until the refinement generation's proposers
  // exist and none has run: the moment a tampered information set could slip in.
  let mandateId: string;
  let mandateHashOf: string;
  const { fetch } = procurementSources();
  const content = testHypothesisMandate("eae-procurement-reads-v1", (mandate) => ({
    ...mandate,
    data: {
      ...mandate.data,
      windows: {
        exploration: mandate.data.windows.exploration,
        confirmation: { from: "2026-07-01", to: "2026-09-30" },
      },
    },
    families: {
      "thin-competition": { nominations: 1, minimumExcess: 0.1 },
      premium: { nominations: 1 },
    },
  }));

  const slugOf = (ordinal: unknown, specification: unknown): string =>
    `research-${mandateHashOf.slice(0, 10)}-${String(ordinal)}-${sha256(canonicalJson(specification)).slice(0, 8)}`;

  const create = (
    ordinal: unknown,
    specification: HypothesisGenerateSpecification | ProcurementDataSpecification,
    name: string,
  ): Promise<unknown> =>
    createHypothesisExperiment(
      api,
      { userId: null, correlationId: randomUUID() },
      { slug: slugOf(ordinal, specification), name },
      specification,
    ).then(
      () => "ok",
      (error: unknown) => error,
    );

  it("reaches the refinement generation without the freeze", async () => {
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    mandateId = registered.id;
    mandateHashOf = String(
      await scalar("select content_hash from research_mandates where id = $1", [mandateId]),
    );
    const refinementProposers = () =>
      counted(
        "select count(*) from mandate_members where mandate_id = $1 and role = 'proposer' and generation = 1",
        [mandateId],
      );
    expect(
      await driveUntil(mandateId, fetch, async () => (await refinementProposers()) > 0, 30),
    ).toBe(true);
    expect(
      await counted(
        `select count(*) from experiments where methodology = 'hypothesis-generate-v1'
           and (specification::jsonb) #>> '{mandate,id}' = $1 and (specification::jsonb) ->> 'generation' = '1'`,
        [mandateId],
      ),
    ).toBe(0);
    expect(await events("nominations-frozen")).toBe(0);
  }, 600_000);

  const events = (kind: string) =>
    counted("select count(*) from mandate_events where mandate_id = $1 and kind = $2", [
      mandateId,
      kind,
    ]);

  it("refuses a refinement shown an exploration result other than as it stands, and accepts it as it stands", async () => {
    const [first] = await rows(
      `select e.specification from experiments e
        where e.methodology = 'hypothesis-generate-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1
          and (e.specification::jsonb) ->> 'generation' = '0'
        order by e.created_at limit 1`,
      [mandateId],
    );
    const [member] = await rows(
      `select a.id, a.slug, a.ordinal, v.id as version, v.content_hash, v.definition
         from mandate_members mm join agents a on a.id = mm.agent_id
         join strategy_versions v on v.id = mm.strategy_version_id
        where mm.mandate_id = $1 and mm.role = 'proposer' and mm.generation = 1
        order by mm.created_at limit 1`,
      [mandateId],
    );
    const screens = await rows(
      `select e.id, e.specification_hash from experiments e
        where e.methodology = 'hypothesis-test-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1
          and (e.specification::jsonb) ->> 'stage' = 'screen' and public.experiment_held(e.id)
        order by e.created_at`,
      [mandateId],
    );
    const cited = screens.map((row) => String(row["id"]));
    const [entry] = await rows(
      `select jsonb_build_object(
                'hypothesisId', h.id, 'claim', h.claim::jsonb,
                'estimate', public.result_estimate(public.claim_result(h.mandate_id, h.id, 'screen', $2::uuid[]), h.family),
                'lower80', public.result_lower80(public.claim_result(h.mandate_id, h.id, 'screen', $2::uuid[]), h.family),
                'refutedInExploration', public.hypothesis_has(h.id, 'refuted-in-exploration')) as shown
         from hypotheses h
        where h.mandate_id = $1 and h.generation = 0
          and public.claim_result(h.mandate_id, h.id, 'screen', $2::uuid[]) is not null
          and public.result_lower80(public.claim_result(h.mandate_id, h.id, 'screen', $2::uuid[]), h.family) <> 'null'::jsonb
        order by h.ordinal limit 1`,
      [mandateId, cited],
    );
    if (first === undefined || member === undefined || entry === undefined) {
      throw new Error(
        "The mandate has no first-generation run, refinement proposer or screened claim.",
      );
    }
    const base = JSON.parse(String(first["specification"])) as HypothesisGenerateSpecification;
    const shown = entry["shown"] as HypothesisGenerateSpecification["information"]["shown"][number];
    const specification = (
      shownEntries: typeof base.information.shown,
    ): HypothesisGenerateSpecification => ({
      ...base,
      generation: 1,
      members: [
        {
          agentId: String(member["id"]),
          agentSlug: String(member["slug"]),
          strategyVersionId: String(member["version"]),
          strategyContentHash: String(member["content_hash"]),
          strategy: member[
            "definition"
          ] as HypothesisGenerateSpecification["members"][number]["strategy"],
        },
      ],
      information: {
        data: base.information.data,
        results: screens.map((row) => ({
          experimentId: String(row["id"]),
          specificationHash: String(row["specification_hash"]),
        })),
        shown: shownEntries,
      },
    });
    const lower = Number(shown.lower80);
    for (const tampered of [
      { ...shown, lower80: lower + 0.25 },
      { ...shown, refutedInExploration: !shown.refutedInExploration },
    ]) {
      const refusal = await create(member["ordinal"], specification([tampered]), "tampered shown");
      expect(sqlStateOf(refusal)).toBe("EH002");
      expect(databaseMessage(refusal)).toMatch(/exactly as their exploration results stand/);
    }
    // The same run, shown the result as it stands, is accepted.
    const accepted = await create(member["ordinal"], specification([shown]), "shown as it stands");
    expect(accepted === "ok" ? "ok" : databaseMessage(accepted)).toBe("ok");
  }, 120_000);

  it("refuses the forward window before any prediction is registered", async () => {
    const [data] = await rows(
      `select e.specification from experiments e
        where e.methodology = 'procurement-data-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1
          and (e.specification::jsonb) ->> 'window' = 'exploration'
          and (e.specification::jsonb) ->> 'source' = 'search'
        order by e.created_at limit 1`,
      [mandateId],
    );
    const [collector] = await rows(
      "select a.ordinal from mandate_members mm join agents a on a.id = mm.agent_id where mm.mandate_id = $1 and mm.role = 'collector'",
      [mandateId],
    );
    if (data === undefined || collector === undefined) {
      throw new Error("The mandate has no collector or exploration data.");
    }
    const base = JSON.parse(String(data["specification"])) as ProcurementDataSpecification;
    const refusal = await create(
      collector["ordinal"],
      { ...base, window: "forward", purpose: "confirmatory", units: ["2026-11-01"] },
      "early forward",
    );
    expect(sqlStateOf(refusal)).toBe("EH002");
    expect(databaseMessage(refusal)).toMatch(
      /forward window is read only after the predictions are registered/,
    );
  });

  it("refuses a daily package its window's search data did not report", async () => {
    const [packages] = await rows(
      `select e.specification, a.ordinal from experiments e
         join agents a on a.id = ((e.specification::jsonb) #>> '{members,0,agentId}')::uuid
        where e.methodology = 'procurement-data-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1::text
          and (e.specification::jsonb) ->> 'source' = 'packages'
        order by e.created_at limit 1`,
      [mandateId],
    );
    if (packages === undefined) {
      throw new Error("The XML challenger read no exploration packages.");
    }
    const base = JSON.parse(String(packages["specification"])) as ProcurementDataSpecification;
    // An issue of the same year, but of no exploration day: its bid counts are another window's.
    const refusal = await create(
      packages["ordinal"],
      { ...base, units: ["202500001"] },
      "foreign package",
    );
    expect(sqlStateOf(refusal)).toBe("EH002");
    expect(databaseMessage(refusal)).toMatch(/packages lie in its window/);
  });

  it("refuses a daily package on a day's result that no longer holds", async () => {
    const [packages] = await rows(
      `select e.specification, a.ordinal from experiments e
         join agents a on a.id = ((e.specification::jsonb) #>> '{members,0,agentId}')::uuid
        where e.methodology = 'procurement-data-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1::text
          and (e.specification::jsonb) ->> 'source' = 'packages'
        order by e.created_at limit 1`,
      [mandateId],
    );
    if (packages === undefined) {
      throw new Error("The XML challenger read no exploration packages.");
    }
    const base = JSON.parse(String(packages["specification"])) as ProcurementDataSpecification;
    // An exploration day whose result holds, and whose issue the challenger did not read.
    const [day] = await rows(
      `select a.id, a.recorded_by, a.experiment_id, a.unit_index, (r.content::jsonb) ->> 'issue' as issue,
              (r.content::jsonb) ->> 'date' as date
         from experiments e join execution_attempts a on a.experiment_id = e.id
         join execution_results r on r.attempt_id = a.id
        where e.methodology = 'procurement-data-v1' and (e.specification::jsonb) #>> '{mandate,id}' = $1::text
          and (e.specification::jsonb) ->> 'window' = 'exploration' and (e.specification::jsonb) ->> 'source' = 'search'
          and a.role = 'counted' and a.status = 'completed' and public.held_result(e.id, a.unit_index) is not null
          and not ((r.content::jsonb) ->> 'issue' = any ($2::text[]))
        order by a.unit_index limit 1`,
      [mandateId, base.units],
    );
    if (day === undefined) {
      throw new Error("No exploration day holds outside the packages read.");
    }
    // A second verification, by the other worker, finds the day changed at the source.
    await requestVerification(
      api,
      { userId: null, correlationId: randomUUID() },
      String(day["id"]),
    );
    const { fetch: changed } = procurementSources({
      market: { thinFrom: String(day["date"]), thinLotsPerDay: 1 },
    });
    const loginOf = async (database: Database): Promise<string> =>
      String(
        (await database.$client.query<{ login: string }>("select current_user as login")).rows[0]
          ?.login,
      );
    const other = day["recorded_by"] === (await loginOf(workerA)) ? workerB : workerA;
    await runWorker(other, {
      worker: "worker-verifier",
      leaseSeconds: 600,
      maxAttempts: 3,
      logger,
      untilIdle: true,
      sources: { sources: changed },
    });
    expect(
      await scalar("select public.held_result($1::uuid, $2::integer) is null", [
        day["experiment_id"],
        day["unit_index"],
      ]),
    ).toBe(true);
    // Its issue is still in a counted result, but in none that holds: its package is not read.
    const refusal = await create(
      packages["ordinal"],
      { ...base, units: [String(day["issue"])] },
      "package of a day that no longer holds",
    );
    expect(sqlStateOf(refusal)).toBe("EH002");
    expect(databaseMessage(refusal)).toMatch(/packages lie in its window/);
  });

  it("refuses a family's nomination beyond N, even before the freeze", async () => {
    const eligible = await rows(
      `select h.id, h.family from hypotheses h
        where h.mandate_id = $1 and public.hypothesis_latest(h.id) is null
          and public.claim_result(h.mandate_id, h.id, 'screen', null) is not null
          and public.result_lower80(public.claim_result(h.mandate_id, h.id, 'screen', null), h.family) <> 'null'::jsonb
        order by h.ordinal`,
      [mandateId],
    );
    const family = (["thin-competition", "premium"] as const).find(
      (name) => eligible.filter((row) => row["family"] === name).length >= 2,
    );
    if (family === undefined) {
      throw new Error("No family has two screened claims to nominate.");
    }
    const [first, second] = eligible.filter((row) => row["family"] === family);
    const nominate = (hypothesisId: unknown) =>
      refusalAs(
        evaluator,
        `with doc as (
           select jsonb_build_object('screen', jsonb_build_object(
                    'hypothesisId', h.id,
                    'lower80', public.result_lower80(public.claim_result(h.mandate_id, h.id, 'screen', null), h.family)))::text as text
             from hypotheses h where h.id = $2)
         insert into hypothesis_decisions (mandate_id, hypothesis_id, kind, document, document_hash)
         select $1, $2, 'nominated', doc.text, encode(sha256(convert_to(doc.text, 'UTF8')), 'hex') from doc`,
        [mandateId, hypothesisId],
      );
    // N is 1 in each family: the first nomination is the family's one; the second is refused.
    expect(await nominate(first?.["id"])).toEqual({ code: "ok", message: "" });
    const refusal = await nominate(second?.["id"]);
    expect(refusal.code).toBe("EH001");
    expect(refusal.message).toMatch(/nominations are spent: at most N/);
    expect(await events("nominations-frozen")).toBe(0);
  });
});

describe("the freeze, which waits for the population", () => {
  it("is never recorded before every declared proposer has run, however the passes interleave", async () => {
    const { fetch } = procurementSources();
    const content = testHypothesisMandate("eae-procurement-population-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: mandate.data.windows.exploration,
          confirmation: { from: "2026-10-01", to: "2026-10-31" },
        },
      },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const frozen = () =>
      counted(
        "select count(*) from mandate_events where mandate_id = $1 and kind = 'nominations-frozen'",
        [registered.id],
      );
    // The evaluation service runs on its own schedule: before the steward has added anyone,
    // and between the steward's steps, it must not read an empty population as explored.
    await hypothesisEvaluationPass(evaluator, logger);
    expect(await frozen()).toBe(0);
    const direct = await refusalAs(evaluator, "select public.freeze_nominations($1::uuid)", [
      registered.id,
    ]);
    expect(direct.code).toBe("23514");
    expect(direct.message).toMatch(/every proposer has run/);
    await stewardStep(api, registered.id, { logger });
    await hypothesisEvaluationPass(evaluator, logger);
    expect(await frozen()).toBe(0);
    // Interleaved as a real deployment runs them, the freeze still comes only after exploration.
    for (let index = 0; index < 4; index += 1) {
      await stewardStep(api, registered.id, { logger });
      await hypothesisEvaluationPass(evaluator, logger);
      await round(registered.id, fetch);
    }
    expect(
      await counted(
        "select count(*) from mandate_members where mandate_id = $1 and role = 'proposer' and generation = 0",
        [registered.id],
      ),
    ).toBe(content.generators.length);
  }, 600_000);
});

describe("the forward registration's rules, which every new mandate declares (V17)", () => {
  const without = (rule: "eligibility" | "selection"): HypothesisMandateContent =>
    testHypothesisMandate(`eae-procurement-no-${rule}-v1`, (mandate) => {
      const forward: HypothesisMandateContent["testing"]["forward"] = {
        ...mandate.testing.forward,
      };
      if (rule === "eligibility") {
        delete forward.eligibility;
      } else {
        delete forward.selection;
      }
      return { ...mandate, testing: { ...mandate.testing, forward } };
    });

  it("are required by the owner's command and by the database, for either rule", async () => {
    for (const rule of ["eligibility", "selection"] as const) {
      const content = without(rule);
      await expect(
        registerMandate(owner, content, mandateHash(content), SUPERVISOR_EMAIL),
      ).rejects.toMatchObject({
        kind: "invalid",
        message: "A hypothesis mandate declares its forward eligibility and selection rules.",
      });
      // The database refuses the same, whoever writes the row.
      const text = canonicalJson(content);
      const refused = await refusalAs(
        owner,
        `insert into research_mandates (name, version, content, content_hash, status, supervisor_id, registered_by)
         values ($1, 1, $2, $3, 'registered', (select id from users where email = $4), current_user)`,
        [content.name, text, sha256(text), SUPERVISOR_EMAIL],
      );
      expect(refused.code).toBe("23514");
      expect(refused.message).toMatch(/declares its forward eligibility and selection rules/);
      expect(
        await counted("select count(*) from research_mandates where name = $1", [content.name]),
      ).toBe(0);
    }
    // A rule of another name is no rule: the contract refuses it.
    const renamed = testHypothesisMandate("eae-procurement-other-rule-v1", (mandate) => ({
      ...mandate,
      testing: {
        ...mandate.testing,
        forward: { ...mandate.testing.forward, selection: "first-k" as "distinct-patterns-v1" },
      },
    }));
    await expect(
      registerMandate(owner, renamed, mandateHash(renamed), SUPERVISOR_EMAIL),
    ).rejects.toMatchObject({ kind: "invalid" });
  });
});

describe("a mandate registered before V17", () => {
  it("keeps the procedure it was registered with: no rest of country in its power checks, and its registration accepted as before", async () => {
    // As Phase A's mandate was: registered under 0019, without the rules. 0019's own check of a
    // mandate is put back for the insert, then 0020's, in one transaction. The market has two
    // thin cells of one pattern and K takes every testable claim, so the old procedure
    // registers both, where the new one would register one.
    const content = testHypothesisMandate("eae-procurement-before-v17-v1", (mandate) => {
      const forward: HypothesisMandateContent["testing"]["forward"] = {
        ...mandate.testing.forward,
      };
      delete forward.eligibility;
      delete forward.selection;
      return {
        ...mandate,
        data: {
          ...mandate.data,
          windows: {
            exploration: { from: "2025-11-16", to: "2025-12-31" },
            confirmation: { from: "2026-11-15", to: "2026-11-28" },
          },
        },
        testing: { ...mandate.testing, forward: { ...forward, predictions: 4 } },
      };
    });
    const text = canonicalJson(content);
    await owner.$client.query("begin");
    try {
      await owner.$client.query(
        definedBy("0019_hypothesis_integrity.sql", "check_hypothesis_mandate"),
      );
      await owner.$client.query(
        `insert into research_mandates (name, version, content, content_hash, status, supervisor_id, registered_by)
         values ($1, 1, $2, $3, 'registered', (select id from users where email = $4), '')`,
        [content.name, text, sha256(text), SUPERVISOR_EMAIL],
      );
      await owner.$client.query(
        definedBy("0020_forward_registration_rules.sql", "check_hypothesis_mandate"),
      );
      await owner.$client.query("commit");
    } catch (error) {
      await owner.$client.query("rollback");
      throw error;
    }
    await activateMandate(owner, content.name);
    const id = String(
      await scalar("select id from research_mandates where name = $1", [content.name]),
    );
    // 0020's check is back: the same content is refused as a new registration.
    const againText = text.replace(
      '"eae-procurement-before-v17-v1"',
      '"eae-procurement-before-v17-again-v1"',
    );
    const again = await refusalAs(
      owner,
      `insert into research_mandates (name, version, content, content_hash, status, supervisor_id, registered_by)
       values ('eae-procurement-before-v17-again-v1', 1, $1, $2, 'registered', (select id from users where email = $3), '')`,
      [againText, sha256(againText), SUPERVISOR_EMAIL],
    );
    expect(again.code).toBe("23514");
    expect(again.message).toMatch(/declares its forward eligibility and selection rules/);
    const { fetch } = procurementSources({ market: { secondThin: true } });
    expect(
      await driveUntil(
        id,
        fetch,
        async () =>
          (await counted(
            "select count(*) from hypothesis_batches where mandate_id = $1 and kind = 'forward-registration'",
            [id],
          )) > 0,
      ),
    ).toBe(true);
    const powers = await rows(
      "select result from public.claim_results($1, 'forward-power', null)",
      [id],
    );
    expect(powers.length).toBeGreaterThan(0);
    for (const row of powers) {
      const power = (row["result"] as { power: Record<string, unknown> }).power;
      expect("rest" in power).toBe(false);
      expect(power["reason"]).not.toBe("rest-not-known");
    }
    // The K first: both claims of the one pattern registered, and the database accepted it.
    const registrations = await registrationsOf(owner, id);
    const patterns = (
      await rows("select id, family, claim from hypotheses where mandate_id = $1", [id])
    ).map((row) => ({
      id: String(row["id"]),
      patterns: claimPatterns(
        row["family"] as HypothesisFamily,
        JSON.parse(String(row["claim"])) as Claim,
      ),
    }));
    const taken = registrations.flatMap(
      (entry) => patterns.find((claim) => claim.id === entry.hypothesisId)?.patterns ?? [],
    );
    expect(taken.filter((pattern) => pattern === "thin-competition|POL|72").length).toBeGreaterThan(
      1,
    );
    // Then through forward scoring under the current shared code, as Phase B will be (V19): every
    // prediction decided once, an incomplete one at p = 1, and the mandate completed.
    const [first] = registrations;
    if (first === undefined) {
      throw new Error("No prediction was registered.");
    }
    await setToday(dayAfter(first.extendedTo));
    try {
      expect(await driveUntil(id, fetch, async () => (await statusOf(id)) !== "active", 30)).toBe(
        true,
      );
      expect(await statusOf(id)).toBe("completed");
      const scoring = JSON.parse(
        String(
          await scalar(
            "select document from hypothesis_batches where mandate_id = $1 and kind = 'forward-scoring'",
            [id],
          ),
        ),
      ) as { outcomes: { hypothesisId: string; decision: string; pValue: number }[] };
      expect(scoring.outcomes.map((outcome) => outcome.hypothesisId).sort()).toEqual(
        registrations.map((entry) => entry.hypothesisId).sort(),
      );
      // Phase B's scoring behaviour, pinned (V19): on these fixed sources, exactly these
      // outcomes, by claim (the ids are random), with their p-values.
      const claims = new Map(
        (await rows("select id, claim from hypotheses where mandate_id = $1", [id])).map((row) => [
          String(row["id"]),
          String(row["claim"]),
        ]),
      );
      const outcomes = scoring.outcomes
        .map(
          (outcome) =>
            [claims.get(outcome.hypothesisId), outcome.decision, outcome.pValue] as const,
        )
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      const PINNED = [
        [
          '{"cells":[{"country":"CZE","cpvGroup":"791","procedure":"other"}],"family":"premium"}',
          "forward-validated",
          7.29310308689092e-56,
        ],
        [
          '{"cells":[{"country":"POL","cpvGroup":"721","procedure":"open"},{"country":"POL","cpvGroup":"722","procedure":"open"}],"family":"thin-competition"}',
          "incomplete",
          1,
        ],
        [
          '{"cells":[{"country":"POL","cpvGroup":"722","procedure":"open"}],"family":"thin-competition"}',
          "forward-validated",
          7.595497614370164e-10,
        ],
      ] as const;
      expect(outcomes.map(([claim, decision]) => [claim, decision])).toEqual(
        PINNED.map(([claim, decision]) => [claim, decision]),
      );
      outcomes.forEach(([, , pValue], index) => {
        const expected = PINNED[index]?.[2] ?? Number.NaN;
        expect(Math.abs(pValue - expected)).toBeLessThanOrEqual(Math.abs(expected) * 1e-9);
      });
      for (const outcome of scoring.outcomes) {
        expect(["forward-validated", "forward-failed", "incomplete"]).toContain(outcome.decision);
        if (outcome.decision === "incomplete") {
          expect(outcome.pValue).toBe(1);
        }
      }
      expect(
        await counted(
          "select count(*) from hypothesis_decisions where mandate_id = $1 and kind in ('forward-validated', 'forward-failed', 'incomplete')",
          [id],
        ),
      ).toBe(registrations.length);
    } finally {
      await setToday(TODAY);
    }
  }, 900_000);
});

describe("the diversity of the forward predictions (V17)", () => {
  it("registers no two predictions of one pattern, and the database refuses a registration chosen without the rule", async () => {
    // Two thin cells of one pattern (thin competition in Polish IT services, 722 and 721), and K
    // as large as the nominations (K <= N), so every testable claim: without the rule both would be registered.
    const { fetch } = procurementSources({ market: { secondThin: true } });
    // A confirmation window no other test claims; the forward window's weeks a year earlier
    // lie in the exploration window, so each claim's expected count is known.
    const content = testHypothesisMandate("eae-procurement-diversity-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: { from: "2025-11-16", to: "2025-12-31" },
          confirmation: { from: "2026-11-01", to: "2026-11-14" },
        },
      },
      testing: {
        ...mandate.testing,
        forward: { ...mandate.testing.forward, predictions: 4 },
      },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const id = registered.id;
    const confirmedClaims = () =>
      counted(
        "select count(*) from hypotheses where mandate_id = $1 and public.hypothesis_latest(id) = 'confirmed'",
        [id],
      );
    const powerUnits = () =>
      counted("select count(*) from public.stage_units($1, array['forward-power'])", [id]);
    const powerHeld = () =>
      counted(
        "select count(*) from public.claim_results($1, 'forward-power', null) where result is not null",
        [id],
      );
    const unheld = () =>
      counted(
        `select count(*) from public.stage_units($1, array['challenge-confirmation', 'forward-power']) s
          where public.held_result(s.experiment_id, s.unit) is null`,
        [id],
      );
    // Every round as usual until the power checks exist; then the workers only, so that a
    // registration can be offered to the database before the evaluation login records its own.
    let held = false;
    let challengesSeenUnheld = false;
    let partlyChallengedSeen = false;
    // Criterion 12's "challenged", computed here from the held units: refuted by one, or the
    // mandate's minimum of its kinds held, the XML re-derivation among them.
    const challengedNow = async (): Promise<{ challenged: number; partly: number }> => {
      const kinds = new Map<string, Set<string>>();
      const refuted = new Set<string>();
      for (const unit of await stageUnits(owner, id, ["challenge-confirmation"])) {
        if (unit.content === null || unit.challenge === null) {
          continue;
        }
        const held = kinds.get(unit.hypothesisId) ?? new Set<string>();
        held.add(unit.challenge);
        kinds.set(unit.hypothesisId, held);
        if ((unit.content as { challenge?: { refuted?: unknown } }).challenge?.refuted === true) {
          refuted.add(unit.hypothesisId);
        }
      }
      const full = (id: string, held: Set<string>): boolean =>
        refuted.has(id) ||
        (held.size >= content.testing.challenges.minimum && held.has("xml-rederivation"));
      const entries = [...kinds];
      return {
        challenged: entries.filter(([id, held]) => full(id, held)).length,
        partly: entries.filter(([id, held]) => !full(id, held)).length,
      };
    };
    for (let index = 0; index < 80 && !held; index += 1) {
      await stewardStep(api, id, { logger });
      // Criterion 12: a claim counts as challenged only once a held-out challenge of it holds.
      // Right after the steward creates the held-out challenges, before any worker has run
      // them, none is challenged although claims are confirmed.
      const challenges = await stageUnits(owner, id, ["challenge-confirmation"]);
      if (!challengesSeenUnheld && challenges.length > 0) {
        expect(challenges.every((unit) => unit.content === null)).toBe(true);
        const register = hypothesisRegisterSchema.parse(await hypothesisRegister(api, id));
        expect(register.counters.confirmed).toBeGreaterThan(0);
        expect(
          register.costs.stages.find((entry) => entry.stage === "challenged")?.hypotheses,
        ).toBe(0);
        challengesSeenUnheld = true;
      }
      for (const [database, worker] of [
        [workerA, "worker-a"],
        [workerB, "worker-b"],
      ] as const) {
        await runWorker(database, {
          worker,
          leaseSeconds: 600,
          maxAttempts: 3,
          logger,
          untilIdle: true,
          sources: { sources: fetch },
        });
      }
      const now = await challengedNow();
      const shown = hypothesisRegisterSchema.parse(await hypothesisRegister(api, id));
      expect(shown.costs.stages.find((entry) => entry.stage === "challenged")?.hypotheses).toBe(
        now.challenged,
      );
      partlyChallengedSeen ||= now.partly > 0;
      if ((await powerUnits()) > 0) {
        // What the evaluation login does before it registers: the upheld refutations first.
        await recordRefutations(evaluator, id, "challenge-confirmation");
        held = (await unheld()) === 0 && (await powerHeld()) === (await confirmedClaims());
        continue;
      }
      await hypothesisEvaluationPass(evaluator, logger);
    }
    expect(challengesSeenUnheld).toBe(true);
    // Some claim was seen with some of its held-out challenges held but not all: not challenged.
    expect(partlyChallengedSeen).toBe(true);
    expect(held).toBe(true);
    expect(
      await counted(
        "select count(*) from hypothesis_batches where mandate_id = $1 and kind = 'forward-registration'",
        [id],
      ),
    ).toBe(0);

    // The registration as the module would choose it without the rule.
    const mandate = await hypothesisMandate(owner, id);
    const confirmation = JSON.parse(
      String(
        await scalar(
          "select document from hypothesis_batches where mandate_id = $1 and kind = 'confirmation'",
          [id],
        ),
      ),
    ) as { pValues: { hypothesisId: string; pValue: number }[] };
    const pValues = new Map(
      confirmation.pValues.map((entry) => [entry.hypothesisId, entry.pValue]),
    );
    const units = new Map(
      (await stageUnits(owner, id, ["forward-power"])).map((unit) => [unit.hypothesisId, unit]),
    );
    const candidates: Powered[] = (await claimsOf(owner, id))
      .filter((claim) => claim.latest === "confirmed")
      .map((claim) => {
        const power = hypothesisTestResultSchema.parse(units.get(claim.id)?.content).power;
        if (power === null) {
          throw new Error("A confirmed claim's power check is not held.");
        }
        return {
          hypothesisId: claim.id,
          claimHash: claim.claimHash,
          family: claim.family,
          ordinal: claim.ordinal,
          claim: claim.claim,
          confirmPValue: pValues.get(claim.id) ?? 1,
          power,
        };
      });
    const patterns = new Map(
      candidates.map((candidate) => [
        candidate.hypothesisId,
        claimPatterns(candidate.family, candidate.claim),
      ]),
    );
    const patternsOf = (registrations: readonly { hypothesisId: string }[]): string[] =>
      registrations.flatMap((entry) => patterns.get(entry.hypothesisId) ?? []);
    const forwardWithout: HypothesisMandateContent["testing"]["forward"] = {
      ...mandate.testing.forward,
    };
    delete forwardWithout.selection;
    const without = forwardRegistrationDocument({
      power: (await stageExperiments(owner, id, "forward-power")).map(
        (experiment) => experiment.id,
      ),
      candidates,
      testing: { ...mandate.testing, forward: forwardWithout },
      registeredOn: await databaseToday(owner),
    });
    // Without the rule, two predictions of one pattern: the case the rule exists for.
    const overlapping = patternsOf(without.registrations);
    expect(new Set(overlapping).size).toBeLessThan(overlapping.length);
    const text = canonicalJson(without);
    const refused = await refusalAs(
      evaluator,
      `insert into hypothesis_batches (mandate_id, kind, document, document_hash, evaluator)
       values ($1, 'forward-registration', $2, $3, '')`,
      [id, text, sha256(text)],
    );
    expect(refused.code).toBe("23514");
    expect(refused.message).toMatch(/as recomputed/);

    // The evaluation login's own registration: one prediction of each pattern.
    expect(
      await driveUntil(
        id,
        fetch,
        async () =>
          (await counted(
            "select count(*) from hypothesis_batches where mandate_id = $1 and kind = 'forward-registration'",
            [id],
          )) > 0,
      ),
    ).toBe(true);
    const registrations = await registrationsOf(owner, id);
    const taken = patternsOf(registrations);
    expect(registrations.length).toBeGreaterThan(0);
    expect(registrations.length).toBeLessThan(without.registrations.length);
    expect(new Set(taken).size).toBe(taken.length);
    expect(taken).toContain("thin-competition|POL|72");
    // Registered, and none scored yet: the forward window has not been read.
    const afterRegistration = hypothesisRegisterSchema.parse(await hypothesisRegister(api, id));
    const stageOf = (stage: string) =>
      afterRegistration.costs.stages.find((entry) => entry.stage === stage);
    expect(stageOf("forward-registered")?.hypotheses).toBe(registrations.length);
    expect(stageOf("forward-scored")?.hypotheses).toBe(0);
    expect(stageOf("forward-scored")?.perHypothesis).toBeNull();
  }, 600_000);
});

describe("a mandate that cannot finish as planned", () => {
  it("reads a window again when a verification finds the source changed, and goes on", async () => {
    // One exploration day answers differently to its verifier's live re-read, once.
    const { fetch } = procurementSources({ flakyDay: "2025-02-10" });
    const content = testHypothesisMandate("eae-procurement-reread-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: { from: "2025-01-01", to: "2025-03-31" },
          confirmation: { from: "2025-04-01", to: "2025-07-15" },
        },
      },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const mandateId = registered.id;
    expect(
      await driveUntil(
        mandateId,
        fetch,
        async () =>
          (await counted("select count(*) from hypotheses where mandate_id = $1", [mandateId])) > 0,
        20,
      ),
    ).toBe(true);
    // The first read was contradicted, so it can never hold; the window was read again, once.
    expect(
      await counted(
        `select count(*) from execution_attempts v join execution_attempts c on c.id = v.verifies_attempt_id
           join experiments e on e.id = c.experiment_id
          where (e.specification::jsonb) #>> '{mandate,id}' = $1 and v.error_code = 'source-disagrees'`,
        [mandateId],
      ),
    ).toBe(1);
    expect(
      await counted(
        `select count(*) from experiments e where e.methodology = 'procurement-data-v1'
            and (e.specification::jsonb) #>> '{mandate,id}' = $1
            and (e.specification::jsonb) ->> 'window' = 'exploration' and (e.specification::jsonb) ->> 'source' = 'search'`,
        [mandateId],
      ),
    ).toBe(2);
    // Every claim rests on the data that holds, never on the contradicted read.
    expect(
      await counted(
        `select count(*) from hypotheses h join experiments e on e.id = h.proposal_experiment_id
          where h.mandate_id = $1 and not public.experiment_held(e.id)`,
        [mandateId],
      ),
    ).toBe(0);
    await rows(
      "update research_mandates set status = 'terminated', end_reason = 'test over' where id = $1",
      [mandateId],
    );
  }, 600_000);

  it("retries a day the source rate-limits without counting it as an attempt, and goes on", async () => {
    // TED answers one exploration day 429 four times: more than a unit's three attempts.
    const { fetch } = procurementSources({ rateLimitedDay: { date: "2024-01-15", reads: 4 } });
    // The workers' pacer, recording what the gateway asks of it (it never waits here).
    const paced: string[] = [];
    const observed: string[] = [];
    const pacer: SourcePacer = {
      ready: (provider) => {
        paced.push(provider);
        return Promise.resolve();
      },
      observe: (provider, status) => {
        observed.push(`${provider} ${String(status)}`);
      },
    };
    const content = testHypothesisMandate("eae-procurement-rate-limited-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: { from: "2024-01-01", to: "2024-03-31" },
          confirmation: { from: "2024-04-01", to: "2024-07-15" },
        },
      },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const mandateId = registered.id;
    expect(
      await driveUntil(
        mandateId,
        fetch,
        async () =>
          (await counted("select count(*) from hypotheses where mandate_id = $1", [mandateId])) > 0,
        20,
        pacer,
      ),
    ).toBe(true);
    // Every call took its slot from the pacer, which saw each of TED's four 429s.
    expect(paced.length).toBe(
      await counted("select count(*) from provider_calls where mandate_id = $1", [mandateId]),
    );
    expect(observed.filter((entry) => entry === "ted 429")).toHaveLength(4);
    expect(observed).toHaveLength(paced.length);
    const ofMandate = `join experiments e on e.id = a.experiment_id
      where (e.specification::jsonb) #>> '{mandate,id}' = $1`;
    // Four rate-limited attempts, each call charged and recorded as TED answered it...
    expect(
      await counted(
        `select count(*) from execution_attempts a ${ofMandate}
            and a.role = 'counted' and a.status = 'failed' and a.error_code = 'source-rate-limited'`,
        [mandateId],
      ),
    ).toBe(4);
    expect(
      await counted(
        "select count(*) from provider_calls where mandate_id = $1 and http_status = 429",
        [mandateId],
      ),
    ).toBe(4);
    // Criterion 12: the register counts them as answered with an error, none as unanswered.
    const shown = hypothesisRegisterSchema.parse(await hypothesisRegister(api, mandateId));
    expect(shown.costs.total.refusedCalls).toBe(4);
    expect(shown.costs.total.failedCalls).toBe(0);
    // ...none of them a refusal, and the day was counted and verified in the end.
    expect(
      await counted(
        `select count(*) from execution_attempts a ${ofMandate} and a.error_code = 'source-refused'`,
        [mandateId],
      ),
    ).toBe(0);
    expect(
      await counted(
        `select count(*) from mandate_events where mandate_id = $1 and kind = 'attention-required'
            and details ->> 'reason' like 'unit-failed:%'`,
        [mandateId],
      ),
    ).toBe(0);
    expect(
      await counted(
        `select count(*) from experiments e where e.methodology = 'procurement-data-v1'
            and (e.specification::jsonb) #>> '{mandate,id}' = $1
            and (e.specification::jsonb) ->> 'window' = 'exploration' and not public.experiment_held(e.id)`,
        [mandateId],
      ),
    ).toBe(0);
    await rows(
      "update research_mandates set status = 'terminated', end_reason = 'test over' where id = $1",
      [mandateId],
    );
  }, 600_000);

  it("retries each failed unit on its own attempts, and asks a person after twenty rate-limited ones", async () => {
    // One exploration day TED always refuses, another it always rate-limits, in one experiment.
    const { fetch } = procurementSources({
      refusedDay: "2022-11-01",
      rateLimitedDay: { date: "2022-11-02", reads: Number.POSITIVE_INFINITY },
    });
    const content = testHypothesisMandate("eae-procurement-retries-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: { from: "2022-10-01", to: "2022-12-31" },
          confirmation: { from: "2023-01-01", to: "2023-06-30" },
        },
      },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const mandateId = registered.id;
    const flagged = () =>
      counted(
        `select count(*) from mandate_events where mandate_id = $1 and kind = 'attention-required'
            and details ->> 'reason' like 'unit-failed:%'`,
        [mandateId],
      );
    expect(await driveUntil(mandateId, fetch, async () => (await flagged()) === 2, 30)).toBe(true);
    const failures = (code: string) =>
      counted(
        `select count(*) from execution_attempts a join experiments e on e.id = a.experiment_id
          where (e.specification::jsonb) #>> '{mandate,id}' = $1
            and a.role = 'counted' and a.status = 'failed' and a.error_code = $2`,
        [mandateId, code],
      );
    // The refused day had its three attempts, never more for its sibling's sake; the rate-limited one twenty.
    expect(await failures("source-refused")).toBe(3);
    expect(await failures("source-rate-limited")).toBe(20);
    await round(mandateId, fetch);
    expect(await failures("source-refused")).toBe(3);
    expect(await failures("source-rate-limited")).toBe(20);
    await rows(
      "update research_mandates set status = 'terminated', end_reason = 'test over' where id = $1",
      [mandateId],
    );
  }, 600_000);

  it("ends when the forward window's source changes under verification: every pending prediction incomplete, never read again", async () => {
    // A clock a year before the others', so this mandate's windows are its own.
    await setToday("2024-11-29");
    try {
      // The verifier's live re-read of one forward day finds it changed.
      const { fetch } = procurementSources({ flakyDay: "2024-12-02" });
      const content = testHypothesisMandate("eae-procurement-forward-changed-v1", (mandate) => ({
        ...mandate,
        data: {
          ...mandate.data,
          windows: {
            exploration: { from: "2023-09-01", to: "2023-10-15" },
            confirmation: { from: "2023-10-16", to: "2024-03-31" },
          },
        },
      }));
      const registered = await registerMandate(
        owner,
        content,
        mandateHash(content),
        SUPERVISOR_EMAIL,
      );
      await activateMandate(owner, content.name);
      const mandateId = registered.id;
      const registrationDocument = () =>
        scalar(
          "select document from hypothesis_batches where mandate_id = $1 and kind = 'forward-registration'",
          [mandateId],
        );
      expect(
        await driveUntil(
          mandateId,
          fetch,
          async () => (await registrationDocument()) !== undefined,
        ),
      ).toBe(true);
      const { registrations } = JSON.parse(String(await registrationDocument())) as {
        registrations: { hypothesisId: string; windowFrom: string; windowTo: string }[];
      };
      const [first] = registrations;
      if (first === undefined) {
        throw new Error("No prediction was registered.");
      }
      expect(first.windowFrom <= "2024-12-02" && "2024-12-02" <= first.windowTo).toBe(true);
      await setToday(dayAfter(first.windowTo));
      expect(
        await driveUntil(
          mandateId,
          fetch,
          async () => (await statusOf(mandateId)) !== "active",
          30,
        ),
      ).toBe(true);
      await hypothesisEvaluationPass(evaluator, logger);
      expect(await statusOf(mandateId)).toBe("completed");
      expect(
        String(await scalar("select end_reason from research_mandates where id = $1", [mandateId])),
      ).toMatch(/source changed/);
      // The forward window was read once, and contradicted.
      expect(
        await counted(
          `select count(*) from experiments e where e.methodology = 'procurement-data-v1'
              and (e.specification::jsonb) #>> '{mandate,id}' = $1 and (e.specification::jsonb) ->> 'window' = 'forward'`,
          [mandateId],
        ),
      ).toBe(1);
      // Every prediction is incomplete: never a pass or a fail.
      for (const registration of registrations) {
        expect(
          await scalar("select public.hypothesis_latest($1::uuid)", [registration.hypothesisId]),
        ).toBe("incomplete");
      }
      expect(
        await counted(
          "select count(*) from hypothesis_decisions where mandate_id = $1 and kind in ('forward-validated', 'forward-failed')",
          [mandateId],
        ),
      ).toBe(0);
    } finally {
      await setToday(TODAY);
    }
  }, 600_000);

  it("requests an experiment the loop created but never requested, the next time it runs", async () => {
    const content = testHypothesisMandate("eae-procurement-unrequested-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: { from: "2022-04-01", to: "2022-06-30" },
          confirmation: { from: "2022-07-01", to: "2022-09-30" },
        },
      },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const mandateId = registered.id;
    const unrequested = () =>
      counted(
        `select count(*) from experiments e where (e.specification::jsonb) #>> '{mandate,id}' = $1
            and not exists (select 1 from execution_jobs j where j.experiment_id = e.id)`,
        [mandateId],
      );
    const experiments = () =>
      counted(
        "select count(*) from experiments e where (e.specification::jsonb) #>> '{mandate,id}' = $1",
        [mandateId],
      );
    // The loop stops between creating its first experiment and requesting it, as a crash would.
    await rows("revoke insert on execution_jobs from ecosystem_runtime");
    try {
      for (let step = 0; step < 5 && (await experiments()) === 0; step += 1) {
        await stewardStep(api, mandateId, { logger });
      }
    } finally {
      await rows("grant insert on execution_jobs to ecosystem_runtime");
    }
    expect(await experiments()).toBe(1);
    expect(await unrequested()).toBe(1);
    await stewardStep(api, mandateId, { logger });
    expect(await unrequested()).toBe(0);
    await rows(
      "update research_mandates set status = 'terminated', end_reason = 'test over' where id = $1",
      [mandateId],
    );
  }, 600_000);

  it("ends exhausted when its budget runs out, and records every claim still pending as incomplete", async () => {
    const { fetch } = procurementSources();
    // Enough calls for the exploration window and its verification, not for the confirmation window.
    const content = testHypothesisMandate("eae-procurement-exhausted-v1", (mandate) => ({
      ...mandate,
      data: {
        ...mandate.data,
        windows: {
          exploration: { from: "2025-06-01", to: "2025-07-15" },
          confirmation: { from: "2025-07-16", to: "2025-10-15" },
        },
      },
      budget: { ...mandate.budget, totalCalls: 150, perAgentCalls: 150, perGenerationCalls: 150 },
    }));
    const registered = await registerMandate(
      owner,
      content,
      mandateHash(content),
      SUPERVISOR_EMAIL,
    );
    await activateMandate(owner, content.name);
    const mandateId = registered.id;
    expect(
      await driveUntil(mandateId, fetch, async () => (await statusOf(mandateId)) !== "active", 40),
    ).toBe(true);
    expect(await statusOf(mandateId)).toBe("exhausted");
    // The budget ran out after the freeze, with claims nominated and awaiting the batch.
    expect(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and kind = 'nominated'",
        [mandateId],
      ),
    ).toBeGreaterThan(0);
    await hypothesisEvaluationPass(evaluator, logger);
    // Nothing is left reading as pending: every nominated claim is incomplete, never a pass or a fail.
    expect(
      await counted(
        `select count(*) from hypotheses h where h.mandate_id = $1
            and public.hypothesis_latest(h.id) in ('nominated', 'forward-registered', 'forward-extended')`,
        [mandateId],
      ),
    ).toBe(0);
    expect(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and kind = 'incomplete'",
        [mandateId],
      ),
    ).toBe(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and kind = 'nominated'",
        [mandateId],
      ),
    );
    expect(
      await counted(
        "select count(*) from hypothesis_decisions where mandate_id = $1 and kind in ('confirmed', 'rejected', 'forward-validated', 'forward-failed')",
        [mandateId],
      ),
    ).toBe(0);
  }, 600_000);
});
