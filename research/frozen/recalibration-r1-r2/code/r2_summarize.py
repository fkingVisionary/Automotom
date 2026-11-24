"""Summarize R2 outputs into the tables used in the report (outputs/r2_summary.txt)."""
import csv, os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "outputs")


def load(name):
    with open(os.path.join(OUT, name)) as f:
        return list(csv.DictReader(f))


def pct(v):
    return f"{100*float(v):5.1f}%"


run = load("r2_daily_running.csv"); mix = load("r2_daily_mixture.csv"); wk = load("r2_weekly.csv")
med = load("r2_medians_10y.csv"); brA = load("r2_breach_analytic.csv")
lines = []
def key(r):
    return (r["normalization"], float(r["B_own_units"]), r["tails"], float(r["sr"]), float(r["horizon_years"]), int(r["threshold"]))
R = {key(r): r for r in run}; M = {key(r): r for r in mix}

lines.append("A. Qualification within 3 years, normal innovations, running-moment bets")
lines.append("   rows: bound; columns: threshold 200 / 500 / 1,000 / 2,000 / 5,000 / 10,000")
cases = [("N1", 10.0, "u=1.00 (B=10)"), ("N1", 11.7647, "u=0.85 (B=11.8)"), ("N1", 14.2857, "u=0.70 (B=14.3)"),
         ("N1", 20.0, "u=0.50 (B=20)"), ("N1", 40.0, "u=0.25 (B=40)"),
         ("N2", 3.0, "c=3"), ("N2", 4.0, "c=4"), ("N2", 6.0, "c=6"), ("N2", 8.0, "c=8"), ("N2", 10.0, "c=10")]
for sr in (1.0, 1.5, 2.0, 3.0):
    lines.append(f"  SR {sr}")
    for nm, B, lab in cases:
        vals = [R[(nm, B, "normal", sr, 3.0, t)]["share_qualified"] for t in (200, 500, 1000, 2000, 5000, 10000)]
        lines.append(f"    {nm} {lab:16s} " + " ".join(pct(v) for v in vals))

lines.append("\nB. Qualification by horizon (1 / 1.5 / 2 / 3 years), normal, SR 2.0")
for nm, B, lab in [cases[0], cases[3], cases[6], cases[5]]:
    for t in (200, 1000):
        vals = [R[(nm, B, "normal", 2.0, h, t)]["share_qualified"] for h in (1.0, 1.5, 2.0, 3.0)]
        lines.append(f"    {nm} {lab:16s} T={t:5d}: " + " / ".join(pct(v) for v in vals))

lines.append("\nC. Breach (forfeiture) rate within 3 years, simulated, SR 2.0 (SR 0 in brackets)")
for nm, B, lab in cases:
    vals = []
    for tl in ("normal", "t4", "t3", "volregime"):
        a = R[(nm, B, tl, 2.0, 3.0, 200)]["breach_rate_3y"]; b = R[(nm, B, tl, 0.0, 3.0, 200)]["breach_rate_3y"]
        vals.append(f"{tl}: {pct(a)} [{pct(b)}]")
    lines.append(f"    {nm} {lab:16s} " + "  ".join(vals))

lines.append("\nD. Qualification within 3 years under fat tails and volatility regimes, SR 2.0, T = 1,000")
for nm, B, lab in cases:
    vals = [R[(nm, B, tl, 2.0, 3.0, 1000)]["share_qualified"] for tl in ("normal", "t4", "t3", "volregime")]
    lines.append(f"    {nm} {lab:16s} normal/t4/t3/vol: " + " / ".join(pct(v) for v in vals))

lines.append("\nE. Mixture over bets against running-moment bets, normal, 3 years, SR 2.0: T = 200 / 1,000")
for u, B in ((1.0, 10.0), (0.85, 11.7647), (0.7, 14.2857), (0.5, 20.0), (0.25, 40.0)):
    mrow = [M[("N3", B, "normal", 2.0, 3.0, t)]["share_qualified"] for t in (200, 1000)]
    rrow = [R[("N1", B, "normal", 2.0, 3.0, t)]["share_qualified"] for t in (200, 1000)]
    lines.append(f"    u={u:4.2f} B={B:5.1f}: mixture {pct(mrow[0])} / {pct(mrow[1])}   running {pct(rrow[0])} / {pct(rrow[1])}")

lines.append("\nF. Weekly against daily, normal, SR 2.0, 3 years: T = 200 / 1,000 (breach rate)")
W = {(float(r["prior_pseudo_obs"]), float(r["B_weekly_units"]), r["tails"], float(r["sr"]), float(r["horizon_years"]), int(r["threshold"])): r for r in wk}
for prior in (20.0, 4.0):
    for Bw in (3.0, 4.0, 6.0, 10.0, 20.0):
        a = W[(prior, Bw, "normal", 2.0, 3.0, 200)]; b = W[(prior, Bw, "normal", 2.0, 3.0, 1000)]
        bt = W[(prior, Bw, "t4", 2.0, 3.0, 200)]
        lines.append(f"    weekly prior {int(prior):2d} B_w={Bw:4.1f}: {pct(a['share_qualified'])} / {pct(b['share_qualified'])}"
                     f"  breach normal {pct(a['breach_rate_3y'])}, t4 {pct(bt['breach_rate_3y'])}")
d = R[("N1", 10.0, "normal", 2.0, 3.0, 200)]; d2 = R[("N1", 10.0, "normal", 2.0, 3.0, 1000)]
lines.append(f"    daily (B=10)                 : {pct(d['share_qualified'])} / {pct(d2['share_qualified'])}")
for sr in (1.5, 3.0):
    a = W[(20.0, 10.0, "normal", sr, 3.0, 200)]; b = W[(4.0, 4.0, "normal", sr, 3.0, 200)]; c = R[("N1", 10.0, "normal", sr, 3.0, 200)]
    lines.append(f"    SR {sr}: weekly prior20 B=10 {pct(a['share_qualified'])}; weekly prior4 B_w=4 {pct(b['share_qualified'])}; daily B=10 {pct(c['share_qualified'])} (T=200)")

lines.append("\nG. Median years to qualification over 10 years, normal")
for r in med:
    if int(r["threshold"]) in (200, 1000, 5000):
        lines.append(f"    {r['case']:22s} SR {r['sr']} T={int(r['threshold']):5d}: median {r['median_years']}, within 10y {pct(r['share_within_10y'])}")

lines.append("\nH. Analytic breach probability for compliant agents with iid innovations (SR 0): 3 years / 10 years")
for r in brA:
    if float(r["sr"]) == 0.0:
        lines.append(f"    {r['tails']:6s} B={float(r['B_own_units']):6.2f}: {pct(r['p_breach_3y'])} / {pct(r['p_breach_10y'])}")

with open(os.path.join(OUT, "r2_summary.txt"), "w") as f:
    f.write("\n".join(lines) + "\n")
print("\n".join(lines))
