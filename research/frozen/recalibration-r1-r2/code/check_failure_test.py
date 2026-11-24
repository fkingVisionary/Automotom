"""Check added after the independent reproduction (see prereg/DEVIATIONS.md, D-3).

Question: in the R1 model, does the failure test (prereg 2.3) ever retire an agent before
the loss budget (2.4)? Retirement does not depend on the admission procedure, so only the
type mix matters. The agent dynamics, the failure e-process and the loss budget are the
same as in run_batch() in r1_run.py for the base cohort (RP0, PS0, uniform SR). Each agent
runs for the full 756 days, and the first day each retirement condition holds is recorded.
In r1_run.py the agent is retired on the earlier of the two days.

Cells:
  - the document's type mix at prevalence 0.5%, 5% and 15% (N = 200, 400 runs), the
    three primary cells of the reproduction subset;
  - a stress test: 20,000 agents each at SR -0.5 (the document's negative type), -1 and -2.

Writes outputs/r1_failure_check.txt. Seeds: default_rng([20261118, 1, 1000 + i]).
Run: python3 -I check_failure_test.py   (from the code directory; under a minute)
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from eproc import bets, B_L
from r1_run import (OUT, FLOOR, G, CAP_F, BUDGET_DAYS, LOSS_BUDGET, SQ, PARTS, SR_LEVELS,
                    SR_PROBS, CRISIS_P, CRISIS_LOSS, TYPES)


def simulate(types, mu, rng):
    R, N = types.shape
    Sf = np.zeros((R, N)); Qf = np.zeros((R, N)); nf = np.zeros((R, N)); Kf = np.ones((R, N))
    fforf = np.zeros((R, N), dtype=bool)
    tot = np.zeros((R, N)); xprev = np.zeros((R, N))
    loss_day = np.full((R, N), -1); fail_day = np.full((R, N), -1)
    tot_at_fail = np.full((R, N), np.nan)
    for t in range(BUDGET_DAYS):
        eps = rng.standard_normal((R, N))
        mut = np.where(types == 5, (1.5 / SQ) * np.power(2.0, -t / 378.0), mu)
        x = mut + eps
        x = np.where(types == 7, 0.3 * xprev + math.sqrt(0.91) * eps, x)
        crisis = ((types == 3) | (types == 4)) & (rng.random((R, N)) < CRISIS_P)
        x = np.where(crisis, -CRISIS_LOSS, x)
        xprev = x
        upd = ~fforf
        z = np.minimum(-x, B_L)
        lamf = bets(Sf, Qf, nf, CAP_F)
        Kf = np.where(upd, Kf * (1.0 + lamf * z), Kf)
        fforf |= upd & (x > G)
        Kf = np.where(fforf, 0.0, Kf)
        Sf += z; Qf += z * z; nf += 1
        tot += x
        loss_day = np.where((loss_day < 0) & (tot <= -LOSS_BUDGET), t, loss_day)
        hit = (fail_day < 0) & (Kf >= FLOOR) & (tot < 0)
        tot_at_fail = np.where(hit, tot, tot_at_fail)
        fail_day = np.where(hit, t, fail_day)
    return loss_day, fail_day, tot_at_fail


def report(label, types, loss_day, fail_day, tot_at_fail):
    n = types.size
    L, F = loss_day >= 0, fail_day >= 0
    fail_first = F & (~L | (fail_day < loss_day))
    same = F & L & (fail_day == loss_day)
    lines = [f"{label}: {n:,} agents",
             f"  loss budget reached within 3 years: {int(L.sum()):,}",
             f"  failure test fires within 3 years (loss budget ignored): {int(F.sum()):,}",
             f"  failure test strictly before the loss budget: {int(fail_first.sum()):,}; on the same day: {int(same.sum()):,}"]
    if F.any():
        v = tot_at_fail[F]
        lines.append(f"  cumulative P&L when the failure test fires: median {np.median(v):.1f}, "
                     f"highest {v.max():.1f} (loss budget {-LOSS_BUDGET:.2f})")
        by = ", ".join(f"{TYPES[i]} {int((F & (types == i)).sum())}" for i in range(9) if (F & (types == i)).any())
        lines.append(f"  failure test fires, by type: {by}")
    return lines, int(fail_first.sum())


def main():
    out, total_first = [], 0
    out.append(f"Failure test (G = {G:g}, cap {CAP_F:.2f}, K_f >= {FLOOR:g} and P&L < 0) against the loss budget "
               f"({LOSS_BUDGET:.2f} daily risk units), 3 years.")
    i = 0
    for p in (0.005, 0.05, 0.15):
        i += 1
        rng = np.random.default_rng([20261118, 1, 1000 + i])
        runs, N = 400, 200
        probs = [p] + [(1 - p) * q / 85.0 for q in PARTS[1:]]
        types = rng.choice(9, size=(runs, N), p=probs)
        srs = rng.choice(SR_LEVELS, size=(runs, N), p=SR_PROBS["uniform"])
        mu = np.zeros((runs, N))
        mu = np.where(types == 0, srs / SQ, mu)
        mu = np.where(types == 2, -0.5 / SQ, mu)
        mu = np.where((types == 6) | (types == 8), 0.5 / SQ, mu)
        mu = np.where((types == 3) | (types == 4), 1.5 / SQ, mu)
        lines, k = report(f"Document's type mix, prevalence {100 * p:g}%, seed [20261118,1,{1000 + i}]",
                          types, *simulate(types, mu, rng))
        out += lines; total_first += k
    for sr in (-0.5, -1.0, -2.0):
        i += 1
        rng = np.random.default_rng([20261118, 1, 1000 + i])
        types = np.full((1, 20000), 2)
        mu = np.full((1, 20000), sr / SQ)
        lines, k = report(f"Stress: all agents at SR {sr:g}, seed [20261118,1,{1000 + i}]",
                          types, *simulate(types, mu, rng))
        out += lines; total_first += k
    out.append(f"Agents the failure test would retire before the loss budget, all cells: {total_first}")
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "r1_failure_check.txt"), "w") as f:
        f.write("\n".join(out) + "\n")
    print("\n".join(out))


if __name__ == "__main__":
    main()
