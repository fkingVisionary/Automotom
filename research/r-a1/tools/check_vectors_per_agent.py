"""Recompute the registered R1 reference vectors one agent at a time, and compare.

export_reference_vectors.py (registered, unchanged: the vectors record its hash) ran
the frozen code/r1_run.py run_batch once over all 81 synthetic agents. run_batch
also applies R1's cohort procedures (e-LOND, e-BH, BH and BY) across the agents of
a batch; their outputs were discarded, and only per-agent quantities were kept.
This tool shows that those quantities do not depend on the cohort: it runs
run_batch once per agent, as a cohort of one (N = 1, so no procedure acts across
agents), with the same fixed inputs, and checks that every per-agent field of the
registered r1 vectors comes out identical (admission, retirement and tranche-2
days, and the state at every checkpoint).

Run from the repository root, without writing bytecode into the frozen bundle:
  python3 -I -B research/r-a1/tools/check_vectors_per_agent.py
"""
import importlib.util, json, os, sys

if not sys.dont_write_bytecode:
    sys.exit("Run with python3 -I -B: no bytecode may be written into the frozen bundle.")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
VECTORS = os.path.join(ROOT, "research", "r-a1", "reference", "reference-vectors.json")


def main():
    import numpy as np
    spec = importlib.util.spec_from_file_location("exporter", os.path.join(HERE, "export_reference_vectors.py"))
    ex = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ex)
    registered = json.load(open(VECTORS))["r1"]
    agents = ex.SEEDED_AGENTS + ex.HAND_AGENTS
    assert len(agents) == len(registered), (len(agents), len(registered))
    r1 = ex.load("r1_run")
    source = open(os.path.join(ex.CODE, "r1_run.py")).read().splitlines()
    marks = [i + 1 for i, line in enumerate(source)
             if line.strip() == "retired |= (t == act + BUDGET_DAYS - 1)  # budget end"]
    assert len(marks) == 1, marks
    differences = []
    for i, a in enumerate(agents):
        if "seed" in a:
            e, u = ex.daily_inputs(a["seed"])
        else:
            e = ex.hand_built(a["e"])
            u = ex.hand_built(a["u"]) if "u" in a else [0.5] * ex.DAYS
        gen = ex.InjectedGenerator(np.array([[a["type"]]], dtype=np.int64), np.array([[a["sr"]]]),
                                   np.array([e]), np.array([u]))
        states = {}

        def tracer(frame, event, arg):
            if frame.f_code.co_name != "run_batch":
                return None

            def local(frame, event, arg):
                if event == "line" and frame.f_lineno == marks[0]:
                    t = frame.f_locals["t"]
                    if t in ex.CHECKPOINTS:
                        L = frame.f_locals
                        states[t] = {k: L[k][0].tolist()[0] for k in ("K", "Kf", "cum", "tot", "qforf", "fforf", "retired")}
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
        alone = dict(
            perAgentAdmissionDay=int(out["adm"]["per_agent"][0, 0]),
            retirementDay=int(out["ret_day"][0, 0]),
            tranche2Day=int(out["t2_day"][0, 0]),
            checkpoints={str(t): states[t] for t in ex.CHECKPOINTS},
        )
        expected = {k: registered[i][k] for k in alone}
        if json.dumps(alone, sort_keys=True) != json.dumps(expected, sort_keys=True):
            differences.append(i)
    print(json.dumps({"agents": len(agents), "identical": len(agents) - len(differences),
                      "different": differences}))
    return 0 if not differences else 1


if __name__ == "__main__":
    sys.exit(main())
