"""Compare repro_results.csv with the original outputs. Run: python3 -I compare.py <repro_dir> <outputs_dir>"""
import csv, math, sys

repro_dir, out_dir = sys.argv[1], sys.argv[2]
mine = list(csv.DictReader(open(f"{repro_dir}/repro_results.csv")))
daily = list(csv.DictReader(open(f"{out_dir}/r2_daily_running.csv")))
weekly = list(csv.DictReader(open(f"{out_dir}/r2_weekly.csv")))
r1 = list(csv.DictReader(open(f"{out_dir}/r1_results.csv")))

def one(rows, **kw):
    hit = [r for r in rows if all(r[k] == v for k, v in kw.items())]
    assert len(hit) == 1, (kw, len(hit))
    return hit[0]

def fnum(s):
    try:
        return float(s)
    except ValueError:
        return float("nan")

TINY = 0.001   # combined SE below 0.1 pp counts as tiny (2 pp rule applies to proportions)
out = []
for m in mine:
    cell, metric = m["cell description"], m["metric"]
    v, se = float(m["value"]), float(m["se"])
    proportion = True
    if m["workstream"] == "R2" and cell.startswith("P-W1"):
        o = one(weekly, prior_pseudo_obs="20.0", B_weekly_units="10.0", tails="normal", sr="2.0",
                horizon_years="3.0", threshold="200")
        n = int(o["paths"])
        if metric == "share_qualifying_3y":
            ov, ose = fnum(o["share_qualified"]), fnum(o["se"])
        else:
            ov = fnum(o["breach_rate_3y"]); ose = math.sqrt(ov * (1 - ov) / n)
        oid = "r2_weekly prior=20 B_w=10 normal sr=2.0 3y T=200"
    elif m["workstream"] == "R2":
        parts = dict(p.split("=", 1) for p in cell.replace("(", "").replace(")", "").split() if "=" in p)
        sr = parts["SR"]
        if cell.startswith("N1"):
            sel = dict(normalization="N1", u=parts["u"])
        else:
            sel = dict(normalization="N2", c="4.0")
        T = parts.get("T", "200")
        o = one(daily, tails="normal", sr=sr, bet="running", horizon_years="3.0", threshold=T, **sel)
        n = int(o["paths"])
        if metric == "share_qualifying_3y":
            ov, ose = fnum(o["share_qualified"]), fnum(o["se"])
        else:
            ov = fnum(o["breach_rate_3y"]); ose = math.sqrt(ov * (1 - ov) / n)
        oid = f"r2_daily_running {sel} normal sr={sr} 3y T={T}"
    else:
        p = cell.split("p=")[1]
        omet = {"power_sr2.0_3y": "power_sr2.0_3.0y", "power_sr1.5_3y": "power_sr1.5_3.0y",
                "threshold_at_admission_median": "threshold_at_admission_median",
                "fdr_formal": "fdr_formal", "p_no_admission_3y": "p_no_admission_first_3y"}[metric]
        o = one(r1, variant="base", N="200", prevalence=p, procedure="elond_spread", metric=omet)
        ov, ose = fnum(o["value"]), fnum(o["se"])
        proportion = metric != "threshold_at_admission_median"
        oid = f"r1_results base N=200 p={p} elond_spread {omet}"
    d = v - ov
    sec = math.sqrt(se ** 2 + (ose if not math.isnan(ose) else 0.0) ** 2)
    z = d / sec if sec > 0 else (0.0 if d == 0 else float("inf"))
    if abs(d) <= 3 * sec or (d == 0):
        verdict, rule = "agree", "3 SE"
    elif proportion and sec < TINY and abs(d) <= 0.02:
        verdict, rule = "agree", "2 pp (tiny SE)"
    else:
        verdict, rule = "DISAGREE", "3 SE" if not (proportion and sec < TINY) else "2 pp (tiny SE)"
    out.append((m["workstream"], cell, metric, v, se, ov, ose, d, sec, z, verdict, rule, oid, o.get("seed", o.get("seed_base"))))

with open(f"{repro_dir}/comparison_table.csv", "w", newline="") as fh:
    wr = csv.writer(fh)
    wr.writerow(("workstream", "cell", "metric", "repro", "repro_se", "original", "original_se", "diff",
                 "combined_se", "z", "verdict", "rule", "original_row", "original_seed"))
    wr.writerows(out)
for r in out:
    print(f"{r[0]} | {r[1][:58]:58s} | {r[2]:30s} | {r[3]:9.5f} ({r[4]:.5f}) | {r[5]:9.5f} ({r[6]:.5f}) | d={r[7]:+.5f} z={r[9]:+.2f} | {r[10]} [{r[11]}]")
print("agree:", sum(r[10] == "agree" for r in out), "disagree:", sum(r[10] != "agree" for r in out))
