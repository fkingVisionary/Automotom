#!/usr/bin/env python3
"""Independent reproduction of the R1 subset (pre-registration section 5).

e-LOND with spread gamma, single cohort, RP0, PS0, S0, N = 200 agents,
prevalence p in {0.5%, 5%, 15%}, 400 runs each, horizon 3 years.

Written from prereg/PREREGISTRATION.md alone. Interpretations are listed in
REPRO_NOTES.md (identifiers I-R1-xx). Secondary sensitivity variants (declared
before any comparison) go to r1_sensitivity.csv.

Run: python3 -I r1_repro.py <output_dir>
"""
import csv
import math
import sys
import time

import numpy as np

TD = 252
H3_DAYS = 3 * TD                 # 756: single cohort, horizon 3 years (3.2)
N_AGENTS = 200
N_RUNS = 400                     # 3.4: 400 runs for N <= 200
PREVALENCES = (0.005, 0.05, 0.15)
ALPHA = 0.10                     # 3.3 (1)
INV_ALPHA_Q = 20.0               # per-agent floor 1/alpha_q (2.2)
INV_ALPHA_F = 20.0               # 1/alpha_f (2.3)
B_LOSS = 10.0                    # I-R1-01: B = 10 (L = 10 budget risk units, full risk use)
G_GAIN = 10.0                    # 2.3 assumption
B_U = 4.0                        # 2.2
B_L = 4.0                        # 2.3
H_Q = 0.0
H_F = 0.0
PRIOR = 20.0
VAR_FLOOR = 0.25
CAP_Q = 0.9 / (B_LOSS + H_Q)
CAP_F = 0.9 / (G_GAIN + H_F)
LOSS_BUDGET = 0.15 * math.sqrt(TD) / 0.16   # 14.88 daily risk units (2.4)
N_PLAN = N_AGENTS * 1            # RP0: one live segment per agent; PS0: no paper hypotheses
GAMMA = 1.0 / N_PLAN             # spread gamma_j for j <= N_plan
SQ = math.sqrt(TD)
BASE_SEED = 777
N_BOOT = 2000

SKILLED, NOSKILL, NEG, TAILV, TAILH, DECAY, BETA, SMOOTH, COST = range(9)
TYPE_NAMES = ("skilled", "no_skill", "negative", "tail_visible", "tail_hidden",
              "decaying", "beta", "smoothed", "cost_heavy")
PARTS = (58, 10, 5, 2, 4, 3, 2, 1)          # of 85, for types 1..8 in the order above
SKILLED_SRS = np.array([0.5, 1.0, 1.5, 2.0])
TAIL_CALM_MU = 1.5 / SQ
CRISIS_P_DAY = -math.expm1(-0.25 / TD)      # P(at least one Poisson event of rate 1/4 per year in a day)
CRISIS_X = -(1.5 / SQ) * 1008.0             # -95.2
DECAY_MU0 = 1.5 / SQ
DECAY_HALF_LIFE = 378.0
PHI = 0.3
LOG20 = math.log(20.0)


def bet(S, Q, n, cap):
    m = S / (n + PRIOR)
    v = np.maximum(VAR_FLOOR, (Q + PRIOR) / (n + PRIOR) - m * m)
    return np.clip(m / v, 0.0, cap)


def elond_threshold(R):
    """Binding threshold for a hypothesis with gamma = 1/N_plan after R admissions."""
    return max(INV_ALPHA_Q, 1.0 / (ALPHA * GAMMA * (R + 1)))


def simulate(p, seed, lifecycle=True, n_runs=N_RUNS, record=0):
    rng = np.random.default_rng(seed)
    M = n_runs * N_AGENTS
    probs = np.array([p] + [(1.0 - p) * k / 85.0 for k in PARTS])
    types = rng.choice(9, size=M, p=probs)
    sr_draw = rng.choice(SKILLED_SRS, size=M)
    skilled = types == SKILLED
    sr = np.where(skilled, sr_draw, np.nan)
    mu = np.zeros(M)
    mu[skilled] = sr_draw[skilled] / SQ
    mu[types == NEG] = -0.5 / SQ
    tail = (types == TAILV) | (types == TAILH)
    mu[tail] = TAIL_CALM_MU
    mu[(types == BETA) | (types == COST)] = 0.5 / SQ
    dec = np.flatnonzero(types == DECAY)
    sm = np.flatnonzero(types == SMOOTH)
    run_of = np.repeat(np.arange(n_runs), N_AGENTS)

    S = np.zeros(M)
    Q = np.zeros(M)
    logK = np.zeros(M)
    forf = np.zeros(M, bool)
    Sz = np.zeros(M)
    Qz = np.zeros(M)
    logKf = np.zeros(M)
    forf_f = np.zeros(M, bool)
    pnl = np.zeros(M)
    retired = np.zeros(M, bool)
    failed = np.zeros(M, bool)
    out_of_budget = np.zeros(M, bool)
    admitted = np.zeros(M, bool)
    admit_day = np.full(M, -1)
    R = np.zeros(n_runs, dtype=np.int64)
    thr_records = []                      # (run, threshold at admission)
    ar = np.zeros(len(sm))
    rec_x = np.zeros((record, H3_DAYS)) if record else None

    for t in range(1, H3_DAYS + 1):
        n_prev = float(t - 1)
        lam = bet(S, Q, n_prev, CAP_Q)    # predictable: uses days 1..t-1 only
        lamf = bet(Sz, Qz, n_prev, CAP_F)
        eps = rng.standard_normal(M)
        uu = rng.random(M)
        x = mu + eps
        x[dec] = DECAY_MU0 * 0.5 ** ((t - 1) / DECAY_HALF_LIFE) + eps[dec]
        ar = eps[sm].copy() if t == 1 else PHI * ar + math.sqrt(1.0 - PHI * PHI) * eps[sm]
        x[sm] = ar
        crisis = tail & (uu < CRISIS_P_DAY)
        x[crisis] = CRISIS_X
        if rec_x is not None:
            rec_x[:, t - 1] = x[:record]

        # Qualification e-process (2.2): a breach x < -B sets K to 0 for good.
        y = np.minimum(x, B_U) - H_Q
        forf |= x < -B_LOSS
        logK += np.log(np.where(forf, 1.0, 1.0 + lam * y))
        S += y
        Q += y * y
        # Failure e-process (2.3): a gain x > G forfeits the failure evidence.
        z = H_F - np.maximum(x, -B_L)
        forf_f |= x > G_GAIN
        logKf += np.log(np.where(forf_f, 1.0, 1.0 + lamf * z))
        Sz += z
        Qz += z * z
        pnl += x

        if lifecycle:
            open_ = (~admitted) & (~retired)
            f_now = open_ & (~forf_f) & (logKf >= LOG20) & (pnl < 0.0)
            b_now = open_ & (pnl <= -LOSS_BUDGET)
            failed |= f_now
            out_of_budget |= b_now
            retired |= f_now | b_now

        elig = (~admitted) & (~retired) & (~forf) & (logK >= LOG20) & (pnl > 0.0)
        if not elig.any():
            continue
        thr_run = np.maximum(INV_ALPHA_Q, 1.0 / (ALPHA * GAMMA * (R + 1)))
        meets = elig & (logK >= np.log(thr_run)[run_of])
        if not meets.any():
            continue
        for r in np.unique(run_of[meets]):
            base = r * N_AGENTS
            cand = base + np.flatnonzero(elig[base:base + N_AGENTS])   # increasing index
            lk = logK[cand]
            taken = np.zeros(len(cand), bool)
            while True:      # admit the lowest-index candidate meeting the threshold, update R, re-check all
                thr = elond_threshold(int(R[r]))
                ok = (~taken) & (lk >= math.log(thr))
                if not ok.any():
                    break
                k = int(np.flatnonzero(ok)[0])
                taken[k] = True
                thr_records.append((int(r), thr))
                R[r] += 1
            admitted[cand[taken]] = True
            admit_day[cand[taken]] = t

    return dict(types=types, sr=sr, run_of=run_of, admitted=admitted, admit_day=admit_day,
                R=R, thr_records=thr_records, failed=failed, out_of_budget=out_of_budget,
                forf=forf, logK=logK, logKf=logKf, forf_f=forf_f, rec_x=rec_x, n_runs=n_runs)


def ratio_cluster(a, n):
    """Pooled ratio sum(a)/sum(n) with a run-clustered (delta-method) standard error."""
    R = len(a)
    tot = n.sum()
    if tot == 0:
        return float("nan"), float("nan")
    P = a.sum() / tot
    nbar = tot / R
    resid = a - P * n
    var = (resid ** 2).sum() / (R * (R - 1)) / nbar ** 2
    return float(P), float(math.sqrt(var))


def pooled_median_from_counts(A, th_k):
    """Median over all admissions pooled across runs; run r's k-th admission has threshold th_k[k-1]."""
    kmax = len(th_k)
    counts = (A[:, None] > np.arange(kmax)[None, :]).sum(axis=0)
    vals = np.repeat(th_k, counts)
    return float(np.median(vals)) if len(vals) else float("nan")


def summarize(sim, boot_seed):
    n_runs = sim["n_runs"]
    types, sr, run_of, admitted = sim["types"], sim["sr"], sim["run_of"], sim["admitted"]
    A = np.bincount(run_of[admitted], minlength=n_runs)
    assert np.array_equal(A, sim["R"]), "admission count mismatch"
    formal = (types == NOSKILL) | (types == NEG)
    F = np.bincount(run_of[admitted & formal], minlength=n_runs)
    fdp = F / np.maximum(1, A)
    res = {}
    res["fdr_formal"] = (float(fdp.mean()), float(fdp.std(ddof=1) / math.sqrt(n_runs)))
    p0 = float((A == 0).mean())
    res["p_no_admission_3y"] = (p0, math.sqrt(p0 * (1 - p0) / n_runs))
    alt = {}
    for s in (2.0, 1.5):
        is_s = (types == SKILLED) & (sr == s)
        n_r = np.bincount(run_of[is_s], minlength=n_runs)
        a_r = np.bincount(run_of[is_s & admitted], minlength=n_runs)
        res[f"power_sr{s}_3y"] = ratio_cluster(a_r, n_r)
        have = n_r > 0
        share = a_r[have] / n_r[have]
        alt[f"power_sr{s}_3y"] = (float(share.mean()), float(share.std(ddof=1) / math.sqrt(have.sum())), int(n_r.sum()))
    # Median threshold at admission, pooled over all admissions in all runs.
    thr_rec = np.array([th for _, th in sim["thr_records"]])
    kmax = int(A.max()) if A.max() > 0 else 1
    th_k = np.array([elond_threshold(k) for k in range(kmax)])
    point = float(np.median(thr_rec)) if len(thr_rec) else float("nan")
    assert point == pooled_median_from_counts(A, th_k) or (math.isnan(point))
    brng = np.random.default_rng(boot_seed)
    boots = np.array([pooled_median_from_counts(A[brng.integers(0, n_runs, n_runs)], th_k)
                      for _ in range(N_BOOT)])
    res["threshold_at_admission_median"] = (point, float(np.nanstd(boots, ddof=1)))
    # Alternative threshold summaries (sensitivity only).
    per_run_med = [float(np.median(th_k[:a])) for a in A if a > 0]
    alt["threshold_median_mean_of_run_medians"] = (float(np.mean(per_run_med)),
                                                   float(np.std(per_run_med, ddof=1) / math.sqrt(len(per_run_med))),
                                                   len(per_run_med))
    # Diagnostics.
    diag = {
        "admissions_per_run_mean": (float(A.mean()), float(A.std(ddof=1) / math.sqrt(n_runs))),
        "p_any_admission_3y": (1 - p0, math.sqrt(p0 * (1 - p0) / n_runs)),
        "threshold_at_admission_p10": (float(np.percentile(thr_rec, 10)) if len(thr_rec) else float("nan"), float("nan")),
        "threshold_at_admission_p90": (float(np.percentile(thr_rec, 90)) if len(thr_rec) else float("nan"), float("nan")),
        "fdp_p90": (float(np.percentile(fdp, 90)), float("nan")),
    }
    for k, name in enumerate(TYPE_NAMES):
        c = np.bincount(run_of[admitted & (types == k)], minlength=n_runs)
        diag[f"admissions_per_run_{name}"] = (float(c.mean()), float(c.std(ddof=1) / math.sqrt(n_runs)))
        diag[f"agents_per_run_{name}"] = (float((types == k).sum() / n_runs), float("nan"))
    for s in (0.5, 1.0):
        is_s = (types == SKILLED) & (sr == s)
        n_r = np.bincount(run_of[is_s], minlength=n_runs)
        a_r = np.bincount(run_of[is_s & admitted], minlength=n_runs)
        diag[f"power_sr{s}_3y"] = ratio_cluster(a_r, n_r)
    diag["share_retired_failed"] = (float(sim["failed"].mean()), float("nan"))
    diag["share_retired_loss_budget"] = (float(sim["out_of_budget"].mean()), float("nan"))
    diag["share_qual_forfeited"] = (float(sim["forf"].mean()), float("nan"))
    return res, alt, diag


def main(out_dir):
    t0 = time.process_time()
    header = ("workstream", "cell", "metric", "value", "se", "seed")
    prim, sens, diags = [], [], []
    run_rows, thr_rows = [], []
    for i, p in enumerate(PREVALENCES, start=1):
        seed = BASE_SEED + 1000 + i
        cell = f"e-LOND spread, single cohort, RP0, PS0, S0, N=200, p={p}"
        sim = simulate(p, seed)
        res, alt, diag = summarize(sim, BASE_SEED + 3000 + i)
        # Per-run counts and the pooled distribution of thresholds at admission.
        ty, srr, ro, adm = sim["types"], sim["sr"], sim["run_of"], sim["admitted"]
        A = np.bincount(ro[adm], minlength=N_RUNS)
        F = np.bincount(ro[adm & ((ty == NOSKILL) | (ty == NEG))], minlength=N_RUNS)
        cnt = {}
        for s in (2.0, 1.5):
            is_s = (ty == SKILLED) & (srr == s)
            cnt[s] = (np.bincount(ro[is_s], minlength=N_RUNS), np.bincount(ro[is_s & adm], minlength=N_RUNS))
        for r in range(N_RUNS):
            run_rows.append((p, r, int(A[r]), int(F[r]), int(cnt[2.0][0][r]), int(cnt[2.0][1][r]),
                             int(cnt[1.5][0][r]), int(cnt[1.5][1][r])))
        ths = np.array([th for _, th in sim["thr_records"]])
        vals, counts = np.unique(np.round(ths, 4), return_counts=True)
        order = np.argsort(-vals)
        cum = 0
        for v, c in zip(vals[order], counts[order]):
            cum += c
            thr_rows.append((p, v, int(c), c / len(ths), cum / len(ths)))
        for metric in ("power_sr2.0_3y", "power_sr1.5_3y", "threshold_at_admission_median",
                       "fdr_formal", "p_no_admission_3y"):
            v, se = res[metric]
            prim.append(("R1", cell, metric, v, se, seed))
        for metric, (v, se, n) in alt.items():
            tag = "SENS-R1-A per-run mean among runs with such agents" if metric.startswith("power") \
                else "SENS-R1-A mean of per-run medians"
            sens.append(("R1", f"{cell} [{tag}; n={n}]", metric, v, se, seed))
        for metric, (v, se) in diag.items():
            diags.append(("R1", cell, metric, v, se, seed))
        print(f"done primary p={p} seed={seed} admissions/run={diag['admissions_per_run_mean'][0]:.2f} "
              f"cpu={time.process_time() - t0:.1f}s", flush=True)

        # SENS-R1-B: same procedure without the failure test and the loss budget.
        seed_b = BASE_SEED + 2000 + i
        sim_b = simulate(p, seed_b, lifecycle=False)
        res_b, _, diag_b = summarize(sim_b, BASE_SEED + 4000 + i)
        for metric, (v, se) in res_b.items():
            sens.append(("R1", f"{cell} [SENS-R1-B no failure test, no loss budget]", metric, v, se, seed_b))
        sens.append(("R1", f"{cell} [SENS-R1-B no failure test, no loss budget]", "admissions_per_run_mean",
                     diag_b["admissions_per_run_mean"][0], diag_b["admissions_per_run_mean"][1], seed_b))
        print(f"done SENS-R1-B p={p} seed={seed_b} cpu={time.process_time() - t0:.1f}s", flush=True)

    for name, rows in (("r1_primary.csv", prim), ("r1_sensitivity.csv", sens), ("r1_diagnostics.csv", diags)):
        with open(f"{out_dir}/{name}", "w", newline="") as fh:
            wr = csv.writer(fh)
            wr.writerow(header)
            for row in rows:
                wr.writerow(row[:3] + (f"{row[3]:.6f}", f"{row[4]:.6f}", row[5]))
    with open(f"{out_dir}/r1_runs.csv", "w", newline="") as fh:
        wr = csv.writer(fh)
        wr.writerow(("p", "run", "admissions", "formal_null_admissions", "n_sr2", "admitted_sr2",
                     "n_sr1.5", "admitted_sr1.5"))
        wr.writerows(run_rows)
    with open(f"{out_dir}/r1_threshold_distribution.csv", "w", newline="") as fh:
        wr = csv.writer(fh)
        wr.writerow(("p", "threshold", "admissions", "share", "cumulative_share_from_top"))
        for row in thr_rows:
            wr.writerow((row[0], f"{row[1]:.4f}", row[2], f"{row[3]:.4f}", f"{row[4]:.4f}"))
    print(f"total cpu {time.process_time() - t0:.1f}s")


if __name__ == "__main__":
    main(sys.argv[1])
