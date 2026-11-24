"""R2: loss-bound normalization and observation period (prereg section 4).

Writes outputs/r2_daily_running.csv, r2_daily_mixture.csv, r2_weekly.csv,
r2_medians_10y.csv, r2_breach_analytic.csv and r2_validity.txt.
Seeds: numpy default_rng([20261118, 2, experiment, cell...]) per cell.
Run: python3 -I r2_run.py   (from the code directory; about 10 minutes on 4 cores)
"""
import csv, math, os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from eproc import daily_paths, first_passage_running, first_passage_mixture, to_weekly

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "outputs")
THR = [20, 200, 500, 1000, 2000, 5000, 10000]
SRS = [-0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 3.0]
U_LIST = [1.0, 0.85, 0.7, 0.5, 0.25]
C_LIST = [3.0, 4.0, 6.0, 8.0, 10.0]
TAILS = ["normal", "t4", "t3", "volregime"]
DAYS = 756
HORIZONS_Y = [1.0, 1.5, 2.0, 3.0]


def bound_cases():
    """Distinct bounds B in own risk units, with the normalization each represents."""
    cases = []
    for u in U_LIST:
        cases.append(("N1", 10.0 / u, u, None))
    for c in C_LIST:
        cases.append(("N2", c, None, c))
    return cases


def shares_by_horizon(first, steps_per_year):
    rows = []
    P = first.shape[0]
    for hy in HORIZONS_Y:
        lim = int(round(hy * steps_per_year))
        for i, thr in enumerate(THR):
            s = float(((first[:, i] >= 0) & (first[:, i] < lim)).mean())
            rows.append((hy, thr, s, math.sqrt(max(s * (1 - s), 1e-12) / P)))
    return rows


def cell_daily(args):
    exp, norm, B, u, c, tails, sr, P, mode, code = args
    rng = np.random.default_rng([20261118, 2, exp, code])
    x = daily_paths(rng, P, DAYS, sr, tails="normal" if tails == "volregime" else tails,
                    vol_regime=(tails == "volregime"))
    if mode == "running":
        first, breach = first_passage_running(x, B, THR)
    else:
        first, breach = first_passage_mixture(x, B, THR)
    br = float((breach >= 0).mean())
    return [(norm, round(B, 4), u, c, tails, sr, mode, hy, thr, s, se, br, P, f"[20261118,2,{exp},{code}]")
            for hy, thr, s, se in shares_by_horizon(first, 252)]


def cell_weekly(args):
    prior, Bw, tails, sr, P, code = args
    rng = np.random.default_rng([20261118, 2, 3, code])
    x = daily_paths(rng, P, DAYS, sr, tails=tails)
    xw = to_weekly(x)
    first, breach = first_passage_running(xw, Bw, THR, prior_n=prior)
    br = float((breach >= 0).mean())
    out = []
    for hy, thr, s, se in shares_by_horizon(first, 252 / 5):
        out.append((prior, Bw, tails, sr, hy, thr, s, se, br, P, f"[20261118,2,3,{code}]"))
    return out


def cell_median(args):
    B, label, sr, P, code = args
    rng = np.random.default_rng([20261118, 2, 4, code])
    x = daily_paths(rng, P, 2520, sr)
    first, _ = first_passage_running(x, B, THR)
    out = []
    for i, thr in enumerate(THR):
        t = np.where(first[:, i] >= 0, first[:, i], 10**9)
        med = float(np.median(t))
        out.append((label, round(B, 4), sr, thr, "over 10" if med >= 2520 else round(med / 252, 2),
                    float((first[:, i] >= 0).mean()), P, f"[20261118,2,4,{code}]"))
    return out


def t_cdf(t, nu):
    if nu == 4:
        a = t * t / 4.0
        return 0.5 + 0.375 * (t / math.sqrt(1 + a)) * (1 - a / (3 * (1 + a)))
    if nu == 3:
        s = t / math.sqrt(3.0)
        return 0.5 + (s / (1 + s * s) + math.atan(s)) / math.pi
    raise ValueError(nu)


def normal_cdf(z):
    return 0.5 * math.erfc(-z / math.sqrt(2.0))


def main():
    os.makedirs(OUT, exist_ok=True)
    jobs, code = [], 0
    for norm, B, u, c in bound_cases():
        for tails in TAILS:
            for sr in SRS:
                code += 1
                jobs.append((1, norm, B, u, c, tails, sr, 20000, "running", code))
    mix_jobs = []
    for u in U_LIST:
        for tails in ("normal", "t4"):
            for sr in SRS:
                code += 1
                mix_jobs.append((5, "N3", 10.0 / u, u, 10.0 if u == 1.0 else None, tails, sr, 10000, "mixture", code))
    wk_jobs = []
    for prior in (20.0, 4.0):
        for Bw in (3.0, 4.0, 6.0, 10.0, 20.0):
            for tails in ("normal", "t4"):
                for sr in SRS:
                    code += 1
                    wk_jobs.append((prior, Bw, tails, sr, 20000, code))
    med_jobs = []
    for B, label in ((10.0, "N1 u=1 (= N2 c=10)"), (20.0, "N1 u=0.5"), (4.0, "N2 c=4")):
        for sr in (1.0, 1.5, 2.0, 3.0):
            code += 1
            med_jobs.append((B, label, sr, 10000, code))
    with Pool(4) as pool:
        daily = [r for rows in pool.map(cell_daily, jobs + mix_jobs) for r in rows]
        weekly = [r for rows in pool.map(cell_weekly, wk_jobs) for r in rows]
        meds = [r for rows in pool.map(cell_median, med_jobs) for r in rows]
    hdr = ["normalization", "B_own_units", "u", "c", "tails", "sr", "bet", "horizon_years",
           "threshold", "share_qualified", "se", "breach_rate_3y", "paths", "seed"]
    with open(os.path.join(OUT, "r2_daily_running.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(hdr); w.writerows([r for r in daily if r[6] == "running"])
    with open(os.path.join(OUT, "r2_daily_mixture.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(hdr); w.writerows([r for r in daily if r[6] == "mixture"])
    with open(os.path.join(OUT, "r2_weekly.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["prior_pseudo_obs", "B_weekly_units", "tails", "sr", "horizon_years", "threshold",
                    "share_qualified", "se", "breach_rate_3y", "paths", "seed"])
        w.writerows(weekly)
    with open(os.path.join(OUT, "r2_medians_10y.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["case", "B_own_units", "sr", "threshold", "median_years", "share_within_10y", "paths", "seed"])
        w.writerows(meds)
    # Analytic breach probabilities for compliant agents with iid innovations (4.3, 4.5).
    with open(os.path.join(OUT, "r2_breach_analytic.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["tails", "B_own_units", "sr", "p_breach_per_day", "p_breach_3y", "p_breach_10y"])
        for tails in ("normal", "t4", "t3"):
            for B in sorted({round(b, 4) for _, b, _, _ in bound_cases()}):
                for sr in (0.0, 1.0, 2.0):
                    mu = sr / math.sqrt(252)
                    if tails == "normal":
                        q = normal_cdf(-B - mu)
                    else:
                        nu = 4 if tails == "t4" else 3
                        q = t_cdf((-B - mu) * math.sqrt(nu / (nu - 2.0)), nu)
                    w.writerow([tails, B, sr, q, 1 - (1 - q) ** 756, 1 - (1 - q) ** 2520])
    # Validity: false qualification of SR <= 0 agents must stay at or below 1/T (prereg 4.5).
    lines, worst = [], 0.0
    for r in daily:
        norm, B, u, c, tails, sr, mode, hy, thr, s, se, br, P, seed = r
        if sr <= 0 and hy == 3.0:
            excess = s - 1.0 / thr
            worst = max(worst, excess / max(se, 1e-9))
            if s > 1.0 / thr + 3 * se:
                lines.append(f"EXCEEDS: {norm} B={B} {tails} {mode} SR {sr} T={thr}: {s:.4%} vs bound {1/thr:.4%}")
    with open(os.path.join(OUT, "r2_validity.txt"), "w") as f:
        f.write("Validity check: SR -0.5 and 0, 3 years, every daily cell.\n")
        f.write(f"Largest standardized excess over 1/T: {worst:.2f} SE\n")
        f.write("\n".join(lines) if lines else "No cell exceeds 1/T by more than 3 standard errors.\n")
    print("R2 done:", len(daily), "daily rows,", len(weekly), "weekly rows,", len(meds), "median rows")


if __name__ == "__main__":
    main()
