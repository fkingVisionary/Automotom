// One reproduction per finding of the reviews, run under the documented mechanism (the design as
// committed in 471f0b3) and under the reference mechanism, with the policies that matter.
// Every trial records its actions, their outcomes and the resulting facts, so that the evidence
// can be read without running anything.

import {
  actorKey,
  approvalActionable,
  evaluateGate,
  itemLevel,
  objections,
  perform,
  SERVICE,
  suspended,
} from "./model.ts";
import type { Config, Id, State } from "./model.ts";
import { DOCUMENTED } from "./policy.ts";
import type { Policy } from "./policy.ts";
import { A, documented, HUMAN, reference, Run } from "./world.ts";

export interface Trial {
  mechanism: "documented" | "reference";
  policy: Partial<Policy>;
  /** Whether the failure that the finding describes happened in this trial. */
  failed: boolean;
  facts: string[];
  trace: string[];
}

export interface Scenario {
  id: string;
  title: string;
  /** The invariant that the failure breaks. */
  invariant: string;
  trials: () => Trial[];
}

function trace(run: Run): string[] {
  return run.outcomes.map(({ act, outcome }) => {
    const extra =
      outcome.kind === "refused"
        ? ` (${outcome.reason})`
        : outcome.kind === "proposed"
          ? ` removes [${outcome.removes.join(" ")}]`
          : outcome.removed.length > 0
            ? ` removed [${outcome.removed.join(" ")}]`
            : "";
    return `${act.type} by ${actorKey(act.actor)} -> ${outcome.kind}${extra}`;
  });
}

const stands = (state: State, cfg: Config, key: string): boolean =>
  objections(state, cfg).some((o) => o.key === key);
const blocksOn = (state: State, cfg: Config, opp: Id, prefix: string): boolean =>
  evaluateGate(state, cfg, opp, "qualification").blocks.some((b) => b.startsWith(prefix));

function trial(cfg: Config, run: Run, failed: boolean, facts: string[]): Trial {
  return { mechanism: cfg.mechanism.name, policy: cfg.policy, failed, facts, trace: trace(run) };
}

/** Opportunity X in CAT, triaged, with passing values on the dimensions asked for; the corroborated item `good` supports them. */
function base(
  cfg: Config,
  dims: ("revenue" | "risk" | "profit" | "demand")[] = ["risk", "profit", "demand"],
): { run: Run; x: Id; good: Id; corr: Id } {
  const run = new Run(cfg);
  run.do({ type: "submit", actor: A("K1"), strongId: "bounty-1", category: "CAT", kind: "full" });
  const x = run.last("O");
  run.do({ type: "triage", actor: HUMAN, opportunity: x });
  run.do({
    type: "attachEvidence",
    actor: A("K2"),
    opportunity: x,
    source: "S1",
    capturedBy: "platform",
  });
  const good = run.last("E");
  run.do({
    type: "attachEvidence",
    actor: A("K3"),
    opportunity: x,
    source: "S2",
    capturedBy: "platform",
  });
  const corr = run.last("E");
  run.do({
    type: "verify",
    actor: A("V2"),
    item: good,
    result: "confirmed",
    check: "independent-source",
    corroborating: corr,
  });
  const values = [];
  if (dims.includes("revenue"))
    values.push({
      dimension: "revenue",
      basis: "measured" as const,
      amount: 120,
      cites: [{ item: good, stance: "supports" as const }],
    });
  if (dims.includes("risk"))
    values.push({ dimension: "risk", basis: "estimated" as const, amount: 2 });
  if (dims.includes("profit"))
    values.push({
      dimension: "profit",
      basis: "measured" as const,
      amount: 40,
      cites: [{ item: good, stance: "supports" as const }],
    });
  if (dims.includes("demand"))
    values.push({
      dimension: "demand",
      basis: "measured" as const,
      amount: 80,
      cites: [{ item: good, stance: "supports" as const }],
    });
  run.do({ type: "assess", actor: A("K2"), opportunity: x, blind: true, values });
  return { run, x, good, corr };
}

function approved(cfg: Config): { run: Run; x: Id; good: Id; corr: Id } {
  const b = base(cfg, ["revenue", "risk", "profit", "demand"]);
  b.run.do({ type: "qualify", actor: SERVICE, opportunity: b.x });
  b.run.do({ type: "approveExecution", actor: HUMAN, opportunity: b.x });
  return b;
}

/** A measured revenue dissent by K3 citing a platform capture from S3. */
function measuredDissent(run: Run, x: Id, amount = 80): { item: Id; value: Id } {
  run.do({
    type: "attachEvidence",
    actor: A("K3"),
    opportunity: x,
    source: "S3",
    capturedBy: "platform",
  });
  const item = run.last("E");
  run.do({
    type: "assess",
    actor: A("K3"),
    opportunity: x,
    blind: true,
    values: [
      { dimension: "revenue", basis: "measured", amount, cites: [{ item, stance: "supports" }] },
    ],
  });
  return { item, value: run.last("V") };
}

const both = (f: (cfg: Config) => Trial, policies: Partial<Policy>[] = [{}]): Trial[] =>
  policies.flatMap((p) => [f(documented(p)), f(reference(p))]);

export const SCENARIOS: Scenario[] = [
  {
    id: "C1",
    title: "A later confirmation after a held refutation ends a measured dissent",
    invariant:
      "O1, O3: corroboration or confirmation cannot remove an objection; a verifier cannot end one outside rule 4",
    trials: () =>
      both((cfg) => {
        const { run, x } = approved(cfg);
        const d = measuredDissent(run, x);
        run.do({
          type: "verify",
          actor: A("V1"),
          item: d.item,
          result: "refuted",
          check: "examination",
        });
        const afterRefute = stands(run.state, cfg, `value:${d.value}`);
        run.do({
          type: "verify",
          actor: A("V3"),
          item: d.item,
          result: "confirmed",
          check: "examination",
        });
        const afterConfirm = stands(run.state, cfg, `value:${d.value}`);
        return trial(cfg, run, afterRefute && !afterConfirm, [
          `dissent stands after the refutation: ${afterRefute}`,
          `dissent stands after the confirmation: ${afterConfirm}`,
          `item level: ${itemLevel(run.state, cfg, d.item)}`,
        ]);
      }),
  },
  {
    id: "C2",
    title:
      "Values within the tolerance displace a dissent without a conflict (a: by corroboration; b: a fact against an estimate)",
    invariant:
      "O2: a higher level or another value cannot displace a standing dissent without a resolution",
    trials: () => [
      ...both((cfg) => {
        const { run, x, corr } = base(cfg);
        const d = measuredDissent(run, x, 104);
        run.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: x,
          source: "S1",
          capturedBy: "contributor",
        });
        const claimed = run.last("E");
        run.do({
          type: "assess",
          actor: A("K2"),
          opportunity: x,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 106,
              cites: [{ item: claimed, stance: "supports" }],
            },
          ],
        });
        run.do({
          type: "verify",
          actor: A("V1"),
          item: claimed,
          result: "confirmed",
          check: "independent-source",
          corroborating: corr,
        });
        const st = stands(run.state, cfg, `value:${d.value}`);
        const blocked =
          blocksOn(run.state, cfg, x, "dissent:revenue") ||
          blocksOn(run.state, cfg, x, "threshold:revenue");
        return trial(cfg, run, st && !blocked, [
          `(a) dissent stands: ${st}`,
          `(a) revenue blocked: ${blocked}`,
          `gate: ${evaluateGate(run.state, cfg, x, "qualification").blocks.join(" ") || "passes"}`,
        ]);
      }),
      ...both(
        (cfg) => {
          const { run, x } = base(cfg);
          run.do({
            type: "assess",
            actor: A("K3"),
            opportunity: x,
            blind: true,
            values: [{ dimension: "revenue", basis: "estimated", amount: 104 }],
          });
          const de = run.last("V");
          run.do({
            type: "attachEvidence",
            actor: A("P1"),
            opportunity: x,
            source: "S2",
            capturedBy: "platform",
          });
          const m = run.last("E");
          run.do({
            type: "assess",
            actor: A("P1"),
            opportunity: x,
            blind: true,
            values: [
              {
                dimension: "revenue",
                basis: "measured",
                amount: 106,
                cites: [{ item: m, stance: "supports" }],
              },
            ],
          });
          const st = stands(run.state, cfg, `value:${de}`);
          const blocked =
            blocksOn(run.state, cfg, x, "estimated-dissent:revenue") ||
            blocksOn(run.state, cfg, x, "threshold:revenue") ||
            blocksOn(run.state, cfg, x, "dissent:revenue");
          return trial(cfg, run, st && !blocked, [
            `(b) estimated dissent stands: ${st}`,
            `(b) revenue blocked: ${blocked}`,
          ]);
        },
        [
          { factDoesNotDisplaceEstimatedDissent: true },
          { factDoesNotDisplaceEstimatedDissent: false },
        ],
      ),
    ],
  },
  {
    id: "C3",
    title: "One verifier ends a conflict that the service raised, by upholding it",
    invariant: "O4: a conflict cannot be removed merely by upholding one side",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        run.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: x,
          source: "S1",
          capturedBy: "platform",
        });
        const ea = run.last("E");
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S2",
          capturedBy: "platform",
        });
        const eb = run.last("E");
        run.do({
          type: "assess",
          actor: A("K2"),
          opportunity: x,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 300,
              cites: [{ item: ea, stance: "supports" }],
            },
          ],
        });
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 150,
              cites: [{ item: eb, stance: "supports" }],
            },
          ],
        });
        const conflict = Object.values(run.state.challenges).find(
          (c) => c.objection === "conflict",
        );
        if (conflict === undefined) return trial(cfg, run, false, ["no conflict was raised"]);
        const o = run.do({
          type: "resolveChallenge",
          actor: A("V1"),
          challenge: conflict.id,
          resolution: "upheld",
          refutedItem: eb,
        });
        const st = stands(run.state, cfg, `challenge:${conflict.id}`);
        return trial(cfg, run, o.kind === "applied" && !st, [
          `uphold: ${o.kind}`,
          `conflict stands afterwards: ${st}`,
        ]);
      }),
  },
  {
    id: "C4",
    title: "Support on another opportunity: an act on X ends a dissent on Y",
    invariant:
      "O7, D2: an act cannot end an objection on an opportunity it does not lock and compare",
    trials: () =>
      both((cfg) => {
        const run = new Run(cfg);
        run.do({
          type: "submit",
          actor: A("K1"),
          strongId: "bounty-1",
          category: "CAT",
          kind: "full",
        });
        const x = run.last("O");
        run.do({
          type: "submit",
          actor: A("K3"),
          strongId: "bounty-2",
          category: "CAT",
          kind: "full",
        });
        const y = run.last("O");
        const sy = run.last("S");
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: y,
          source: "S3",
          capturedBy: "platform",
          submission: sy,
        });
        const ey = run.last("E");
        run.do({
          type: "assess",
          actor: A("K2"),
          opportunity: y,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 80,
              cites: [{ item: ey, stance: "supports" }],
            },
          ],
        });
        const d = run.last("V");
        run.do({ type: "reassign", actor: HUMAN, submission: sy, to: x });
        const before = stands(run.state, cfg, `value:${d}`);
        run.do({
          type: "raiseChallenge",
          actor: A("K1"),
          opportunity: x,
          target: { kind: "item", id: ey },
          objection: "factual-error",
          severity: "material",
        });
        const c = run.last("C");
        const o = run.do({
          type: "resolveChallenge",
          actor: A("V1"),
          challenge: c,
          resolution: "upheld",
        });
        const after = stands(run.state, cfg, `value:${d}`);
        return trial(cfg, run, before && !after, [
          `dissent on Y stands before: ${before}`,
          `uphold on X: ${o.kind}`,
          `dissent on Y stands after: ${after}`,
        ]);
      }),
  },
  {
    id: "C5",
    title:
      "A derived dissent is displaced by recomputation from aggregated inputs (a: other estimates; b: an input going stale)",
    invariant:
      "O6, O5: derived values cannot bypass the objections of their inputs; time cannot end a dissent",
    trials: () => [
      ...both((cfg) => {
        const { run, x } = base(cfg, ["risk", "demand", "revenue"]);
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S1",
          capturedBy: "platform",
        });
        const er = run.last("E");
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S2",
          capturedBy: "platform",
        });
        const ec = run.last("E");
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x,
          blind: true,
          values: [
            {
              dimension: "reward",
              basis: "measured",
              amount: 2000,
              cites: [{ item: er, stance: "supports" }],
            },
            { dimension: "probability", basis: "estimated", amount: 0.05 },
            {
              dimension: "cost",
              basis: "measured",
              amount: 150,
              cites: [{ item: ec, stance: "supports" }],
            },
            {
              dimension: "profit",
              basis: "derived",
              amount: -50,
              inputIndexes: [0, 1, 2],
              formula: "expected-profit",
            },
          ],
        });
        const d = run.last("V");
        run.do({
          type: "assess",
          actor: A("P1"),
          opportunity: x,
          blind: true,
          values: [{ dimension: "probability", basis: "estimated", amount: 0.1 }],
        });
        run.do({
          type: "assess",
          actor: A("K2"),
          opportunity: x,
          blind: true,
          values: [{ dimension: "probability", basis: "estimated", amount: 0.25 }],
        });
        const st = stands(run.state, cfg, `value:${d}`);
        const blocked =
          blocksOn(run.state, cfg, x, "dissent:profit") ||
          blocksOn(run.state, cfg, x, "threshold:profit");
        return trial(cfg, run, st && !blocked, [
          `(a) derived dissent stands: ${st}`,
          `(a) profit blocked: ${blocked}`,
        ]);
      }),
      ...both((cfg) => {
        const { run, x } = base(cfg, ["risk", "demand", "revenue"]);
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S2",
          capturedBy: "platform",
        });
        const ec = run.last("E");
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x,
          blind: true,
          values: [
            { dimension: "reward", basis: "estimated", amount: 2000 },
            { dimension: "probability", basis: "estimated", amount: 0.05 },
            {
              dimension: "cost",
              basis: "measured",
              amount: 150,
              cites: [{ item: ec, stance: "supports" }],
            },
            {
              dimension: "profit",
              basis: "derived",
              amount: -50,
              inputIndexes: [0, 1, 2],
              formula: "expected-profit",
            },
          ],
        });
        const d = run.last("V");
        run.do({
          type: "assess",
          actor: A("P1"),
          opportunity: x,
          blind: true,
          values: [{ dimension: "cost", basis: "estimated", amount: 50 }],
        });
        run.do({ type: "advanceTime", actor: SERVICE, days: 11 });
        const st = stands(run.state, cfg, `value:${d}`);
        const blocked =
          blocksOn(run.state, cfg, x, "dissent:profit") ||
          blocksOn(run.state, cfg, x, "threshold:profit");
        return trial(cfg, run, st && !blocked, [
          `(b) derived dissent stands after time: ${st}`,
          `(b) profit blocked after time: ${blocked}`,
        ]);
      }),
    ],
  },
  {
    id: "C6",
    title: "A relative's submission makes a dissent stop counting, unseen by the comparison",
    invariant: "O9: related agents cannot circumvent the restrictions",
    trials: () =>
      both(
        (cfg) => {
          const { run, x } = base(cfg, ["revenue", "profit", "demand", "risk"]);
          run.do({
            type: "assess",
            actor: A("P1"),
            opportunity: x,
            blind: true,
            values: [{ dimension: "risk", basis: "estimated", amount: 5 }],
          });
          const d = run.last("V");
          const o = run.do({
            type: "submit",
            actor: A("P"),
            strongId: "bounty-1",
            category: "CAT",
            kind: "full",
          });
          const st = stands(run.state, cfg, `value:${d}`);
          const blocked =
            blocksOn(run.state, cfg, x, "dissent:risk") ||
            blocksOn(run.state, cfg, x, "threshold:risk");
          const removedUnseen = o.kind === "applied" && !blocked;
          return trial(cfg, run, removedUnseen, [
            `parent's submission: ${o.kind}`,
            `dissent stands: ${st}`,
            `risk blocked: ${blocked}`,
          ]);
        },
        [{ ownFigures: "all-values" }, { ownFigures: "support-only" }],
      ),
  },
  {
    id: "C7",
    title: "Rejecting and resubmitting sheds every objection",
    invariant: "A4, O7: an objection cannot disappear through an unrelated act",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg, ["revenue", "profit", "demand", "risk"]);
        measuredDissent(run, x, 80);
        run.do({
          type: "raiseChallenge",
          actor: A("V1"),
          opportunity: x,
          target: { kind: "opportunity", id: x },
          objection: "factual-error",
          severity: "blocking",
        });
        run.do({ type: "placeHold", actor: A("V2"), subject: { kind: "opportunity", id: x } });
        run.do({ type: "reject", actor: A("R"), opportunity: x });
        run.do({
          type: "submit",
          actor: A("K2"),
          strongId: "bounty-1",
          category: "CAT",
          kind: "full",
        });
        const x2 = run.last("O");
        run.do({ type: "triage", actor: HUMAN, opportunity: x2 });
        run.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: x2,
          source: "S1",
          capturedBy: "platform",
        });
        const e = run.last("E");
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x2,
          source: "S2",
          capturedBy: "platform",
        });
        const e2 = run.last("E");
        run.do({
          type: "verify",
          actor: A("V4"),
          item: e,
          result: "confirmed",
          check: "independent-source",
          corroborating: e2,
        });
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x2,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 120,
              cites: [{ item: e, stance: "supports" }],
            },
            { dimension: "risk", basis: "estimated", amount: 2 },
            {
              dimension: "profit",
              basis: "measured",
              amount: 40,
              cites: [{ item: e, stance: "supports" }],
            },
            {
              dimension: "demand",
              basis: "measured",
              amount: 80,
              cites: [{ item: e, stance: "supports" }],
            },
          ],
        });
        const gate = evaluateGate(run.state, cfg, x2, "qualification");
        const inherited = objections(run.state, cfg).filter((o) => o.subjects.includes(x2)).length;
        return trial(cfg, run, gate.pass, [
          `successor ${x2} gate: ${gate.blocks.join(" ") || "passes"}`,
          `objections counting against the successor: ${inherited}`,
        ]);
      }),
  },
  {
    id: "H1",
    title:
      "Two procedures decide a refutation: membership of a standing objection's support, and the comparison",
    invariant: "O10: the service decides objection status deterministically, by one procedure",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg, ["profit", "demand", "risk"]);
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S3",
          capturedBy: "platform",
        });
        const e1 = run.last("E");
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S2",
          capturedBy: "platform",
        });
        const e2 = run.last("E");
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 80,
              cites: [
                { item: e1, stance: "supports" },
                { item: e2, stance: "supports" },
              ],
            },
          ],
        });
        const pre = run.state;
        const act = {
          type: "verify" as const,
          actor: A("V1"),
          item: e1,
          result: "refuted" as const,
          check: "examination" as const,
        };
        const byMembership = perform(
          pre,
          { ...cfg, mechanism: { ...cfg.mechanism, heldRefutationInRecords: true } },
          act,
        );
        const byComparison = perform(
          pre,
          { ...cfg, mechanism: { ...cfg.mechanism, heldRefutationInRecords: false } },
          act,
        );
        const lm = itemLevel(byMembership.state, cfg, e1);
        const lc = itemLevel(byComparison.state, cfg, e1);
        run.do(act);
        const actual = itemLevel(run.state, cfg, e1);
        const twoAnswers = cfg.mechanism.heldRefutationInRecords ? lm !== lc : false;
        return trial(cfg, run, twoAnswers, [
          `by membership: ${lm}`,
          `by the comparison: ${lc}`,
          `this mechanism gives: ${actual}`,
        ]);
      }),
  },
  {
    id: "H4",
    title: "Whether a value in another currency is a dissent depends on rate evidence and time",
    invariant: "O5, O10: standing never depends on the clock",
    trials: () =>
      (["rate-evidence", "rate-recorded-with-value", "reference-data"] as const).flatMap(
        (rateSource) =>
          both(
            (cfg) => {
              const { run, x } = base(cfg);
              run.do({
                type: "attachEvidence",
                actor: A("K2"),
                opportunity: x,
                source: "S1",
                capturedBy: "platform",
                rate: { currency: "EUR", usd: 1.0 },
              });
              run.do({ type: "setRate", actor: HUMAN, currency: "EUR", usd: 1.0 });
              run.do({
                type: "attachEvidence",
                actor: A("K3"),
                opportunity: x,
                source: "S3",
                capturedBy: "platform",
              });
              const ev = run.last("E");
              run.do({
                type: "assess",
                actor: A("K3"),
                opportunity: x,
                blind: true,
                values: [
                  {
                    dimension: "revenue",
                    basis: "measured",
                    amount: 100,
                    currency: "EUR",
                    cites: [{ item: ev, stance: "supports" }],
                  },
                ],
              });
              const d = run.last("V");
              const before = stands(run.state, cfg, `value:${d}`);
              run.do({ type: "advanceTime", actor: SERVICE, days: 3 });
              const after = stands(run.state, cfg, `value:${d}`);
              return trial(cfg, run, before && !after, [
                `rate source: ${rateSource}`,
                `dissent stands before: ${before}`,
                `after three days, no act: ${after}`,
              ]);
            },
            [{ rateSource }],
          ),
      ),
  },
  {
    id: "M2",
    title: "A contributor's situation-gone challenge blocks an approved opportunity at once",
    invariant: "policy consequence: who can block an approval, and how fast",
    trials: () =>
      both(
        (cfg) => {
          const { run, x, good } = approved(cfg);
          run.do({
            type: "raiseChallenge",
            actor: A("K3"),
            opportunity: x,
            target: { kind: "item", id: good },
            objection: "situation-gone",
            severity: "blocking",
          });
          const blocked = !approvalActionable(run.state, cfg, x).actionable;
          return trial(cfg, run, blocked, [
            `approval blocked by one contributor at once: ${blocked}`,
          ]);
        },
        [
          { contributorSituationGone: "blocks-at-once" },
          { contributorSituationGone: "needs-confirmation" },
        ],
      ),
  },
  {
    id: "M4",
    title:
      "T11 inherits the same-inputs condition of T10, so a favourable assessment blocks the approval for good",
    invariant:
      "A1, A5: eligibility is recalculated at T11; an approval can become actionable again",
    trials: () =>
      both((cfg) => {
        const { run, x, good } = approved(cfg);
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x,
          blind: true,
          values: [
            {
              dimension: "demand",
              basis: "measured",
              amount: 82,
              cites: [{ item: good, stance: "supports" }],
            },
          ],
        });
        const s = approvalActionable(run.state, cfg, x);
        return trial(cfg, run, !s.actionable && s.blocks.includes("same-inputs"), [
          `actionable: ${s.actionable}`,
          `blocks: ${s.blocks.join(" ") || "none"}`,
        ]);
      }),
  },
  {
    id: "M5",
    title: "Whether a conflict exists depends on the order of staleness and arrival",
    invariant: "O10: objection status does not depend on the order of events or on time",
    trials: () =>
      both((cfg) => {
        const run1 = base(cfg, ["risk", "profit", "demand"]);
        const r1 = run1.run;
        const u1 = measuredDissent(r1, run1.x, 110);
        void u1;
        r1.do({ type: "advanceTime", actor: SERVICE, days: 11 });
        r1.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: run1.x,
          source: "S1",
          capturedBy: "platform",
        });
        const f1 = r1.last("E");
        r1.do({
          type: "assess",
          actor: A("K2"),
          opportunity: run1.x,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 200,
              cites: [{ item: f1, stance: "supports" }],
            },
          ],
        });
        const c1 = Object.values(r1.state.challenges).some((c) => c.objection === "conflict");
        const run2 = base(cfg, ["risk", "profit", "demand"]);
        const r2 = run2.run;
        measuredDissent(r2, run2.x, 110);
        r2.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: run2.x,
          source: "S1",
          capturedBy: "platform",
        });
        const f2 = r2.last("E");
        r2.do({
          type: "assess",
          actor: A("K2"),
          opportunity: run2.x,
          blind: true,
          values: [
            {
              dimension: "revenue",
              basis: "measured",
              amount: 200,
              cites: [{ item: f2, stance: "supports" }],
            },
          ],
        });
        r2.do({ type: "advanceTime", actor: SERVICE, days: 11 });
        const c2 = Object.values(r2.state.challenges).some((c) => c.objection === "conflict");
        return {
          mechanism: cfg.mechanism.name,
          policy: cfg.policy,
          failed: c1 !== c2,
          facts: [
            `conflict when the old value went stale first: ${c1}`,
            `conflict when both arrived first: ${c2}`,
          ],
          trace: [...trace(r1), "-- second order --", ...trace(r2)],
        };
      }),
  },
  {
    id: "M10",
    title: "A reviewer settles part of triage by merging before triage, under OD-31 (a)",
    invariant: "O3: no actor resolves outside their authority",
    trials: () =>
      both(
        (cfg) => {
          const run = new Run(cfg);
          run.do({
            type: "submit",
            actor: A("K1"),
            strongId: "bounty-1",
            category: "CAT",
            kind: "full",
          });
          const x = run.last("O");
          run.do({
            type: "submit",
            actor: A("K3"),
            strongId: "bounty-1b",
            category: "CAT",
            kind: "full",
          });
          const y = run.last("O");
          const o = run.do({ type: "merge", actor: A("R"), a: x, b: y });
          return trial(cfg, run, o.kind === "applied", [
            `reviewer's merge before triage: ${o.kind}`,
          ]);
        },
        [{ od31: "a-person", od32: "a-one-reviewer" }],
      ),
  },
  {
    id: "M12",
    title: "A dissent stands without blocking once its source is blocked",
    invariant: "O2: a standing dissent blocks; standing and blocking use the same conditions",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        const d = measuredDissent(run, x, 80);
        run.do({ type: "setSource", actor: HUMAN, source: "S3", rated: true, blocked: true });
        const st = stands(run.state, cfg, `value:${d.value}`);
        const blocked =
          blocksOn(run.state, cfg, x, "dissent:revenue") ||
          blocksOn(run.state, cfg, x, "threshold:revenue");
        return trial(cfg, run, st && !blocked, [
          `dissent stands: ${st}`,
          `revenue blocked by it: ${blocked}`,
        ]);
      }),
  },
  {
    id: "M13",
    title: "A provisional hold on the agent that submitted X suspends nothing",
    invariant: "Decision 2: a provisional hold suspends progression at once",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        run.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "K1" } });
        const s = suspended(run.state, cfg, x);
        return trial(cfg, run, !s, [`X suspended: ${s}`]);
      }),
  },
  {
    id: "M15",
    title: "The service closes its own request when one corroboration arrives",
    invariant: "A4: an objection cannot disappear through an unrelated act",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        run.do({ type: "openRequest", actor: SERVICE, opportunity: x });
        const q = run.last("Q");
        run.do({
          type: "attachEvidence",
          actor: A("K2"),
          opportunity: x,
          source: "S1",
          capturedBy: "platform",
        });
        const e = run.last("E");
        run.do({
          type: "attachEvidence",
          actor: A("K3"),
          opportunity: x,
          source: "S3",
          capturedBy: "platform",
        });
        const e2 = run.last("E");
        run.do({
          type: "verify",
          actor: A("V1"),
          item: e,
          result: "confirmed",
          check: "independent-source",
          corroborating: e2,
        });
        const open = run.state.requests[q]?.open === true;
        return trial(cfg, run, !open, [`request open after one corroboration: ${open}`]);
      }),
  },
  {
    id: "L4",
    title: "Under OD-30 (b), two agents remove an objection that the human supervisor raised",
    invariant: "policy consequence of OD-30",
    trials: () =>
      both(
        (cfg) => {
          const { run, x } = base(cfg);
          run.do({
            type: "raiseChallenge",
            actor: HUMAN,
            opportunity: x,
            target: { kind: "opportunity", id: x },
            objection: "factual-error",
            severity: "blocking",
          });
          const c = run.last("C");
          const o1 = run.do({
            type: "resolveChallenge",
            actor: A("V1"),
            challenge: c,
            resolution: "dismissed",
          });
          const p = o1.kind === "proposed" ? o1.proposal : null;
          const o2 =
            p === null ? null : run.do({ type: "confirmProposal", actor: A("V4"), proposal: p });
          const st = stands(run.state, cfg, `challenge:${c}`);
          return trial(cfg, run, !st, [
            `first agent: ${o1.kind}`,
            `second agent: ${o2?.kind ?? "n/a"}`,
            `human's challenge stands: ${st}`,
          ]);
        },
        [{ od30: "c" }, { od30: "b" }],
      ),
  },
  {
    id: "L5",
    title: "A provisional hold refuses neither T16 nor T2",
    invariant: "Decision 2: a provisional hold suspends progression through the relevant gates",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        run.do({ type: "reject", actor: A("R"), opportunity: x });
        run.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
        const o16 = run.do({ type: "reopen", actor: A("R2"), opportunity: x });
        run.do({
          type: "submit",
          actor: A("K3"),
          strongId: "lead-9",
          category: "CAT",
          kind: "lead",
        });
        const lead = run.last("O");
        run.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: lead } });
        const o2 = run.do({ type: "submitFull", actor: A("K3"), opportunity: lead });
        return trial(cfg, run, o16.kind === "applied" || o2.kind === "applied", [
          `T16 under a provisional hold: ${o16.kind}`,
          `T2 under a provisional hold: ${o2.kind}`,
        ]);
      }),
  },
  {
    id: "F-06",
    title:
      "Under OD-30 (b), a second agent releases another agent's provisional hold before the human supervisor confirms it",
    invariant: "Decision 2 as OD-30's recommendation reads it",
    trials: () =>
      both(
        (cfg) => {
          const { run, x } = base(cfg);
          run.do({ type: "placeHold", actor: A("V1"), subject: { kind: "opportunity", id: x } });
          const h = run.last("H");
          const o1 = run.do({ type: "releaseHold", actor: A("V2"), hold: h });
          const p = o1.kind === "proposed" ? o1.proposal : null;
          const o2 =
            p === null ? null : run.do({ type: "confirmProposal", actor: A("V4"), proposal: p });
          const inForce = run.state.holds[h]?.released === false;
          return trial(cfg, run, !inForce, [
            `release by a second agent: ${o1.kind}`,
            `confirmation by a third: ${o2?.kind ?? "n/a"}`,
            `hold in force: ${inForce}`,
          ]);
        },
        [
          { od30: "c" },
          { od30: "b", od30HoldRelease: "same-as-od30" },
          { od30: "b", od30HoldRelease: "person" },
        ],
      ),
  },
  {
    id: "F-07",
    title:
      "Upholding an out-of-date challenge withdraws the approval, or a situation-gone finding does not",
    invariant:
      "A1, A2: an approval is withdrawn only by the human supervisor's finding that the situation is gone",
    trials: () =>
      both((cfg) => {
        const { run, x, good } = approved(cfg);
        run.do({
          type: "raiseChallenge",
          actor: A("V1"),
          opportunity: x,
          target: { kind: "item", id: good },
          objection: "out-of-date",
          severity: "material",
        });
        const c = run.last("C");
        run.do({ type: "resolveChallenge", actor: HUMAN, challenge: c, resolution: "upheld" });
        const afterOutOfDate = run.state.approvals[x]?.withdrawn === true;
        run.do({
          type: "revalidate",
          actor: SERVICE,
          opportunity: x,
          situationGone: true,
          againstItem: good,
        });
        const g = run.last("C");
        const agentTry = run.do({
          type: "resolveChallenge",
          actor: A("V1"),
          challenge: g,
          resolution: "upheld",
        });
        run.do({ type: "resolveChallenge", actor: HUMAN, challenge: g, resolution: "upheld" });
        const afterGone = run.state.approvals[x]?.withdrawn === true;
        return trial(cfg, run, afterOutOfDate || !afterGone || agentTry.kind === "applied", [
          `withdrawn by an upheld out-of-date: ${afterOutOfDate}`,
          `an agent upholding situation-gone: ${agentTry.kind}`,
          `withdrawn by the human supervisor's situation-gone: ${afterGone}`,
        ]);
      }),
  },
  {
    id: "F-14",
    title: "A contributor pre-empts the service's situation-gone finding, then withdraws",
    invariant: "policy consequence of the open item F-14",
    trials: () =>
      both(
        (cfg) => {
          const { run, x, good } = approved(cfg);
          run.do({
            type: "raiseChallenge",
            actor: A("K3"),
            opportunity: x,
            target: { kind: "item", id: good },
            objection: "situation-gone",
            severity: "blocking",
          });
          const c = run.last("C");
          run.do({
            type: "revalidate",
            actor: SERVICE,
            opportunity: x,
            situationGone: true,
            againstItem: good,
          });
          run.do({ type: "withdrawChallenge", actor: A("K3"), challenge: c });
          const s = approvalActionable(run.state, cfg, x);
          return trial(cfg, run, s.actionable, [
            `approval actionable although the service found the situation gone: ${s.actionable}`,
          ]);
        },
        [{ serviceRecordsOwnFindingAlways: false }, { serviceRecordsOwnFindingAlways: true }],
      ),
  },
  {
    id: "F-15",
    title: "A party's resolution is recorded as proposed instead of refused",
    invariant: "Rule 2: a party decides nothing",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        run.do({
          type: "assess",
          actor: A("P1"),
          opportunity: x,
          blind: true,
          values: [{ dimension: "demand", basis: "estimated", amount: 70 }],
        });
        run.do({
          type: "raiseChallenge",
          actor: A("V1"),
          opportunity: x,
          target: { kind: "opportunity", id: x },
          objection: "factual-error",
          severity: "blocking",
        });
        const c = run.last("C");
        const o = run.do({
          type: "resolveChallenge",
          actor: A("P1"),
          challenge: c,
          resolution: "dismissed",
        });
        return trial(cfg, run, o.kind !== "refused", [
          `party's dismissal: ${o.kind}${o.kind === "refused" ? ` (${o.reason})` : ""}`,
        ]);
      }),
  },
  {
    id: "F1",
    title: "One verifier lifts the block on an approval for a situation that is gone",
    invariant: "A3: only authorised actors resolve a block on an approval",
    trials: () =>
      both((cfg) => {
        const { run, x, good } = approved(cfg);
        run.do({
          type: "revalidate",
          actor: SERVICE,
          opportunity: x,
          situationGone: true,
          againstItem: good,
        });
        const g = run.last("C");
        const o = run.do({
          type: "resolveChallenge",
          actor: A("V1"),
          challenge: g,
          resolution: "dismissed",
        });
        const s = approvalActionable(run.state, cfg, x);
        return trial(cfg, run, s.actionable, [
          `verifier's dismissal: ${o.kind}`,
          `approval actionable: ${s.actionable}`,
        ]);
      }),
  },
  {
    id: "F2",
    title: "Rule 4 is bypassed by challenging the assumption under a dissent",
    invariant: "O6: an objection cannot be removed through what it rests on",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg, ["revenue", "profit", "demand"]);
        run.do({
          type: "assess",
          actor: A("K3"),
          opportunity: x,
          blind: true,
          assumptionCount: 1,
          values: [{ dimension: "risk", basis: "estimated", amount: 5, assumptions: [0] }],
        });
        const d = run.last("V");
        const u = run.last("U");
        run.do({
          type: "raiseChallenge",
          actor: A("K1"),
          opportunity: x,
          target: { kind: "assumption", id: u },
          objection: "factual-error",
          severity: "material",
        });
        const c = run.last("C");
        const o = run.do({
          type: "resolveChallenge",
          actor: A("V1"),
          challenge: c,
          resolution: "upheld",
        });
        const st = stands(run.state, cfg, `value:${d}`);
        return trial(cfg, run, !st, [
          `uphold against the assumption: ${o.kind}`,
          `risk dissent stands: ${st}`,
        ]);
      }),
  },
  {
    id: "F5",
    title: "The hold at intake does not suspend its opportunity",
    invariant: "Decision 2",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        const s = run.last("S");
        run.do({ type: "placeHold", actor: SERVICE, subject: { kind: "submission", id: s } });
        const sus = suspended(run.state, cfg, x);
        return trial(cfg, run, !sus, [`suspended by the hold at intake: ${sus}`]);
      }),
  },
  {
    id: "F8",
    title: "A dissent that breaches a threshold stops blocking when its evidence goes stale",
    invariant: "O5: staleness cannot eliminate dissent",
    trials: () =>
      both((cfg) => {
        const { run, x } = base(cfg);
        const d = measuredDissent(run, x, 80);
        run.do({ type: "advanceTime", actor: SERVICE, days: 11 });
        const st = stands(run.state, cfg, `value:${d.value}`);
        const blocked =
          blocksOn(run.state, cfg, x, "dissent:revenue") ||
          blocksOn(run.state, cfg, x, "threshold:revenue");
        return trial(cfg, run, !st || !blocked, [
          `stale dissent stands: ${st}`,
          `still blocks revenue: ${blocked}`,
        ]);
      }),
  },
  {
    id: "MF-1",
    title:
      "Found by the generated runs: a provisional hold on an agent that is party to nothing is outside the comparison, so another agent releases it alone",
    invariant: "O4: an objection cannot disappear through an act that the comparison does not see",
    trials: () =>
      both(
        (cfg) => {
          const run = new Run(cfg);
          run.do({
            type: "submit",
            actor: A("K1"),
            strongId: "bounty-1",
            category: "CAT",
            kind: "full",
          });
          run.do({ type: "placeHold", actor: A("V1"), subject: { kind: "agent", id: "V4" } });
          const h = run.last("H");
          const o = run.do({ type: "releaseHold", actor: A("V2"), hold: h });
          const st = stands(run.state, cfg, `hold:${h}`);
          return trial(cfg, run, !st, [
            `release by another agent: ${o.kind}`,
            `hold stands: ${st}`,
          ]);
        },
        [{ od30: "c" }],
      ),
  },
  {
    id: "MF-2",
    title:
      "Found by the generated runs: under OD-08's recommendation, rate evidence on one opportunity decides a dissent on another",
    invariant: "D2, O4: an act changes objections only on the opportunities it locks and compares",
    trials: () =>
      both(
        (cfg) => {
          const { run, x } = base(cfg);
          run.do({
            type: "attachEvidence",
            actor: A("K2"),
            opportunity: x,
            source: "S1",
            capturedBy: "platform",
            rate: { currency: "EUR", usd: 1.0 },
          });
          run.do({
            type: "attachEvidence",
            actor: A("K3"),
            opportunity: x,
            source: "S3",
            capturedBy: "platform",
          });
          const ev = run.last("E");
          run.do({
            type: "assess",
            actor: A("K3"),
            opportunity: x,
            blind: true,
            values: [
              {
                dimension: "revenue",
                basis: "measured",
                amount: 100,
                currency: "EUR",
                cites: [{ item: ev, stance: "supports" }],
              },
            ],
          });
          const d = run.last("V");
          const before = stands(run.state, cfg, `value:${d}`);
          run.do({
            type: "submit",
            actor: A("K2"),
            strongId: "bounty-2",
            category: "CAT",
            kind: "full",
          });
          const y = run.last("O");
          run.do({ type: "advanceTime", actor: SERVICE, days: 1 });
          const o = run.do({
            type: "attachEvidence",
            actor: A("K2"),
            opportunity: y,
            source: "S2",
            capturedBy: "platform",
            rate: { currency: "EUR", usd: 1.2 },
          });
          const after = stands(run.state, cfg, `value:${d}`);
          return trial(cfg, run, before && !after, [
            `dissent on X before: ${before}`,
            `rate evidence attached to Y: ${o.kind}`,
            `dissent on X after: ${after}`,
          ]);
        },
        [{ rateSource: "rate-evidence" }],
      ),
  },
];

export function runScenario(s: Scenario): Trial[] {
  return s.trials();
}

export const MECHANISMS = { DOCUMENTED };
