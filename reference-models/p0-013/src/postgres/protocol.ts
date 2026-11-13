// The concurrency protocol of section 12.9 as executable code against PostgreSQL 16, in its reference
// form and with each naive choice that a review finding names available as an option. Every test
// runs both, so a test shows the failure under the naive choice and its absence under the reference.

import type pg from "pg";

export interface ProtocolOptions {
  name: string;
  /** F-09: the isolation level of the transaction. */
  isolation: "read committed" | "repeatable read";
  /** F-08: the standing conditions are read before the opportunity is locked. */
  checkBeforeLock: boolean;
  /** F-09, L6: the check is folded into the locking statement. */
  foldedCheck: boolean;
  /** M11: the canonical opportunity is worked out again after the lock, through chains of merges. */
  followCanonical: boolean;
  /** H2, F-11: shared locks on every referenced source and agent, and on the category chain. */
  sharedLocks: boolean;
  /** M6, F-09: a blocking act updates the row it locks. */
  bumpVersion: boolean;
  /** F-10: the decision time. */
  time: "now" | "clock";
  /** F-12, L7: how a refusal leaves the protocol. */
  refusal: "raise" | "value";
  /** The reservation: under the pool row's lock, or from a value read before. */
  poolLock: boolean;
  /** F-17, L2: the order in which several opportunities are locked. */
  lockOrder: "sorted" | "as-named";
  /** L1: where an agent is locked. */
  agentLock: "agent-controls" | "agents-row";
  /**
   * F-04, F-17: the mode of the lock on the opportunity row. FOR UPDATE also makes every insert whose
   * foreign key references the opportunity wait; FOR NO KEY UPDATE does not, so then only writers that
   * lock the opportunity themselves are ordered.
   */
  opportunityLock: "for update" | "for no key update";
}

export const REFERENCE_PROTOCOL: ProtocolOptions = {
  name: "reference",
  isolation: "read committed",
  checkBeforeLock: false,
  foldedCheck: false,
  followCanonical: true,
  sharedLocks: true,
  bumpVersion: true,
  time: "clock",
  refusal: "raise",
  poolLock: true,
  lockOrder: "sorted",
  agentLock: "agent-controls",
  opportunityLock: "for update",
};

export const naive = (change: Partial<ProtocolOptions>): ProtocolOptions => ({
  ...REFERENCE_PROTOCOL,
  name: `naive:${Object.keys(change).join(",")}`,
  ...change,
});

export class Refusal extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`refused: ${reason}`);
    this.reason = reason;
  }
}

export type Point =
  "afterBegin" | "afterFirstRead" | "afterCheck" | "afterLock" | "beforeReserve" | "beforeCommit";
export type Hooks = Partial<Record<Point, () => Promise<void>>>;

const at = async (hooks: Hooks | undefined, p: Point): Promise<void> => {
  const h = hooks?.[p];
  if (h !== undefined) await h();
};

export type Outcome =
  | { kind: "committed" }
  | { kind: "refused"; reason: string }
  | { kind: "rolled-back"; code: string };

/** The members of a canonical opportunity: itself and everything merged into it, through chains. */
async function members(c: pg.Client, canonical: string): Promise<string[]> {
  const { rows } = await c.query<{ id: string }>(
    `with recursive m(id) as (select $1::text union select o.id from opportunities o join m on o.merged_into = m.id) select id from m order by id`,
    [canonical],
  );
  return rows.map((r) => r.id);
}

async function canonicalOf(c: pg.Client, named: string): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `with recursive ch(id, next, depth) as (
       select id, merged_into, 0 from opportunities where id = $1
       union all select o.id, o.merged_into, ch.depth + 1 from opportunities o join ch on o.id = ch.next where ch.depth < 50)
     select id from ch where next is null`,
    [named],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Refusal("not-found");
  return id;
}

/** Locks the canonical opportunity of a named one, and works it out again after the lock (M11). */
export async function lockOpportunity(
  c: pg.Client,
  o: ProtocolOptions,
  named: string,
): Promise<string> {
  if (!o.followCanonical) {
    await c.query(`select id from opportunities where id = $1 ${o.opportunityLock}`, [named]);
    return named;
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const target = await canonicalOf(c, named);
    await c.query(`select id from opportunities where id = $1 ${o.opportunityLock}`, [target]);
    if ((await canonicalOf(c, named)) === target) return target;
  }
  throw new Refusal("canonical-unstable");
}

/** Locks several opportunities' canonical rows (cross-record operations, DB2). */
export async function lockOpportunities(
  c: pg.Client,
  o: ProtocolOptions,
  named: string[],
): Promise<string[]> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const targets = o.followCanonical
      ? await Promise.all(named.map((n) => canonicalOf(c, n)))
      : named;
    const order = o.lockOrder === "sorted" ? [...new Set(targets)].sort() : [...new Set(targets)];
    for (const t of order)
      await c.query(`select id from opportunities where id = $1 ${o.opportunityLock}`, [t]);
    const again = o.followCanonical
      ? await Promise.all(named.map((n) => canonicalOf(c, n)))
      : named;
    if (again.every((x, i) => x === targets[i])) return targets;
  }
  throw new Refusal("canonical-unstable");
}

/** H2, F-11: share-locks what the standing conditions read, other than the opportunity itself. */
async function shareLockReferences(c: pg.Client, o: ProtocolOptions, ids: string[]): Promise<void> {
  if (!o.sharedLocks) return;
  await c.query(
    "select id from sources where id in (select source from evidence where opportunity = any($1)) order by id for share",
    [ids],
  );
  if (o.agentLock === "agent-controls") {
    await c.query(
      "select agent from agent_controls where agent in (select submitter from submissions where opportunity = any($1)) order by agent for share",
      [ids],
    );
  } else {
    await c.query(
      "select id from agents where id in (select submitter from submissions where opportunity = any($1)) order by id for share",
      [ids],
    );
  }
  await c.query(
    `with recursive chain(id) as (select category from opportunities where id = any($1) union select c.parent from categories c join chain on c.id = chain.id where c.parent is not null)
     select id from categories where id in (select id from chain) order by id for share`,
    [ids],
  );
}

/** The standing conditions of a gate transition, evaluated in separate statements on what is committed now. */
async function blocks(c: pg.Client, ids: string[], from: string): Promise<string[]> {
  const { rows } = await c.query<{ reason: string }>(
    `select 'status' as reason where exists (select 1 from opportunities where id = $2 and status <> $3)
     union all select 'objection:' || kind from objections b where opportunity = any($1) and not exists (select 1 from objection_resolutions r where r.objection = b.id)
     union all select 'hold:source' from holds h where not exists (select 1 from hold_releases x where x.hold = h.id) and h.subject_kind = 'source' and h.subject_id in (select source from evidence where opportunity = any($1))
     union all select 'hold:agent' from holds h where not exists (select 1 from hold_releases x where x.hold = h.id) and h.subject_kind = 'agent' and h.subject_id in (select submitter from submissions where opportunity = any($1))
     union all select 'category' where exists (
       with recursive chain(id) as (select category from opportunities where id = any($1) union select c.parent from categories c join chain on c.id = chain.id where c.parent is not null)
       select 1 from categories where id in (select id from chain) and (prohibited or restricted))`,
    [ids, ids[0], from],
  );
  return rows.map((r) => r.reason);
}

function decisionTime(o: ProtocolOptions): string {
  return o.time === "clock" ? "clock_timestamp()" : "now()";
}

/** The gate transitions of section 12.9 that check standing conditions, and which of them reserve funds. */
export const GATES = {
  T6: { from: "under-review", to: "qualified", reserves: false },
  T8: { from: "qualified", to: "approved-for-investigation", reserves: true },
  T10: { from: "qualified", to: "approved-for-execution", reserves: false },
  T11: { from: "approved-for-execution", to: "active-venture", reserves: true },
} as const;
export type Gate = keyof typeof GATES;

export interface StartRequest {
  /** The gate transition; T11 unless said otherwise. Every gate follows the same protocol (D10). */
  gate?: Gate;
  opportunity: string;
  pool: string;
  amount: number;
  caller: string;
  key: string;
}

/**
 * A gate transition (T11 by default) with its reservation where the gate reserves, in a transaction that the service owns: lock, then work the canonical
 * opportunity out again, then share-lock the references, then check, then check the time, then
 * reserve under the pool's lock, then record. Any refusal is raised and rolls everything back; the
 * receipt of a refusal is written afterwards, in its own transaction, and does not bind the key.
 */
export async function startVenture(
  c: pg.Client,
  o: ProtocolOptions,
  r: StartRequest,
  hooks?: Hooks,
): Promise<Outcome> {
  await c.query(`begin isolation level ${o.isolation}`);
  try {
    await at(hooks, "afterBegin");
    await c.query("select 1 from opportunities where id = $1", [r.opportunity]);
    await at(hooks, "afterFirstRead");
    const outcome = await startSteps(c, o, r, hooks);
    if (outcome !== null) {
      // A refusal returned as a value: the service owns the transaction and rolls it back here.
      await c.query("rollback");
      await recordReceipt(c, r, `refused:${outcome}`, false);
      return { kind: "refused", reason: outcome };
    }
    await at(hooks, "beforeCommit");
    const done = await c.query("commit");
    if (done.command !== "COMMIT") return { kind: "rolled-back", code: done.command ?? "?" };
    return { kind: "committed" };
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    if (e instanceof Refusal) {
      await recordReceipt(c, r, `refused:${e.reason}`, false);
      return { kind: "refused", reason: e.reason };
    }
    const code = (e as { code?: string }).code ?? "unknown";
    await recordReceipt(c, r, `rolled-back:${code}`, false).catch(() => undefined);
    return { kind: "rolled-back", code };
  }
}

/**
 * The steps of T11 without the transaction's begin and end, for a transaction that the service
 * does not own (L7, F-12). Returns null when accepted, or a refusal as a value when the protocol says
 * so; under the reference it raises instead.
 */
export async function startSteps(
  c: pg.Client,
  o: ProtocolOptions,
  r: StartRequest,
  hooks?: Hooks,
): Promise<string | null> {
  const gate = r.gate ?? "T11";
  const { from, to, reserves } = GATES[gate];
  // Under the reference a refusal is raised in the database, which aborts the transaction, so that a
  // caller that commits anyway is answered ROLLBACK; then it is thrown to the caller.
  const refuse = async (reason: string): Promise<string> => {
    if (o.refusal === "value") return reason;
    await c.query("select model_refuse($1)", [reason]).catch(() => undefined);
    throw new Refusal(reason);
  };
  if (o.checkBeforeLock) {
    const early = await blocks(
      c,
      o.followCanonical ? await members(c, await canonicalOf(c, r.opportunity)) : [r.opportunity],
      from,
    );
    await at(hooks, "afterCheck");
    if (early.length > 0) return await refuse(early.join("+"));
  }
  let canonical: string;
  if (o.foldedCheck) {
    // One statement locks and checks. Under READ COMMITTED a blocked UPDATE re-reads the row it
    // locked, but its subqueries keep the statement's old snapshot (L6).
    const { rowCount } = await c.query(
      `update opportunities set lock_version = lock_version + 1 where id = $1 and status = $2
         and not exists (select 1 from objections b where b.opportunity = $1 and not exists (select 1 from objection_resolutions r where r.objection = b.id))`,
      [r.opportunity, from],
    );
    canonical = r.opportunity;
    await at(hooks, "afterLock");
    if (rowCount === 0) return await refuse("folded-check");
  } else {
    canonical = await lockOpportunity(c, o, r.opportunity);
    await at(hooks, "afterLock");
  }
  const ids = o.followCanonical ? await members(c, canonical) : [canonical];
  await shareLockReferences(c, o, ids);
  if (!o.checkBeforeLock && !o.foldedCheck) {
    const late = await blocks(c, ids, from);
    await at(hooks, "afterCheck");
    if (late.length > 0) return await refuse(late.join("+"));
  }
  const { rows: t } = await c.query<{ ok: boolean }>(
    `select coalesce(${decisionTime(o)} + interval '200 milliseconds' < approval_deadline, true) as ok from opportunities where id = $1`,
    [canonical],
  );
  if (t[0]?.ok !== true) return await refuse("deadline");
  if (!reserves) {
    // no reservation at this gate
  } else if (o.poolLock) {
    const { rowCount } = await c.query(
      "update pools set available = available - $2 where id = $1 and available >= $2",
      [r.pool, r.amount],
    );
    await at(hooks, "beforeReserve");
    if (rowCount === 0) return await refuse("insufficient-funds");
  } else {
    const { rows } = await c.query<{ available: string }>(
      "select available from pools where id = $1",
      [r.pool],
    );
    const available = Number(rows[0]?.available ?? 0);
    await at(hooks, "beforeReserve");
    if (available < r.amount) return await refuse("insufficient-funds");
    await c.query("update pools set available = $2 where id = $1", [r.pool, available - r.amount]);
  }
  if (reserves)
    await c.query("insert into reservations (pool, opportunity, amount) values ($1, $2, $3)", [
      r.pool,
      canonical,
      r.amount,
    ]);
  await c.query(
    `insert into transitions (opportunity, kind, from_status, to_status, decided_at) values ($1, $2, $3, $4, ${decisionTime(o)})`,
    [canonical, gate, from, to],
  );
  await c.query(
    "update opportunities set status = $2, lock_version = lock_version + 1 where id = $1",
    [canonical, to],
  );
  await c.query(
    "insert into receipts (caller, idempotency_key, outcome, binds) values ($1, $2, 'accepted', true)",
    [r.caller, r.key],
  );
  return null;
}

/** A refusal's receipt, after the rollback, in its own transaction (L3). It does not bind the key. */
export async function recordReceipt(
  c: pg.Client,
  r: { caller: string; key: string },
  outcome: string,
  binds: boolean,
): Promise<void> {
  await c.query(
    "insert into receipts (caller, idempotency_key, outcome, binds) values ($1, $2, $3, $4)",
    [r.caller, r.key, outcome, binds],
  );
}

async function inTransaction(
  c: pg.Client,
  o: ProtocolOptions,
  body: () => Promise<void>,
  hooks?: Hooks,
): Promise<Outcome> {
  await c.query(`begin isolation level ${o.isolation}`);
  try {
    await at(hooks, "afterBegin");
    await body();
    await at(hooks, "beforeCommit");
    const done = await c.query("commit");
    return done.command === "COMMIT"
      ? { kind: "committed" }
      : { kind: "rolled-back", code: done.command ?? "?" };
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    if (e instanceof Refusal) return { kind: "refused", reason: e.reason };
    return { kind: "rolled-back", code: (e as { code?: string }).code ?? "unknown" };
  }
}

/** An objection on an opportunity (a challenge that blocks, a request, a dissent, a hold on it). */
export function raiseObjection(
  c: pg.Client,
  o: ProtocolOptions,
  named: string,
  kind: string,
  by: string,
  hooks?: Hooks,
): Promise<Outcome> {
  return inTransaction(
    c,
    o,
    async () => {
      const canonical = await lockOpportunity(c, o, named);
      await at(hooks, "afterLock");
      if (o.bumpVersion)
        await c.query("update opportunities set lock_version = lock_version + 1 where id = $1", [
          canonical,
        ]);
      await c.query("insert into objections (opportunity, kind, raised_by) values ($1, $2, $3)", [
        o.followCanonical ? canonical : named,
        kind,
        by,
      ]);
    },
    hooks,
  );
}

/** A hold on a source or an agent: locks the subject's row and, under the reference, updates it (M6). */
export function placeHold(
  c: pg.Client,
  o: ProtocolOptions,
  kind: "source" | "agent",
  id: string,
  hooks?: Hooks,
): Promise<Outcome> {
  return inTransaction(
    c,
    o,
    async () => {
      if (kind === "source") await c.query("select id from sources where id = $1 for update", [id]);
      else if (o.agentLock === "agent-controls")
        await c.query("select agent from agent_controls where agent = $1 for update", [id]);
      else await c.query("select id from agents where id = $1 for update", [id]);
      await at(hooks, "afterLock");
      if (o.bumpVersion) {
        if (kind === "source")
          await c.query("update sources set lock_version = lock_version + 1 where id = $1", [id]);
        else
          await c.query(
            "update agent_controls set lock_version = lock_version + 1 where agent = $1",
            [id],
          );
      }
      await c.query("insert into holds (subject_kind, subject_id) values ($1, $2)", [kind, id]);
    },
    hooks,
  );
}

/** Prohibits or restricts a category: locks its row (F-11), and closes nothing else. */
export function setCategory(
  c: pg.Client,
  o: ProtocolOptions,
  id: string,
  change: { prohibited?: boolean; restricted?: boolean },
  hooks?: Hooks,
): Promise<Outcome> {
  return inTransaction(
    c,
    o,
    async () => {
      await c.query("select id from categories where id = $1 for update", [id]);
      await at(hooks, "afterLock");
      await c.query(
        `update categories set prohibited = coalesce($2, prohibited), restricted = coalesce($3, restricted), lock_version = lock_version + ${o.bumpVersion ? 1 : 0} where id = $1`,
        [id, change.prohibited ?? null, change.restricted ?? null],
      );
      await c.query(
        "insert into category_events (category, prohibited, restricted) select id, prohibited, restricted from categories where id = $1",
        [id],
      );
    },
    hooks,
  );
}

/** Merges b into a: locks both canonical rows, in the protocol's order. */
export function merge(
  c: pg.Client,
  o: ProtocolOptions,
  a: string,
  b: string,
  hooks?: Hooks,
): Promise<Outcome> {
  return inTransaction(
    c,
    o,
    async () => {
      const [ca, cb] = (await lockOpportunities(
        c,
        o,
        o.lockOrder === "sorted" ? [a, b] : [a, b],
      )) as [string, string];
      await at(hooks, "afterLock");
      if (ca === cb) throw new Refusal("same-opportunity");
      const { rows } = await c.query<{ id: string; status: string }>(
        "select id, status from opportunities where id = any($1)",
        [[ca, cb]],
      );
      if (rows.some((r) => !["under-review", "qualified", "submitted"].includes(r.status)))
        throw new Refusal("status");
      await c.query(
        "update opportunities set merged_into = $1, status = 'merged', lock_version = lock_version + 1 where id = $2",
        [ca, cb],
      );
      await c.query("update opportunities set lock_version = lock_version + 1 where id = $1", [ca]);
    },
    hooks,
  );
}

/** Takes the locks of a merge in the order given, without the reference's sorting (F-17 test). */
export function lockInOrder(
  c: pg.Client,
  o: ProtocolOptions,
  ids: string[],
  hooks?: Hooks,
): Promise<Outcome> {
  return inTransaction(
    c,
    o,
    async () => {
      const order = o.lockOrder === "sorted" ? [...ids].sort() : ids;
      for (const [i, id] of order.entries()) {
        await c.query(`select id from opportunities where id = $1 ${o.opportunityLock}`, [id]);
        if (i === 0) await at(hooks, "afterLock");
      }
      await c.query("update opportunities set lock_version = lock_version + 1 where id = any($1)", [
        ids,
      ]);
    },
    hooks,
  );
}

/**
 * Evidence attached to an opportunity (F-04): under the reference it locks the canonical opportunity
 * first, so that a dependency added while a transition is in progress waits for it.
 */
export function attachEvidence(
  c: pg.Client,
  o: ProtocolOptions,
  named: string,
  id: string,
  source: string,
  hooks?: Hooks,
): Promise<Outcome> {
  return inTransaction(
    c,
    o,
    async () => {
      const canonical = o.followCanonical ? await lockOpportunity(c, o, named) : named;
      await at(hooks, "afterLock");
      await c.query("insert into evidence (id, opportunity, source) values ($1, $2, $3)", [
        id,
        canonical,
        source,
      ]);
    },
    hooks,
  );
}
