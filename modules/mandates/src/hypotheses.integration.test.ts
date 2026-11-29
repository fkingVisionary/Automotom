import { createHash } from "node:crypto";

import {
  canonicalJson,
  HYPOTHESIS_DECISIONS,
  type HypothesisMandateContent,
  type ProcurementDataSpecification,
  type SourceFetch,
} from "@ecosystem/contracts";
import { closeDatabase, createDatabase, runMigrations, type Database } from "@ecosystem/database";
import { createHypothesisExperiment, runWorker } from "@ecosystem/experiments";
import { hypothesisEvaluationPass, sqlStateOf } from "@ecosystem/hypotheses";
import { createLogger } from "@ecosystem/logging";
import { createTestDatabase, type TestDatabase } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { activateMandate, mandateHash, registerMandate } from "./owner.js";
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
async function round(mandateId: string, sources: SourceFetch): Promise<void> {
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
      sources: { sources },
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
): Promise<boolean> {
  for (let index = 0; index < rounds; index += 1) {
    if (await done()) {
      return true;
    }
    await round(mandateId, sources);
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
  const { fetch } = procurementSources();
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
    for (const entry of registration.registrations) {
      expect(entry.expectedLots).toBeGreaterThanOrEqual(entry.minimumLots);
      expect(entry.windowFrom).toBe(dayAfter(TODAY));
      expect(entry.alpha).toBe(0.025);
    }
    expect(await events("forward-registration-closed")).toBe(1);
  }, 600_000);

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
