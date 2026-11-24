"""Trade-off curves (prereg 3.6 and 4.5) as dependency-free SVG, plus the CSV each is drawn from.

Every curve is computed from the output CSVs, never typed. Writes curves/*.svg and curves/*.csv.
Run: python3 -I curves.py   (after r2_run.py and r1_run.py)
"""
import csv, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
OUT, CUR = os.path.join(HERE, "..", "outputs"), os.path.join(HERE, "..", "curves")
GREYS = ["#2a6fdb", "#555555", "#888888", "#aaaaaa", "#c46b00", "#3a8f3a", "#8a3fb5", "#b03030"]


def load(name):
    p = os.path.join(OUT, name)
    return list(csv.DictReader(open(p))) if os.path.exists(p) else []


def chart(name, title, subtitle, xlabel, ylabel, series, xticks, yticks, xlog=False, ylog=False, xfmt=str, yfmt=str):
    """series: list of (label, [(x, y), ...]). Writes the SVG and the CSV it is drawn from."""
    W, H, L, R, T, Bm = 820, 460, 70, 250, 70, 380
    xs = [math.log10(v) if xlog else v for v in xticks]; ys = [math.log10(v) if ylog else v for v in yticks]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    X = lambda v: L + ((math.log10(v) if xlog else v) - x0) / (x1 - x0) * (W - L - R)
    Y = lambda v: Bm - ((math.log10(max(v, yticks[0])) if ylog else v) - y0) / (y1 - y0) * (Bm - T)
    s = [f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {W} {H+30}' font-family='sans-serif' font-size='12'>",
         f"<rect width='{W}' height='{H+30}' fill='white'/>",
         f"<text x='20' y='26' font-size='15'>{title}</text>", f"<text x='20' y='46' fill='#555'>{subtitle}</text>"]
    for t in yticks:
        s.append(f"<line x1='{L}' x2='{W-R}' y1='{Y(t):.1f}' y2='{Y(t):.1f}' stroke='#ddd'/>")
        s.append(f"<text x='{L-6}' y='{Y(t)+4:.1f}' text-anchor='end' fill='#555'>{yfmt(t)}</text>")
    for t in xticks:
        s.append(f"<text x='{X(t):.1f}' y='{Bm+18}' text-anchor='middle' fill='#555'>{xfmt(t)}</text>")
    s.append(f"<text x='{(L+W-R)/2:.0f}' y='{Bm+42}' text-anchor='middle' fill='#555'>{xlabel}</text>")
    s.append(f"<text x='16' y='{(T+Bm)/2:.0f}' fill='#555' transform='rotate(-90 16 {(T+Bm)/2:.0f})' text-anchor='middle'>{ylabel}</text>")
    rows = []
    for i, (lab, pts) in enumerate(series):
        c = GREYS[i % len(GREYS)]
        d = " L ".join(f"{X(x):.1f} {Y(y):.1f}" for x, y in pts)
        s.append(f"<path d='M {d}' fill='none' stroke='{c}' stroke-width='{2.5 if i == 0 else 1.6}'/>")
        for x, y in pts:
            s.append(f"<circle cx='{X(x):.1f}' cy='{Y(y):.1f}' r='3' fill='{c}'/>")
            rows.append((lab, x, y))
        s.append(f"<line x1='{W-R+14}' x2='{W-R+34}' y1='{T+10+i*18}' y2='{T+10+i*18}' stroke='{c}' stroke-width='2.5'/>")
        s.append(f"<text x='{W-R+40}' y='{T+14+i*18}'>{lab}</text>")
    s.append("</svg>")
    os.makedirs(CUR, exist_ok=True)
    open(os.path.join(CUR, name + ".svg"), "w").write("\n".join(s))
    with open(os.path.join(CUR, name + ".csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["series", xlabel, ylabel]); w.writerows(rows)


pct = lambda v: f"{round(100*v)}%"


def r2_curves():
    run = load("r2_daily_running.csv")
    if not run:
        return
    get = lambda norm, B, tails, sr, h, t: float(next(r["share_qualified"] for r in run if r["normalization"] == norm and abs(float(r["B_own_units"]) - B) < 1e-3 and r["tails"] == tails and float(r["sr"]) == sr and float(r["horizon_years"]) == h and int(r["threshold"]) == t))
    br = lambda norm, B, tails, sr: float(next(r["breach_rate_3y"] for r in run if r["normalization"] == norm and abs(float(r["B_own_units"]) - B) < 1e-3 and r["tails"] == tails and float(r["sr"]) == sr))
    us = [1.0, 0.85, 0.7, 0.5, 0.25]
    for sr in (2.0, 1.5):
        for t in (200, 1000):
            series = [("Current rule (B = 10/u)", [(u, get("N1", 10 / u, "normal", sr, 3.0, t)) for u in us])]
            for c in (4.0, 6.0, 8.0):
                series.append((f"Own-volatility bound c = {int(c)}", [(u, get("N2", c, "normal", sr, 3.0, t)) for u in us]))
            chart(f"C6_qualification_vs_risk_use_sr{sr}_T{t}", f"C6. Qualification within 3 years against risk use (SR {sr}, threshold {t})",
                  "Normal returns, 20,000 paths per point", "Risk use u", "Share qualifying", series,
                  us[::-1], [0, 0.2, 0.4, 0.6], xfmt=pct, yfmt=pct)
    cs = [3.0, 4.0, 6.0, 8.0, 10.0]
    series = [(f"Qualifying, {tl}", [(c, get("N2", c, tl, 2.0, 3.0, 1000)) for c in cs]) for tl in ("t4", "normal", "t3", "volregime")]
    series += [(f"Forfeited, {tl}", [(c, br("N2", c, tl, 2.0)) for c in cs]) for tl in ("t4", "t3", "volregime")]
    chart("C7_bound_tradeoff", "C7. Own-volatility bound: qualification against forfeiture (SR 2.0, threshold 1,000, 3 years)",
          "Share qualifying and share whose evidence a breach forfeits, 20,000 paths per point", "Bound c (own daily risk units)",
          "Share", series, cs, [0, 0.25, 0.5, 0.75, 1.0], xfmt=lambda v: f"{v:g}", yfmt=pct)
    wk = load("r2_weekly.csv")
    gw = lambda prior, bw, h, t: float(next(r["share_qualified"] for r in wk if float(r["prior_pseudo_obs"]) == prior and float(r["B_weekly_units"]) == bw and r["tails"] == "normal" and float(r["sr"]) == 2.0 and float(r["horizon_years"]) == h and int(r["threshold"]) == t))
    hs = [1.0, 1.5, 2.0, 3.0]
    for t in (200, 1000):
        series = [("Daily, own-volatility c = 4", [(h, get("N2", 4.0, "normal", 2.0, h, t)) for h in hs]),
                  ("Daily, current rule, full use", [(h, get("N1", 10.0, "normal", 2.0, h, t)) for h in hs]),
                  ("Weekly, prior 4, bound 4", [(h, gw(4.0, 4.0, h, t)) for h in hs]),
                  ("Weekly, as specified", [(h, gw(20.0, 10.0, h, t)) for h in hs])]
        chart(f"C8_qualification_by_horizon_T{t}", f"C8. Qualification by horizon, daily against weekly (SR 2.0, threshold {t})",
              "Normal returns, 20,000 paths per point", "Horizon (years)", "Share qualifying", series, hs, [0, 0.2, 0.4, 0.6],
              xfmt=lambda v: f"{v:g}", yfmt=pct)


def r1_curves():
    r1 = load("r1_results.csv")
    if not r1:
        return
    P = [0.005, 0.01, 0.02, 0.05, 0.10, 0.15]
    def val(variant, N, p, proc, metric):
        for r in r1:
            if r["variant"] == variant and int(r["N"]) == N and abs(float(r["prevalence"]) - p) < 1e-9 and r["procedure"] == proc and r["metric"] == metric:
                return float(r["value"])
        return float("nan")
    procs = [("e-LOND spread (default)", "elond_spread"), ("Online e-BH", "online_ebh"), ("Annual e-BH", "annual_ebh"),
             ("One look at 3 y, BY", "fixed3y_by"), ("One look at 3 y, BH", "fixed3y_bh"), ("e-LOND front-loaded", "elond_front"),
             ("Per-agent only", "per_agent")]
    for N in (200, 1000):
        for sr in (2.0, 1.5):
            series = [(lab, [(p, val("base", N, p, pr, f"power_sr{sr}_3.0y")) for p in P]) for lab, pr in procs]
            chart(f"C1_power_sr{sr}_N{N}", f"C1. Power at SR {sr} within 3 years against prevalence (N = {N})",
                  "Single cohort, document's type mix", "Skilled share (log scale)", "Share of skilled agents qualified",
                  series, P, [0, 0.25, 0.5, 0.75, 1.0], xlog=True, xfmt=lambda v: f"{100*v:g}%", yfmt=pct)
        for metric, lab2, nm in (("fdr_formal", "Realized formal FDR", "C2_fdr_formal"), ("econ_false_share", "Economic false-qualification share", "C2_econ_false")):
            series = [(lab, [(p, val("base", N, p, pr, metric)) for p in P]) for lab, pr in procs]
            chart(f"{nm}_N{N}", f"{nm[:2]}. {lab2} against prevalence (N = {N})", "Mean over runs; FDR target 10%",
                  "Skilled share (log scale)", lab2, series, P, [0, 0.1, 0.2, 0.4, 0.6], xlog=True, xfmt=lambda v: f"{100*v:g}%", yfmt=pct)
    series = [(f"N = {N}", [(p, val("base", N, p, "elond_spread", "p_no_admission_first_3y")) for p in P]) for N in (50, 200, 1000, 5000)]
    chart("C3_no_admission", "C3. Chance of no admission within 3 years (e-LOND default)", "Single cohort", "Skilled share (log scale)",
          "Share of runs with no admission", series, P, [0, 0.25, 0.5, 0.75, 1.0], xlog=True, xfmt=lambda v: f"{100*v:g}%", yfmt=pct)
    series = [(f"N = {N}", [(p, val("base", N, p, "elond_spread", "threshold_at_admission_median")) for p in P]) for N in (50, 200, 1000, 5000)]
    chart("C4_binding_threshold", "C4. Median threshold at admission (e-LOND default)", "Single cohort", "Skilled share (log scale)",
          "Median threshold (log scale)", series, P, [20, 100, 1000, 10000, 100000], xlog=True, ylog=True,
          xfmt=lambda v: f"{100*v:g}%", yfmt=lambda v: f"{v:,}")
    for N in (200, 1000):
        series = [(lab, [(p, val(var, N, p, "elond_spread", "power_sr2.0_3.0y")) for p in P]) for lab, var in
                  (("Base", "base"), ("Re-pins every 18 months", "RP18"), ("Paper segments as hypotheses", "PS1"),
                   ("Fewer high-SR agents", "skewed"), ("Continuous arrivals", "continuous"))]
        chart(f"C5_variants_N{N}", f"C5. Power at SR 2.0 within 3 years under hypothesis-structure variants (N = {N})", "e-LOND default",
              "Skilled share (log scale)", "Share of SR-2.0 agents qualified", series, P, [0, 0.25, 0.5, 0.75], xlog=True,
              xfmt=lambda v: f"{100*v:g}%", yfmt=pct)


if __name__ == "__main__":
    r2_curves(); r1_curves()
    print("curves written:", sorted(f for f in os.listdir(CUR) if f.endswith(".svg")))
