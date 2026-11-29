import {
  COST_ACTIVITIES,
  COST_ACTIVITY_STAGES,
  COST_STAGES,
  HYPOTHESIS_METHODOLOGIES,
  type CostActivity,
  type CostStage,
  type HypothesisCosts,
  type HypothesisCounters,
  type Resources,
} from "@ecosystem/contracts";
import type { Database } from "@ecosystem/database";
import { sql } from "drizzle-orm";

import { stageUnits } from "./held.js";

// Criterion 12 (V17): what a hypothesis mandate's research has consumed, by
// activity, and per hypothesis reaching each stage. Money is the dollars
// reserved against the budget for its provider calls (as the mandate's
// budget counts them); the operational measures are what the ledger records
// of the work: provider calls and their failures, the bytes they returned
// and the providers' time, the experiments, the workers' attempts (counted
// and verifying) and the workers' time on them. $0 means that no priced
// provider was called, never that the research cost nothing.

export const NO_RESOURCES: Resources = {
  usd: 0,
  calls: 0,
  failedCalls: 0,
  pricedCalls: 0,
  bytes: 0,
  sourceMilliseconds: 0,
  experiments: 0,
  attempts: 0,
  workerMilliseconds: 0,
};

const KEYS = Object.keys(NO_RESOURCES) as (keyof Resources)[];

const add = (a: Resources, b: Resources): Resources =>
  Object.fromEntries(KEYS.map((key) => [key, a[key] + b[key]])) as unknown as Resources;

const divide = (a: Resources, by: number): Resources =>
  Object.fromEntries(KEYS.map((key) => [key, a[key] / by])) as unknown as Resources;

/**
 * The activity an experiment of a hypothesis mandate serves: a window's data
 * (its search days, or its daily packages for the XML re-derivation), a
 * generator's run, or a test stage. Anything else is "other".
 */
export function costActivity(
  methodology: string,
  specification: { window?: unknown; source?: unknown; stage?: unknown },
): CostActivity {
  const name =
    methodology === "procurement-data-v1"
      ? `${specification.source === "packages" ? "packages" : "data"}-${String(specification.window)}`
      : methodology === "hypothesis-generate-v1"
        ? "generation"
        : methodology === "hypothesis-test-v1"
          ? String(specification.stage)
          : "other";
  return (COST_ACTIVITIES as readonly string[]).includes(name) ? (name as CostActivity) : "other";
}

/** The costs of a mandate's research so far, given its counters. */
export async function hypothesisCosts(
  database: Database,
  mandateId: string,
  counters: HypothesisCounters,
): Promise<HypothesisCosts> {
  const experiments = await database.execute<{
    id: string;
    methodology: string;
    window: string | null;
    source: string | null;
    stage: string | null;
  }>(sql`select e.id, e.methodology,
                (e.specification::jsonb) ->> 'window' as window,
                (e.specification::jsonb) ->> 'source' as source,
                (e.specification::jsonb) ->> 'stage' as stage
           from public.experiments e
          where e.methodology = any (${`{${HYPOTHESIS_METHODOLOGIES.join(",")}}`}::text[])
            and (e.specification::jsonb) #>> '{mandate,id}' = ${mandateId}`);
  const calls = await database.execute<{
    experiment_id: string;
    calls: number;
    failed: number;
    priced: number;
    usd: number;
    bytes: number;
    milliseconds: number;
  }>(sql`select c.experiment_id, count(*)::int as calls,
                count(*) filter (where c.status = 'failed')::int as failed,
                count(*) filter (where c.cost_usd > 0)::int as priced,
                coalesce(sum(c.cost_usd), 0)::float8 as usd,
                coalesce(sum(c.bytes), 0)::float8 as bytes,
                coalesce(sum(c.duration_ms), 0)::float8 as milliseconds
           from public.provider_calls c
          where c.mandate_id = ${mandateId}
          group by c.experiment_id`);
  const ids = experiments.rows.map((row) => row.id);
  const attempts =
    ids.length === 0
      ? { rows: [] }
      : await database.execute<{ experiment_id: string; attempts: number; milliseconds: number }>(
          sql`select a.experiment_id, count(*)::int as attempts,
                     coalesce(sum(extract(epoch from (a.ended_at - a.started_at)) * 1000)
                       filter (where a.ended_at is not null), 0)::float8 as milliseconds
                from public.execution_attempts a
               where a.experiment_id = any (${`{${ids.join(",")}}`}::uuid[])
               group by a.experiment_id`,
        );
  const byExperiment = new Map<string, Resources>();
  const activityOf = new Map<string, CostActivity>();
  for (const row of experiments.rows) {
    activityOf.set(row.id, costActivity(row.methodology, row));
    byExperiment.set(row.id, { ...NO_RESOURCES, experiments: 1 });
  }
  for (const row of calls.rows) {
    const current = byExperiment.get(row.experiment_id) ?? NO_RESOURCES;
    byExperiment.set(
      row.experiment_id,
      add(current, {
        ...NO_RESOURCES,
        usd: row.usd,
        calls: row.calls,
        failedCalls: row.failed,
        pricedCalls: row.priced,
        bytes: row.bytes,
        sourceMilliseconds: row.milliseconds,
      }),
    );
  }
  for (const row of attempts.rows) {
    const current = byExperiment.get(row.experiment_id) ?? NO_RESOURCES;
    byExperiment.set(
      row.experiment_id,
      add(current, {
        ...NO_RESOURCES,
        attempts: row.attempts,
        workerMilliseconds: Math.round(row.milliseconds),
      }),
    );
  }
  const activities = new Map<CostActivity, Resources>();
  let total = NO_RESOURCES;
  for (const [experimentId, resources] of byExperiment) {
    // A call whose experiment is not one of the mandate's own is still the mandate's spend.
    const activity = activityOf.get(experimentId) ?? "other";
    activities.set(activity, add(activities.get(activity) ?? NO_RESOURCES, resources));
    total = add(total, resources);
  }
  const challenged = new Set(
    (await stageUnits(database, mandateId, ["challenge-confirmation"]))
      .filter((unit) => unit.content !== null)
      .map((unit) => unit.hypothesisId),
  ).size;
  const reached: Record<CostStage, number> = {
    registered: counters.registered,
    nominated: counters.nominated,
    confirmed: counters.confirmed,
    challenged,
    "forward-registered": counters.forwardRegistered,
    "forward-validated": counters.forwardValidated,
  };
  let through = NO_RESOURCES;
  return {
    total,
    activities: COST_ACTIVITIES.filter((activity) => activities.has(activity)).map((activity) => ({
      activity,
      stage: COST_ACTIVITY_STAGES[activity],
      resources: activities.get(activity) ?? NO_RESOURCES,
    })),
    stages: COST_STAGES.map((stage) => {
      for (const activity of COST_ACTIVITIES) {
        if (COST_ACTIVITY_STAGES[activity] === stage) {
          through = add(through, activities.get(activity) ?? NO_RESOURCES);
        }
      }
      const hypotheses = reached[stage];
      return {
        stage,
        hypotheses,
        through,
        perHypothesis: hypotheses === 0 ? null : divide(through, hypotheses),
      };
    }),
  };
}
