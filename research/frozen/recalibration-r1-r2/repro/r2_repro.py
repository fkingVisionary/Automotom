#!/usr/bin/env python3
"""Independent reproduction of the R2 subset (pre-registration section 5).

Written from prereg/PREREGISTRATION.md alone. Interpretations are listed in
REPRO_NOTES.md (identifiers I-R2-xx); the primary results follow them.
Secondary sensitivity variants (declared before any comparison) are written to
r2_sensitivity.csv and are not the reproduction's headline numbers.

Run: python3 -I r2_repro.py <output_dir>
"""
import csv
import math
import sys
import time

import numpy as np

TD = 252                      # trading days per year (2.1)
H3_DAYS = 3 * TD              # 756: the 3-year horizon in days
B_U = 4.0                     # upper clip b_u (2.2)
H_Q = 0.0                     # null boundary h_q (2.2)
PRIOR = 20.0                  # pseudo-observations for mean and variance (2.2)
VAR_FLOOR = 0.25              # variance floor (2.2)
CAP_NUM = 0.9                 # cap = 0.9 / (B + h_q)
N_PATHS = 20_000              # 4.5
THRESHOLDS = (200.0, 1000.0)  # subset of 4.1
SRS = (0.0, 1.5, 2.0)         # subset of 4.1
BASE_SEED = 777               # deliberately not 20261118
CHUNK = 2_000
# Sensitivity only: the 2.4 loss budget, 15% of the initial allocation in daily
# budget risk units at full risk use (14.88), i.e. 14.88 / u in own risk units.
LOSS_BUDGET_BUDGET_UNITS = 0.15 * math.sqrt(TD) / 0.16


def bet(S, Q, n, cap, prior=PRIOR):
    """Predictable plug-in bet of 2.2 from past sums S, Q and past count n."""
    m = S / (n + prior)
    v = np.maximum(VAR_FLOOR, (Q + prior) / (n + prior) - m * m)
    return np.clip(m / v, 0.0, cap)


def first_true(mask, default):
    """Index of the first True along axis 1; `default` where there is none."""
    has = mask.any(axis=1)
    return np.where(has, mask.argmax(axis=1), default)


def e_process(x, B, prior=PRIOR):
    """Qualification e-process of 2.2 on observations x (paths, periods).

    Returns log K, the mask of periods before the first breach (K is 0 from the
    breach period on), the cumulative P&L and the first breach index.
    """
    n_per = x.shape[1]
    cap = CAP_NUM / (B + H_Q)
    y = np.minimum(x, B_U) - H_Q
    S_past = np.zeros_like(y)
    Q_past = np.zeros_like(y)
    np.cumsum(y[:, :-1], axis=1, out=S_past[:, 1:])
    np.cumsum((y * y)[:, :-1], axis=1, out=Q_past[:, 1:])
    n_past = np.arange(n_per, dtype=float)[None, :]
    lam = bet(S_past, Q_past, n_past, cap, prior)
    fb = first_true(x < -B, n_per)
    alive = np.arange(n_per)[None, :] < fb[:, None]
    # Wherever alive, x >= -B, so 1 + lam*y >= 1 - 0.9 = 0.1 > 0.
    factor = np.where(alive, 1.0 + lam * y, 1.0)
    logK = np.cumsum(np.log(factor), axis=1)
    pnl = np.cumsum(x, axis=1)
    return logK, alive, pnl, fb


def binom_se(p, n):
    return math.sqrt(max(p * (1.0 - p), 0.0) / n)


def daily_cell(sr, B, u, seed):
    """One path set: N_PATHS daily paths of 3 years at true SR, bound B."""
    rng = np.random.default_rng(seed)
    mu = sr / math.sqrt(TD)
    loss_own = LOSS_BUDGET_BUDGET_UNITS / u
    idx = np.arange(H3_DAYS)[None, :]
    out = {
        "qual": {T: 0 for T in THRESHOLDS},
        "breach": 0,
        # sensitivities
        "qual_lb": {T: 0 for T in THRESHOLDS},
        "breach_lb": 0,
        "breach_preq": {T: 0 for T in THRESHOLDS},
    }
    for start in range(0, N_PATHS, CHUNK):
        nb = min(CHUNK, N_PATHS - start)
        x = mu + rng.standard_normal((nb, H3_DAYS))
        logK, alive, pnl, fb = e_process(x, B)
        ok = alive & (pnl > 0.0)
        lb = first_true(pnl <= -loss_own, H3_DAYS)
        before_lb = idx < lb[:, None]
        out["breach"] += int((fb < H3_DAYS).sum())
        out["breach_lb"] += int(((fb < H3_DAYS) & (fb <= lb)).sum())
        for T in THRESHOLDS:
            q = ok & (logK >= math.log(T))
            fq = first_true(q, H3_DAYS)
            out["qual"][T] += int((fq < H3_DAYS).sum())
            out["qual_lb"][T] += int((first_true(q & before_lb, H3_DAYS) < H3_DAYS).sum())
            out["breach_preq"][T] += int(((fb < H3_DAYS) & (fb < fq)).sum())
    return out


def weekly_cell(sr, B, seed, weeks_list=(151, 152, 156)):
    """P-W1: weekly unscaled observations, prior of 20 weeks, bound B per period."""
    rng = np.random.default_rng(seed)
    mu = sr / math.sqrt(TD)
    max_weeks = max(weeks_list)
    res = {w: {"qual": 0, "breach": 0} for w in weeks_list}
    for start in range(0, N_PATHS, CHUNK):
        nb = min(CHUNK, N_PATHS - start)
        xd = mu + rng.standard_normal((nb, 5 * max_weeks))
        xw = xd.reshape(nb, max_weeks, 5).sum(axis=2) / math.sqrt(5.0)
        logK, alive, pnl, fb = e_process(xw, B, prior=20.0)
        q = alive & (pnl > 0.0) & (logK >= math.log(200.0))
        fq = first_true(q, max_weeks)
        for w in weeks_list:
            res[w]["qual"] += int((fq < w).sum())
            res[w]["breach"] += int((fb < w).sum())
    return res


def main(out_dir):
    t0 = time.process_time()
    rows = []
    sens = []
    # Seed offsets: one path set per (normalization, u, SR); both thresholds
    # and the breach rate are evaluated on the same paths.
    cells = []
    offset = 0
    for norm, u in (("N1", 1.0), ("N1", 0.5), ("N2c4", 1.0), ("N2c4", 0.5)):
        for sr in SRS:
            offset += 1
            B = 10.0 / u if norm == "N1" else 4.0
            cells.append((norm, u, sr, B, BASE_SEED + offset))
    for norm, u, sr, B, seed in cells:
        r = daily_cell(sr, B, u, seed)
        label_norm = "N1" if norm == "N1" else "N2 c=4"
        base = f"{label_norm} u={u} (B={B:g}) SR={sr} daily normal"
        for T in THRESHOLDS:
            p = r["qual"][T] / N_PATHS
            rows.append(("R2", f"{base} T={T:g}", "share_qualifying_3y", p, binom_se(p, N_PATHS), seed))
            p = r["qual_lb"][T] / N_PATHS
            sens.append(("R2", f"{base} T={T:g} [SENS-R2-A loss budget 14.88/u]", "share_qualifying_3y", p, binom_se(p, N_PATHS), seed))
            p = r["breach_preq"][T] / N_PATHS
            sens.append(("R2", f"{base} T={T:g} [SENS-R2-B breach only before qualification]", "breach_rate_3y", p, binom_se(p, N_PATHS), seed))
        p = r["breach"] / N_PATHS
        rows.append(("R2", base, "breach_rate_3y", p, binom_se(p, N_PATHS), seed))
        p = r["breach_lb"] / N_PATHS
        sens.append(("R2", f"{base} [SENS-R2-A loss budget 14.88/u]", "breach_rate_3y", p, binom_se(p, N_PATHS), seed))
        print(f"done {base} seed={seed} cpu={time.process_time() - t0:.1f}s", flush=True)

    offset += 1
    seed = BASE_SEED + offset
    w = weekly_cell(2.0, 10.0, seed)
    base = "P-W1 weekly unscaled prior=20 u=1.0 (B=10 per week) SR=2.0 normal"
    for weeks, tag in ((151, None), (152, "SENS-R2-C 152 weeks"), (156, "SENS-R2-C 156 weeks = 52/yr")):
        pq = w[weeks]["qual"] / N_PATHS
        pb = w[weeks]["breach"] / N_PATHS
        if tag is None:
            rows.append(("R2", f"{base} T=200 (151 weeks)", "share_qualifying_3y", pq, binom_se(pq, N_PATHS), seed))
            rows.append(("R2", f"{base} (151 weeks)", "breach_rate_3y", pb, binom_se(pb, N_PATHS), seed))
        else:
            sens.append(("R2", f"{base} T=200 [{tag}]", "share_qualifying_3y", pq, binom_se(pq, N_PATHS), seed))
            sens.append(("R2", f"{base} [{tag}]", "breach_rate_3y", pb, binom_se(pb, N_PATHS), seed))
    print(f"done {base} seed={seed} cpu={time.process_time() - t0:.1f}s", flush=True)

    header = ("workstream", "cell", "metric", "value", "se", "seed")
    with open(f"{out_dir}/r2_primary.csv", "w", newline="") as fh:
        wr = csv.writer(fh)
        wr.writerow(header)
        for row in rows:
            wr.writerow(row[:3] + (f"{row[3]:.6f}", f"{row[4]:.6f}", row[5]))
    with open(f"{out_dir}/r2_sensitivity.csv", "w", newline="") as fh:
        wr = csv.writer(fh)
        wr.writerow(header)
        for row in sens:
            wr.writerow(row[:3] + (f"{row[3]:.6f}", f"{row[4]:.6f}", row[5]))
    print(f"total cpu {time.process_time() - t0:.1f}s")


if __name__ == "__main__":
    main(sys.argv[1])
