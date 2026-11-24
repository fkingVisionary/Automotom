"""Summarize R1 outputs into the tables used in the report (outputs/r1_summary.txt)."""
import csv, os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "outputs")
rows = list(csv.DictReader(open(os.path.join(OUT, "r1_results.csv"))))
V = {(r["variant"], int(r["N"]), round(float(r["prevalence"]), 4), r["procedure"], r["metric"]): (float(r["value"]), r["se"]) for r in rows}
P = [0.005, 0.01, 0.02, 0.05, 0.1, 0.15]


def g(var, N, p, proc, m):
    v = V.get((var, N, round(p, 4), proc, m))
    return float("nan") if v is None else v[0]


def f(v, kind="pct"):
    if v != v:
        return "   n/a"
    return f"{100*v:5.1f}%" if kind == "pct" else f"{v:7.0f}" if kind == "int" else f"{v:6.2f}"


L = []
L.append("A. e-LOND with spread gamma (the default), single cohort, base. Columns by prevalence: " + ", ".join(f"{100*p:g}%" for p in P))
for N in (50, 200, 1000, 5000):
    L.append(f"  N = {N}")
    for m, lab, k in (("power_sr2.0_3.0y", "power SR 2.0, 3y", "pct"), ("power_sr1.5_3.0y", "power SR 1.5, 3y", "pct"),
                      ("power_sr1.0_3.0y", "power SR 1.0, 3y", "pct"), ("p_no_admission_first_3y", "no admission in 3y", "pct"),
                      ("threshold_at_admission_median", "median threshold", "int"), ("threshold_at_admission_p90", "90th pct threshold", "int"),
                      ("fdr_formal", "realized formal FDR", "pct"), ("econ_false_share", "economic false share", "pct"),
                      ("admissions_per_run", "admissions per run", "num")):
        L.append(f"    {lab:22s} " + " ".join(f(g('base', N, p, 'elond_spread', m), k) for p in P))
procs = ["elond_spread", "online_ebh", "annual_ebh", "elond_front", "fixed3y_ebh", "fixed3y_by", "fixed3y_bh", "per_agent"]
for N in (200, 1000):
    for m, lab in (("power_sr2.0_3.0y", "power SR 2.0 within 3 years"), ("power_sr1.5_3.0y", "power SR 1.5 within 3 years"),
                   ("fdr_formal", "realized formal FDR"), ("fdp_formal_p90", "90th percentile of formal FDP"),
                   ("econ_false_share", "economic false-qualification share"), ("p_no_admission_first_3y", "no admission within 3 years")):
        L.append(f"\nB. Procedures, N = {N}: {lab}")
        for pr in procs:
            L.append(f"    {pr:16s} " + " ".join(f(g('base', N, p, pr, m)) for p in P))
for N in (200, 1000):
    L.append(f"\nC. Variants, N = {N}, e-LOND default: power SR 2.0 within 3 years / no admission within 3 years")
    for var in ("base", "RP18", "PS1", "skewed", "continuous"):
        L.append(f"    {var:10s} " + " ".join(f(g(var, N, p, 'elond_spread', 'power_sr2.0_3.0y')) for p in P)
                 + "  |  " + " ".join(f(g(var, N, p, 'elond_spread', 'p_no_admission_first_3y')) for p in P))
    L.append(f"    median threshold RP18 / PS1 / skewed: " + " | ".join(
        " ".join(f(g(var, N, p, 'elond_spread', 'threshold_at_admission_median'), 'int') for p in P) for var in ("RP18", "PS1", "skewed")))
L.append("\nD. Global null (all agents without skill): admissions per run, share of runs with any admission, realized formal FDR")
for N in (200, 1000):
    for pr in procs:
        a = g("global_null", N, 0.0, pr, "admissions_per_run"); n0 = g("global_null", N, 0.0, pr, "p_no_admission_first_3y")
        L.append(f"    N={N:5d} {pr:16s} {a:6.3f}  any: {f(1 - n0)}  FDR: {f(g('global_null', N, 0.0, pr, 'fdr_formal'))}")
L.append("\nE. Early horizons, e-LOND default: power SR 2.0 within 1 / 1.5 / 2 / 3 years")
for N in (200, 1000):
    for p in P:
        L.append(f"    N={N:5d} p={100*p:4.1f}%: " + " / ".join(f(g('base', N, p, 'elond_spread', f'power_sr2.0_{h}y')) for h in ("1.0", "1.5", "2.0", "3.0")))
L.append("\nF. Evidence-proportional tranches: share of tranche-weighted capital-days held by economically skill-less agents")
for N in (50, 200, 1000, 5000):
    L.append(f"    N={N:5d} " + " ".join(f(g('base', N, p, 'tranches', 'capital_days_share_econ_skill_less')) for p in P))
L.append("\nG. Screening visible tail sellers (S1) against none (S0): economic false-qualification share, e-LOND default")
for N in (200, 1000):
    L.append(f"    N={N:5d} S0 " + " ".join(f(g('base', N, p, 'elond_spread', 'econ_false_share')) for p in P))
    L.append(f"    N={N:5d} S1 " + " ".join(f(g('base', N, p, 'elond_spread_S1', 'econ_false_share')) for p in P))
L.append("\nH. Shares of admissions by type, e-LOND default, N = 1,000")
for p in (0.02, 0.15):
    parts = []
    for t in ("skilled", "decaying", "tail_visible", "tail_hidden", "beta", "costheavy", "smoothed", "noskill", "negative"):
        parts.append(f"{t} {f(g('base', 1000, p, 'elond_spread', f'share_of_admissions_{t}'))}")
    L.append(f"    p={100*p:g}%: " + ", ".join(parts))
L.append("\nI. Hypotheses beyond the plan (gamma = 0), all cells: " + str(sum(int(float(r["value"])) for r in rows if r["metric"] == "hypotheses_beyond_plan")))
open(os.path.join(OUT, "r1_summary.txt"), "w").write("\n".join(L) + "\n")
print("\n".join(L))
