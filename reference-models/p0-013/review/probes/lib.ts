// Probe helpers: a run that checks every step against the model's own oracle.
import {
  perform,
  objections,
  evaluateGate,
  approvalActionable,
  actorKey,
} from "../../src/governance/model.ts";
import type { Act, Config, Id, State, Outcome } from "../../src/governance/model.ts";
import { checkStep, checkDeterminism } from "../../src/governance/invariants.ts";
import { world } from "../../src/governance/world.ts";

export class Probe {
  state: State;
  cfg: Config;
  violations: string[] = [];
  log: string[] = [];
  constructor(cfg: Config, state: State = world()) {
    this.cfg = cfg;
    this.state = state;
  }
  do(act: Act): Outcome {
    const r = perform(this.state, this.cfg, act);
    for (const v of checkStep(this.state, r.state, this.cfg, act, r.outcome))
      this.violations.push(`${act.type}: ${v.invariant}: ${v.detail}`);
    for (const v of checkDeterminism(r.state, this.cfg, 7))
      this.violations.push(`det: ${v.invariant}`);
    const o = r.outcome;
    this.log.push(
      `${act.type} by ${actorKey(act.actor)} -> ${o.kind}${o.kind === "refused" ? " (" + o.reason + ")" : o.kind === "proposed" ? " removes [" + o.removes.join(" ") + "] " + o.proposal : o.removed.length ? " removed [" + o.removed.join(" ") + "]" : ""}`,
    );
    this.state = r.state;
    return o;
  }
  last(prefix: string): Id {
    const all = Object.keys(this.state).flatMap((k) => {
      const col = (this.state as unknown as Record<string, unknown>)[k];
      return col !== null && typeof col === "object" && !Array.isArray(col)
        ? Object.keys(col as object)
        : [];
    });
    const ids = all.filter((id) => new RegExp(`^${prefix}\\d+$`).test(id));
    return ids
      .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)))
      .pop() as Id;
  }
  gate(opp: Id, g: "qualification" | "execution" = "qualification"): string[] {
    return evaluateGate(this.state, this.cfg, opp, g).blocks;
  }
  objs(): string[] {
    return objections(this.state, this.cfg).map(
      (o) => `${o.key}(${o.kind})@[${o.subjects.join(",")}]`,
    );
  }
  actionable(opp: Id) {
    return approvalActionable(this.state, this.cfg, opp);
  }
  dump(title: string): void {
    console.log(`=== ${title}`);
    for (const l of this.log) console.log("  " + l);
    console.log("  violations:", this.violations.length === 0 ? "none" : "");
    for (const v of this.violations) console.log("    " + v);
  }
}
