import type { TestStage } from "@ecosystem/contracts";
import type { Database, DatabaseTransaction } from "@ecosystem/database";
import { sql } from "drizzle-orm";

// Reading held results (migration 0019's held_result): a unit's counted
// result, matched by another login's verification and contradicted by none.
// Decisions rest on nothing else.

type Executor = Database | DatabaseTransaction;

/** One claim's unit in one of a mandate's test experiments, with its held result (or null). */
export interface StageUnit {
  readonly hypothesisId: string;
  readonly experimentId: string;
  readonly unit: number;
  /** The challenge kind of a challenger's experiment, or null. */
  readonly challenge: string | null;
  readonly content: unknown;
}

/** Every unit of a mandate's test experiments of the given stages, with its held result. */
export async function stageUnits(
  database: Executor,
  mandateId: string,
  stages: readonly (TestStage | "placebo")[],
): Promise<StageUnit[]> {
  const result = await database.execute<{
    hypothesis_id: string;
    experiment_id: string;
    unit: number;
    challenge: string | null;
    content: unknown;
  }>(sql`select s.hypothesis_id, s.experiment_id, s.unit, s.challenge,
                public.held_result(s.experiment_id, s.unit) as content
           from public.stage_units(${mandateId}::uuid, ${`{${stages.join(",")}}`}::text[]) s
          order by s.experiment_id, s.unit`);
  return result.rows.map((row) => ({
    hypothesisId: row.hypothesis_id,
    experimentId: row.experiment_id,
    unit: row.unit,
    challenge: row.challenge,
    content: row.content,
  }));
}

/** A mandate's test experiments of a stage: id, specification hash, and whether every unit holds. */
export async function stageExperiments(
  database: Executor,
  mandateId: string,
  stage: TestStage | "placebo",
): Promise<{ id: string; specificationHash: string; units: number; held: boolean }[]> {
  const result = await database.execute<{
    id: string;
    specification_hash: string;
    unit_count: number;
    held: boolean;
  }>(sql`select e.id, e.specification_hash, e.unit_count, public.experiment_held(e.id) as held
           from public.experiments e
          where e.methodology = 'hypothesis-test-v1' and e.origin = 'platform'
            and (e.specification::jsonb) #>> '{mandate,id}' = ${mandateId}
            and (e.specification::jsonb) ->> 'stage' = ${stage}
          order by e.created_at, e.id`);
  return result.rows.map((row) => ({
    id: row.id,
    specificationHash: row.specification_hash,
    units: row.unit_count,
    held: row.held,
  }));
}

/** Every unit's held result of one experiment, in unit order (null where a unit does not hold). */
export async function heldResults(
  database: Executor,
  experimentId: string,
  units: number,
): Promise<unknown[]> {
  if (units === 0) {
    return [];
  }
  const result = await database.execute<{ content: unknown }>(
    sql`select public.held_result(${experimentId}::uuid, u) as content
          from generate_series(0, ${units - 1}) as u order by u`,
  );
  return result.rows.map((row) => row.content);
}

/** The database's day (UTC): forward windows are calendar days of publication. */
export async function databaseToday(database: Executor): Promise<string> {
  const result = await database.execute<{ today: string }>(
    sql`select public.utc_today()::text as today`,
  );
  const today = result.rows[0]?.today;
  if (today === undefined) {
    throw new Error("The database gave no date.");
  }
  return today;
}
