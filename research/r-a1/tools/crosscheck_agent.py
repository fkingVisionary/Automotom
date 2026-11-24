"""Check one R-A1 run record against the frozen R1 code, independently of the TypeScript engine.

Draws the agent's inputs with this directory's independent Python rng-v1 (rng_v1.py)
from the record's seed (one normal, then one uniform, each day), runs them through
the frozen bundle's own code/r1_run.py run_batch, unmodified, as a cohort of one
(RP0, PS0, no re-pin), and compares with the record: the qualification day, the
end (no loss-budget or FAILED retirement means the budget end), and K, Kf, cum and
tot on every day, read through a line trace at the end of R1's day, as
export_reference_vectors.py reads them.

The normals can differ from the engine's in their last bits (Python's and V8's
natural logarithms differ), so states are compared to a relative 1e-9 and the
discrete outcomes exactly. Exits 1 on any difference.

Run from the repository root, without writing bytecode into the frozen bundle:
  python3 -I -B research/r-a1/tools/crosscheck_agent.py research/r-a1/runs/RA1-0001.json
"""
import importlib.util, json, os, sys

if not sys.dont_write_bytecode:
    sys.exit("Run with python3 -I -B: no bytecode may be written into the frozen bundle.")

HERE = os.path.dirname(os.path.abspath(__file__))
TYPES = ["skilled", "no-skill", "negative-skill", "tail-seller", "hidden-tail-seller",
         "decaying", "beta-in-disguise", "smoothed-marks", "cost-heavy"]  # R1's TYPES, in order
DAYS = 756
TOLERANCE = 1e-9


def module(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, name + ".py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def main(path):
    import numpy as np
    exporter = module("export_reference_vectors")
    rng = module("rng_v1")
    record = json.load(open(path))
    spec = record["spec"]
    if (spec["threshold"], spec["qualificationBound"], spec["failureBound"], spec["budgetDays"]) != (20, 10, 10, DAYS):
        sys.exit("This check runs R1's own constants: threshold 20, B = G = 10, 756 days.")
    r = rng.RngV1(spec["seed"])
    eps, uni = [], []
    for _ in range(DAYS):
        eps.append(r.normal())
        uni.append(r.uniform())

    r1 = exporter.load("r1_run")
    gen = exporter.InjectedGenerator(np.array([[TYPES.index(spec["type"])]], dtype=np.int64),
                                     np.array([[float(spec["sharpe"])]]), np.array([eps]), np.array([uni]))
    source = open(os.path.join(exporter.CODE, "r1_run.py")).read().splitlines()
    marks = [i + 1 for i, line in enumerate(source)
             if line.strip() == "retired |= (t == act + BUDGET_DAYS - 1)  # budget end"]
    assert len(marks) == 1, marks
    states = {}

    def tracer(frame, event, arg):
        if frame.f_code.co_name != "run_batch":
            return None

        def local(frame, event, arg):
            if event == "line" and frame.f_lineno == marks[0]:
                L = frame.f_locals
                states[L["t"]] = {k: float(L[k][0][0]) for k in ("K", "Kf", "cum", "tot")}
            return local
        return local

    real = np.random.default_rng
    np.random.default_rng = lambda seed_parts: gen
    sys.settrace(tracer)
    try:
        out = r1.run_batch(dict(N=1, p=0.5, arrivals="cohort", rp="RP0", ps="PS0", srdist="uniform"), 1, [0])
    finally:
        sys.settrace(None)
        np.random.default_rng = real
    assert gen.calls == ["choice", "choice", "integers"], gen.calls
    assert gen.day_normal == DAYS and gen.day_uniform == DAYS

    admission = int(out["adm"]["per_agent"][0, 0])
    retirement = int(out["ret_day"][0, 0])
    frozen_end = {"t": DAYS - 1, "reason": "budget-end"} if retirement < 0 else {"t": retirement}
    recorded_end = record["outcome"]["end"]
    worst = 0.0
    for day in record["days"]:
        frozen = states[day["t"]]
        for k in ("K", "Kf", "cum", "tot"):
            worst = max(worst, abs(day[k] - frozen[k]) / max(1.0, abs(frozen[k])))
    problems = []
    if (record["outcome"]["qualifiedDay"] if record["outcome"]["qualifiedDay"] is not None else -1) != admission:
        problems.append("qualification day")
    if recorded_end is None or recorded_end["t"] != frozen_end["t"] or \
            (retirement < 0) != (recorded_end["reason"] == "budget-end"):
        problems.append("end")
    if len(record["days"]) != (frozen_end["t"] + 1):
        problems.append("days recorded")
    if worst > TOLERANCE:
        problems.append("daily state")
    print(json.dumps({
        "record": path, "contentSha256": record["contentSha256"],
        "frozen": {"qualificationDay": admission, "lossOrFailedRetirementDay": retirement},
        "recorded": {"qualificationDay": record["outcome"]["qualifiedDay"], "end": recorded_end},
        "daysCompared": len(record["days"]), "worstRelativeStateDifference": worst,
        "agree": not problems, "differences": problems,
    }, indent=1))
    return 0 if not problems else 1


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python3 -I -B research/r-a1/tools/crosscheck_agent.py RECORD.json")
    sys.exit(main(sys.argv[1]))
