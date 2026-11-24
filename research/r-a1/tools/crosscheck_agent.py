"""Check one complete R-A1 run record against the frozen R1 code, independently of the TypeScript engine.

Draws the agent's inputs with this directory's independent Python rng-v1 (rng_v1.py)
from the record's seed (one normal, then one uniform, each day), runs them through
the frozen bundle's own code/r1_run.py run_batch, unmodified, as a cohort of one
agent (N = 1; RP0, PS0, no re-pin), and reads R1's state at the end of every day
through a line trace, as export_reference_vectors.py does. Then it checks, against
what the frozen code computed:

- the days: one per day from 0, ending on the day the run ended; each day's x, K, Kf,
  cum and tot (to a relative 1e-9: the normals can differ from the engine's in their
  last bits, because Python's and V8's natural logarithms differ);
- the events, exactly: qualification and failure forfeits, retirement (loss budget,
  or FAILED otherwise), qualification, the budget end;
- the outcome and the progress (complete, every day recorded);
- the content hash, recomputed here from the record's content as canonical JSON
  (keys sorted, numbers as JavaScript writes them), and the run id.

Exits 1 on any difference.

Run from the repository root, without writing bytecode into the frozen bundle:
  python3 -I -B research/r-a1/tools/crosscheck_agent.py research/r-a1/runs/RA1-0001.json
"""
import hashlib, importlib.util, json, math, os, sys
from decimal import Decimal

if not sys.dont_write_bytecode:
    sys.exit("Run with python3 -I -B: no bytecode may be written into the frozen bundle.")

HERE = os.path.dirname(os.path.abspath(__file__))
TYPES = ["skilled", "no-skill", "negative-skill", "tail-seller", "hidden-tail-seller",
         "decaying", "beta-in-disguise", "smoothed-marks", "cost-heavy"]  # R1's TYPES, in order
DAYS = 756
TOLERANCE = 1e-9
CONTENT_KEYS = ("format", "generator", "methodology", "engineVersion", "spec", "progress", "days",
                "events", "outcome")


def module(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, name + ".py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def js_number(value):
    """A number as JavaScript's JSON.stringify writes it (ECMAScript Number::toString)."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if not math.isfinite(value):
        raise ValueError("not a finite number")
    if value == 0:
        return "0"
    sign = "-" if value < 0 else ""
    digits_tuple = Decimal(repr(abs(value))).as_tuple()
    digits = "".join(map(str, digits_tuple.digits)).rstrip("0")
    exponent = digits_tuple.exponent + (len(digits_tuple.digits) - len(digits))
    k = len(digits)
    n = exponent + k
    if k <= n <= 21:
        text = digits + "0" * (n - k)
    elif 0 < n <= 21:
        text = digits[:n] + "." + digits[n:]
    elif -6 < n <= 0:
        text = "0." + "0" * (-n) + digits
    else:
        e = n - 1
        mantissa = digits if k == 1 else digits[0] + "." + digits[1:]
        text = mantissa + "e" + ("+" if e > 0 else "-") + str(abs(e))
    return sign + text


def canonical_json(value):
    """JSON with object keys sorted at every level, as the engine's canonicalJson writes it."""
    if isinstance(value, list):
        return "[" + ",".join(canonical_json(v) for v in value) + "]"
    if isinstance(value, dict):
        return "{" + ",".join(json.dumps(k, ensure_ascii=False) + ":" + canonical_json(value[k])
                              for k in sorted(value)) + "}"
    if value is None:
        return "null"
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    return js_number(value)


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
                states[L["t"]] = {
                    **{k: float(L[k][0][0]) for k in ("x", "K", "Kf", "cum", "tot")},
                    **{k: bool(L[k][0][0]) for k in ("qforf", "fforf")},
                }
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
    last = retirement if retirement >= 0 else DAYS - 1

    # What the run is, by the frozen code: its events in the engine's order within a day.
    events = []
    for t in range(last + 1):
        before = states[t - 1] if t > 0 else {"qforf": False, "fforf": False}
        if states[t]["qforf"] and not before["qforf"]:
            events.append({"day": t, "kind": "qualification-forfeited"})
        if states[t]["fforf"] and not before["fforf"]:
            events.append({"day": t, "kind": "failure-forfeited"})
        if t == retirement:
            reason = "loss-budget" if states[t]["tot"] <= -r1.LOSS_BUDGET else "failed"
            events.append({"day": t, "kind": "retired", "reason": reason})
        if t == admission:
            events.append({"day": t, "kind": "qualified"})
        if t == DAYS - 1 and retirement < 0:
            events.append({"day": t, "kind": "budget-end", "qualified": admission >= 0})
    end_reason = "budget-end" if retirement < 0 else events_reason(events)
    outcome = {"qualifiedDay": admission if admission >= 0 else None,
               "end": {"t": last, "reason": end_reason}}

    problems = []
    days = record["days"]
    if [d["t"] for d in days] != list(range(last + 1)):
        problems.append("days recorded")
    worst = 0.0
    for day in days:
        frozen = states.get(day["t"])
        if frozen is None:
            continue
        for k in ("x", "K", "Kf", "cum", "tot"):
            worst = max(worst, abs(day[k] - frozen[k]) / max(1.0, abs(frozen[k])))
    if worst > TOLERANCE:
        problems.append("daily state")
    if record["events"] != events:
        problems.append("events")
    if record["outcome"] != outcome:
        problems.append("outcome")
    if record["progress"] != {"daysSimulated": len(days), "complete": True}:
        problems.append("progress")
    content = canonical_json({k: record[k] for k in CONTENT_KEYS})
    if hashlib.sha256(content.encode("utf-8")).hexdigest() != record["contentSha256"]:
        problems.append("content hash")
    if hashlib.sha256(canonical_json(spec).encode("utf-8")).hexdigest()[:16] != record["runId"]:
        problems.append("run id")
    print(json.dumps({
        "record": path, "contentSha256": record["contentSha256"],
        "frozen": {"qualificationDay": outcome["qualifiedDay"], "end": outcome["end"], "events": events},
        "daysCompared": len(days), "worstRelativeStateDifference": worst,
        "agree": not problems, "differences": problems,
    }, indent=1))
    return 0 if not problems else 1


def events_reason(events):
    retired = [e for e in events if e["kind"] == "retired"]
    return retired[0]["reason"] if retired else "budget-end"


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python3 -I -B research/r-a1/tools/crosscheck_agent.py RECORD.json")
    sys.exit(main(sys.argv[1]))
