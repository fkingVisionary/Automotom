"""R1: admission thresholds, power and false discoveries (prereg section 3).

Every procedure is evaluated on the same simulated e-process paths (common random
numbers), so procedure comparisons within a cell are paired.
Writes outputs/r1_results.csv (long format: cell, procedure, metric, value, se).
Run: python3 -I r1_run.py [quick]   (from the code directory)
"""
import csv, math, os, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from eproc import bets, B_U, B_L

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "outputs")
ALPHA, FLOOR = 0.10, 20.0
B, G = 10.0, 10.0
CAP_Q, CAP_F = 0.9 / B, 0.9 / G
BUDGET_DAYS, LOSS_BUDGET = 756, 0.15 / (0.16 / math.sqrt(252))
SQ = math.sqrt(252)
TYPES = ["skilled", "noskill", "negative", "tail_visible", "tail_hidden", "decaying", "beta", "smoothed", "costheavy"]
PARTS = [None, 58, 10, 5, 2, 4, 3, 2, 1]
FORMAL = np.array([0, 1, 1, 0, 0, 0, 0, 0, 0], dtype=bool)
ECON = np.array([0, 1, 1, 1, 1, 0, 1, 1, 1], dtype=bool)
SR_LEVELS = np.array([0.5, 1.0, 1.5, 2.0])
SR_PROBS = {"uniform": [0.25] * 4, "skewed": [0.4, 0.3, 0.2, 0.1]}
CRISIS_P, CRISIS_LOSS = 1.0 / (4 * 252), (1.5 / SQ) * 1008
PROCS = ["elond_spread", "elond_spread_S1", "elond_front", "online_ebh", "per_agent",
         "annual_ebh", "fixed3y_ebh", "fixed3y_by", "fixed3y_bh"]


def gamma_front(j):
    """A.10's sequence; j is 1-based."""
    lj = np.log(np.maximum(j, 1).astype(float))
    return 0.0722 * np.log(np.maximum(j, 2).astype(float)) / (j * np.exp(np.sqrt(lj)))


def normal_sf(z):
    return 0.5 * np.vectorize(math.erfc)(z / math.sqrt(2.0))


def ebh_admit(E, n_plan, admitted):
    """Weighted e-BH with uniform weights 1/n_plan on rows of E (runs x hypotheses).

    E holds frozen values for admitted hypotheses and current values for eligible
    ones (0 otherwise). Returns the new admission mask (self-consistent set).
    """
    new = np.zeros_like(admitted)
    nz = (E > 0).sum(axis=1)
    lower = n_plan / (ALPHA * np.maximum(nz, 1))
    check = ((E >= lower[:, None]) & ~admitted).any(axis=1)
    for r in np.nonzero(check)[0]:
        e = np.sort(E[r][E[r] > 0])[::-1]
        k = np.arange(1, e.size + 1)
        ok = e >= n_plan / (ALPHA * k)
        if not ok.any():
            continue
        kstar = int(k[ok].max())
        thr = n_plan / (ALPHA * kstar)
        new[r] = (E[r] >= thr) & ~admitted[r]
    return new


def run_batch(cfg, Rb, seed_parts):
    rng = np.random.default_rng(seed_parts)
    N, p = cfg["N"], cfg["p"]
    cont = cfg["arrivals"] == "continuous"
    rp18, ps1 = cfg["rp"] == "RP18", cfg["ps"] == "PS1"
    if cfg.get("global_null"):
        types = np.ones((Rb, N), dtype=np.int64)
    else:
        probs = [p] + [(1 - p) * q / 85.0 for q in PARTS[1:]]
        types = rng.choice(9, size=(Rb, N), p=probs)
    srs = rng.choice(SR_LEVELS, size=(Rb, N), p=SR_PROBS[cfg["srdist"]])
    mu = np.zeros((Rb, N))
    mu = np.where(types == 0, srs / SQ, mu)
    mu = np.where(types == 2, -0.5 / SQ, mu)
    mu = np.where((types == 6) | (types == 8), 0.5 / SQ, mu)
    mu = np.where((types == 3) | (types == 4), 1.5 / SQ, mu)
    mu0_decay = 1.5 / SQ
    act = rng.integers(0, BUDGET_DAYS, size=(Rb, N)) if cont else np.zeros((Rb, N), dtype=np.int64)
    horizon = 2 * BUDGET_DAYS if cont else BUDGET_DAYS
    d0 = rng.integers(1, 379, size=(Rb, N))
    n_plan = N * (3 if rp18 else 1) + (N if ps1 else 0)
    # Hypothesis indices (0-based). Paper hypotheses (PS1) are registered first in a cohort,
    # and 60 days before activation (or at day 0) with continuous arrivals.
    next_idx = np.zeros(Rb, dtype=np.int64)
    hyp = np.full((Rb, N), -1, dtype=np.int64)

    def register(mask):
        nonlocal next_idx
        off = np.cumsum(mask, axis=1) - 1
        idx = next_idx[:, None] + off
        next_idx = next_idx + mask.sum(axis=1)
        return idx

    paper_day = np.maximum(act - 60, 0) if cont else np.full((Rb, N), -1)
    if ps1 and not cont:
        register(np.ones((Rb, N), dtype=bool))  # paper hypotheses take indices 0..N-1
    # Segment and agent state.
    S = np.zeros((Rb, N)); Q = np.zeros((Rb, N)); n = np.zeros((Rb, N)); K = np.ones((Rb, N))
    cum = np.zeros((Rb, N)); qforf = np.zeros((Rb, N), dtype=bool)
    Sf = np.zeros((Rb, N)); Qf = np.zeros((Rb, N)); nf = np.zeros((Rb, N)); Kf = np.ones((Rb, N))
    fforf = np.zeros((Rb, N), dtype=bool)
    tot = np.zeros((Rb, N)); xprev = np.zeros((Rb, N))
    retired = np.zeros((Rb, N), dtype=bool); ret_day = np.full((Rb, N), -1, dtype=np.int64)
    zsum = np.zeros((Rb, N)); zcnt = np.zeros((Rb, N))  # for the fixed-date z-tests
    adm = {pr: np.full((Rb, N), -1, dtype=np.int64) for pr in PROCS}
    froz = {pr: np.zeros((Rb, N)) for pr in ("online_ebh", "annual_ebh")}
    R = {pr: np.zeros(Rb, dtype=np.int64) for pr in ("elond_spread", "elond_spread_S1", "elond_front")}
    thr_log = {"elond_spread": [], "elond_front": []}
    t2_day = np.full((Rb, N), -1, dtype=np.int64)
    beyond_plan = 0
    for t in range(horizon):
        if ps1 and cont:
            m = paper_day == t
            if m.any():
                register(m)
        start = act == t
        repin = np.zeros((Rb, N), dtype=bool)
        if rp18:
            age = t - act
            repin = (age >= d0) & ((age - d0) % 378 == 0) & (age < BUDGET_DAYS) & ~retired
        newseg = start | repin
        if newseg.any():
            idx = register(newseg)
            hyp = np.where(newseg, idx, hyp)
            beyond_plan += int(((idx >= n_plan) & newseg).sum())
            for arr in (S, Q, n, cum, Sf, Qf, nf):
                arr[newseg] = 0.0
            K[newseg] = 1.0; Kf[newseg] = 1.0
            qforf[newseg] = False; fforf[newseg] = False
        active = (t >= act) & (t < act + BUDGET_DAYS) & ~retired
        eps = rng.standard_normal((Rb, N))
        mut = np.where(types == 5, mu0_decay * np.power(2.0, -(t - act) / 378.0), mu)
        x = mut + eps
        x = np.where(types == 7, 0.3 * xprev + math.sqrt(0.91) * eps, x)
        crisis = ((types == 3) | (types == 4)) & (rng.random((Rb, N)) < CRISIS_P)
        x = np.where(crisis, -CRISIS_LOSS, x)
        xprev = np.where(active, x, xprev)
        # Qualification e-process (2.2).
        upd = active & ~qforf
        lam = bets(S, Q, n, CAP_Q)
        y = np.minimum(x, B_U)
        K = np.where(upd, K * (1.0 + lam * y), K)
        br = upd & (x < -B)
        qforf |= br
        K = np.where(qforf, 0.0, K)
        S = np.where(active, S + y, S); Q = np.where(active, Q + y * y, Q)
        n = np.where(active, n + 1, n); cum = np.where(active, cum + x, cum)
        # Failure e-process (2.3).
        updf = active & ~fforf
        z = np.minimum(-x, B_L)
        lamf = bets(Sf, Qf, nf, CAP_F)
        Kf = np.where(updf, Kf * (1.0 + lamf * z), Kf)
        fforf |= updf & (x > G)
        Kf = np.where(fforf, 0.0, Kf)
        Sf = np.where(active, Sf + z, Sf); Qf = np.where(active, Qf + z * z, Qf); nf = np.where(active, nf + 1, nf)
        tot = np.where(active, tot + x, tot)
        zsum = np.where(active, zsum + x, zsum); zcnt = np.where(active, zcnt + 1, zcnt)
        # Retirement: loss budget or FAILED (procedure-independent).
        newly = active & ((tot <= -LOSS_BUDGET) | ((Kf >= FLOOR) & (cum < 0)))
        retired |= newly; ret_day = np.where(newly, t, ret_day)
        live = active & ~newly
        base = live & ~qforf & (K >= FLOOR) & (cum > 0)
        # Per-agent reference and tranche 2.
        a = adm["per_agent"]; adm["per_agent"] = np.where(base & (a < 0), t, a)
        t2_day = np.where(base & (K >= 100.0) & (t2_day < 0), t, t2_day)
        # e-LOND variants (sequential within a day, increasing index, re-checked after each admission).
        for pr in ("elond_spread", "elond_spread_S1", "elond_front"):
            j1 = hyp + 1
            if pr == "elond_front":
                gam = gamma_front(np.maximum(j1, 1))
            else:
                gam = np.where(hyp < n_plan, 1.0 / n_plan, 0.0)
            elig = base & (adm[pr] < 0) & (gam > 0)
            if pr == "elond_spread_S1":
                elig &= types != 3
            if not elig.any():
                continue
            while True:
                thr = 1.0 / (ALPHA * np.where(gam > 0, gam, np.inf) * (R[pr][:, None] + 1))
                cand = elig & (K >= thr)
                if not cand.any():
                    break
                rows = np.nonzero(cand.any(axis=1))[0]
                pick = np.argmin(np.where(cand[rows], hyp[rows], np.iinfo(np.int64).max), axis=1)
                adm[pr][rows, pick] = t
                elig[rows, pick] = False
                if pr in thr_log:
                    thr_log[pr].extend(np.maximum(FLOOR, thr[rows, pick]).tolist())
                R[pr][rows] += 1
        # Online e-BH, daily (3.3 item 3).
        a = adm["online_ebh"]
        E = np.where(a >= 0, froz["online_ebh"], np.where(base & (hyp < n_plan), K, 0.0))
        new = ebh_admit(E, n_plan, a >= 0)
        if new.any():
            adm["online_ebh"] = np.where(new, t, a); froz["online_ebh"] = np.where(new, K, froz["online_ebh"])
        # Annual e-BH review dates.
        if (t + 1) % 252 == 0:
            a = adm["annual_ebh"]
            E = np.where(a >= 0, froz["annual_ebh"], np.where(base & (hyp < n_plan), K, 0.0))
            new = ebh_admit(E, n_plan, a >= 0)
            if new.any():
                adm["annual_ebh"] = np.where(new, t, a); froz["annual_ebh"] = np.where(new, K, froz["annual_ebh"])
        retired |= (t == act + BUDGET_DAYS - 1)  # budget end
    # One review date at 3 years (cohort, RP0 and PS0 only): uses all observations so far.
    if not cont and not rp18 and not ps1:
        t = BUDGET_DAYS - 1
        E = np.where(~qforf & (cum > 0), K, 0.0)
        new = ebh_admit(E, N, np.zeros_like(E, dtype=bool))
        adm["fixed3y_ebh"] = np.where(new, t, -1)
        z = zsum / np.sqrt(np.maximum(zcnt, 1))
        pv = 0.5 * np.array([[math.erfc(v / math.sqrt(2.0)) for v in row] for row in z])
        for pr, c in (("fixed3y_by", sum(1.0 / i for i in range(1, N + 1))), ("fixed3y_bh", 1.0)):
            out = np.full((Rb, N), -1, dtype=np.int64)
            for r in range(Rb):
                order = np.argsort(pv[r]); ps = pv[r][order]
                ok = ps <= ALPHA * np.arange(1, N + 1) / (N * c)
                if ok.any():
                    kk = int(np.nonzero(ok)[0].max()) + 1
                    out[r, order[:kk]] = t
            adm[pr] = out
    return dict(types=types, srs=srs, act=act, adm=adm, thr_log=thr_log, t2_day=t2_day,
                ret_day=ret_day, horizon=horizon, beyond_plan=beyond_plan, cont=cont,
                fixed=(not cont and not rp18 and not ps1))


def summarize(cfg, batches):
    rows = []
    types = np.concatenate([b["types"] for b in batches]); srs = np.concatenate([b["srs"] for b in batches])
    act = np.concatenate([b["act"] for b in batches])
    runs = types.shape[0]
    procs = PROCS if batches[0]["fixed"] else [p for p in PROCS if not p.startswith("fixed3y")]
    for pr in procs:
        a = np.concatenate([b["adm"][pr] for b in batches])
        admitted = a >= 0
        nadm = admitted.sum(axis=1)
        within3 = admitted & (a < BUDGET_DAYS)
        rows.append((pr, "admissions_per_run", float(nadm.mean()), float(nadm.std() / math.sqrt(runs))))
        none3 = (within3.sum(axis=1) == 0)
        rows.append((pr, "p_no_admission_first_3y", float(none3.mean()), float(math.sqrt(none3.mean() * (1 - none3.mean()) / runs))))
        fdp = (admitted & FORMAL[types]).sum(axis=1) / np.maximum(nadm, 1)
        rows.append((pr, "fdr_formal", float(fdp.mean()), float(fdp.std() / math.sqrt(runs))))
        rows.append((pr, "fdp_formal_p90", float(np.quantile(fdp, 0.9)), float("nan")))
        econ = (admitted & ECON[types]).sum(axis=1) / np.maximum(nadm, 1)
        rows.append((pr, "econ_false_share", float(econ.mean()), float(econ.std() / math.sqrt(runs))))
        for sr in SR_LEVELS:
            pop = (types == 0) & (srs == sr)
            m = int(pop.sum())
            for hy in (1.0, 1.5, 2.0, 3.0):
                hit = admitted & (a - act < int(round(hy * 252)))
                s = float((hit & pop).sum() / max(m, 1))
                rows.append((pr, f"power_sr{sr}_{hy}y", s, float(math.sqrt(max(s * (1 - s), 1e-12) / max(m, 1)))))
        dec = types == 5
        s = float((within3 & dec).sum() / max(int(dec.sum()), 1))
        rows.append((pr, "decaying_admitted_3y", s, float("nan")))
        for ti, tn in enumerate(TYPES):
            rows.append((pr, f"share_of_admissions_{tn}", float((admitted & (types == ti)).sum() / max(int(nadm.sum()), 1)), float("nan")))
    for pr in ("elond_spread", "elond_front"):
        thr = np.array([v for b in batches for v in b["thr_log"][pr]])
        if thr.size:
            for q, nm in ((0.5, "median"), (0.1, "p10"), (0.9, "p90")):
                rows.append((pr, f"threshold_at_admission_{nm}", float(np.quantile(thr, q)), float("nan")))
    # Evidence-proportional tranches: capital-days by class (3.3 item 4).
    cap_econ = cap_all = 0.0
    for b in batches:
        t1 = b["adm"]["per_agent"]; t2 = b["t2_day"]; t3 = b["adm"]["elond_spread"]; hz = b["horizon"]
        end = np.where(t3 >= 0, hz, np.where(b["ret_day"] >= 0, b["ret_day"], hz))
        def span(s_, e_):
            return np.where(s_ >= 0, np.maximum(0, np.minimum(e_, hz) - s_), 0)
        e2 = np.where(t2 >= 0, t2, end); e3 = np.where(t3 >= 0, t3, end)
        cd = 0.25 * span(t1, np.minimum(e2, e3)) + 0.5 * span(t2, e3) + 1.0 * span(t3, hz)
        cap_all += float(cd.sum()); cap_econ += float((cd * ECON[b["types"]]).sum())
    rows.append(("tranches", "capital_days_share_econ_skill_less", cap_econ / max(cap_all, 1e-9), float("nan")))
    rows.append(("all", "hypotheses_beyond_plan", float(sum(b["beyond_plan"] for b in batches)), float("nan")))
    return rows


def cell_job(args):
    cid, cfg = args
    N = cfg["N"]
    runs = cfg["runs"]
    Rb = max(1, min(runs, 100000 // N))
    batches, k = [], 0
    while k * Rb < runs:
        rb = min(Rb, runs - k * Rb)
        batches.append(run_batch(cfg, rb, [20261118, 1, cid, k]))
        k += 1
    return cid, cfg, summarize(cfg, batches)


def grid(quick=False):
    cells = []
    runs_for = {50: 400, 200: 400, 1000: 200, 5000: 100}
    P_GRID = [0.005, 0.01, 0.02, 0.05, 0.10, 0.15]
    base = dict(arrivals="cohort", rp="RP0", ps="PS0", srdist="uniform")
    for N in (50, 200, 1000, 5000):
        for p in P_GRID:
            cells.append(dict(base, N=N, p=p, runs=runs_for[N], variant="base"))
    for N in (200, 1000):
        for p in P_GRID:
            cells.append(dict(base, N=N, p=p, rp="RP18", runs=runs_for[N], variant="RP18"))
            cells.append(dict(base, N=N, p=p, ps="PS1", runs=runs_for[N], variant="PS1"))
            cells.append(dict(base, N=N, p=p, srdist="skewed", runs=runs_for[N], variant="skewed"))
            cells.append(dict(base, N=N, p=p, arrivals="continuous", runs=runs_for[N], variant="continuous"))
        cells.append(dict(base, N=N, p=0.0, runs=runs_for[N], variant="global_null", global_null=True))
    if quick:
        cells = [c for c in cells if c["N"] == 200 and c["variant"] == "base" and c["p"] in (0.05, 0.15)]
        for c in cells:
            c["runs"] = 100
    return list(enumerate(cells, start=1))


def main():
    quick = len(sys.argv) > 1 and sys.argv[1] == "quick"
    os.makedirs(OUT, exist_ok=True)
    jobs = grid(quick)
    with Pool(4) as pool:
        results = pool.map(cell_job, jobs, chunksize=1)
    name = "r1_results_quick.csv" if quick else "r1_results.csv"
    with open(os.path.join(OUT, name), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["cell", "variant", "N", "prevalence", "arrivals", "repin", "paper", "sr_dist", "runs",
                    "procedure", "metric", "value", "se", "seed_base"])
        for cid, cfg, rows in sorted(results, key=lambda r: r[0]):
            for pr, metric, v, se in rows:
                w.writerow([cid, cfg["variant"], cfg["N"], cfg["p"], cfg["arrivals"], cfg["rp"], cfg["ps"],
                            cfg["srdist"], cfg["runs"], pr, metric, v, se, f"[20261118,1,{cid},batch]"])
    print("R1 done:", len(results), "cells ->", name)


if __name__ == "__main__":
    main()
