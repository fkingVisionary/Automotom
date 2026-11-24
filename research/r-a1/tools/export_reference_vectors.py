"""Reference vectors for the R-A1 kernel, computed by the frozen R1/R2 code itself.

Runs the frozen bundle's own functions, unmodified, on fixed inputs that the
TypeScript tests can regenerate exactly, and writes what they compute:

- r1: code/r1_run.py run_batch, one cohort batch of agents of every type, with
  its random draws replaced by the fixed inputs (a stand-in for numpy's
  generator). Its per-day state is read, never changed, through a line trace
  at the end of each day; its outputs (per-agent admission day, retirement
  day, tranche-2 day) are returned by run_batch.
- a3: code/eproc.py first_passage_running on fixed observation paths, for
  B = 4 and B = 10 and thresholds 20, 200 and 1,000.

The fixed inputs come from xorshift32, whose outputs divided by 2^32 are exact
in binary floating point, so Python and TypeScript compute the same numbers:
  normal-like draw  e = ((u1 + u2) + u3 + u4 - 2) * sqrt(3)   (Irwin-Hall, unit variance)
  shock             with u5 < SHOCK_P, e is replaced by one of -12, -5, +5, +12 (u6's quarter)
  R1's uniform      u7
Seven xorshift32 outputs per day, in that order. Hand-built agents and paths give their
inputs directly, as a base value with segments and single days set (hand_built).

Run from the repository root, without writing bytecode into the frozen bundle:
  python3 -I -B research/r-a1/tools/export_reference_vectors.py OUT.json
"""
import hashlib, importlib.util, json, math, os, platform, sys

if not sys.dont_write_bytecode:
    sys.exit("Run with python3 -I -B: no bytecode may be written into the frozen bundle.")

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
CODE = os.path.join(ROOT, "research", "frozen", "recalibration-r1-r2", "code")

import numpy as np


def load(name):
    spec = importlib.util.spec_from_file_location(name, os.path.join(CODE, name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


SHOCK_P = 0.0015
SHOCKS = (-12.0, -5.0, 5.0, 12.0)
DAYS = 756
SQRT3 = math.sqrt(3.0)


class Xorshift32:
    def __init__(self, seed):
        assert 0 < seed < 2**32
        self.x = seed

    def next(self):
        x = self.x
        x ^= (x << 13) & 0xFFFFFFFF
        x ^= x >> 17
        x ^= (x << 5) & 0xFFFFFFFF
        self.x = x
        return x

    def uniform(self):
        return self.next() / 4294967296.0


def hand_built(spec, days=DAYS):
    """A hand-built sequence: a constant base value, then segments [from, to) and single days set.

    spec = {"base": v, "segments": [[from, to, v], ...], "days": {"t": v, ...}}; JSON keys are strings.
    """
    out = [float(spec["base"])] * days
    for start, stop, value in spec.get("segments", []):
        for t in range(start, stop):
            out[t] = float(value)
    for t, value in spec.get("days", {}).items():
        out[int(t)] = float(value)
    return out


def daily_inputs(seed, days=DAYS):
    """The fixed draws of one agent or path: e (normal-like, with shocks) and u, per day."""
    g = Xorshift32(seed)
    e, u = [], []
    for _ in range(days):
        u1, u2, u3, u4, u5, u6, u7 = (g.uniform() for _ in range(7))
        value = (u1 + u2 + u3 + u4 - 2.0) * SQRT3
        if u5 < SHOCK_P:
            value = SHOCKS[int(u6 * 4.0)]
        e.append(value)
        u.append(u7)
    return e, u


# The seeded agents: every type, eight seeds each; skilled agents take the four SR levels in turn.
TYPES = 9
SEEDS_PER_TYPE = 8
SR_LEVELS = (0.5, 1.0, 1.5, 2.0)
SEEDED_AGENTS = []
for type_index in range(TYPES):
    for k in range(SEEDS_PER_TYPE):
        SEEDED_AGENTS.append(dict(type=type_index, sr=SR_LEVELS[k % 4], seed=1000 * (type_index + 1) + 17 * k + 1))
# Hand-built agents: their e and u are given directly (u is 0.5 unless set: no crisis).
HAND_AGENTS = [
    dict(name="skilled SR 2.0, pure drift", type=0, sr=2.0, e={"base": 0.0}),
    dict(name="decaying, pure drift", type=5, sr=0.5, e={"base": 0.0}),
    dict(name="negative skill, pure drift: reaches the loss budget", type=2, sr=0.5, e={"base": 0.0}),
    dict(name="no skill, steady losses", type=1, sr=0.5, e={"base": -0.5}),
    dict(name="visible tail seller, crisis on day 50", type=3, sr=0.5, e={"base": 0.2}, u={"base": 0.5, "days": {"50": 0.0}}),
    dict(name="hidden tail seller, calm", type=4, sr=0.5, e={"base": 0.1}),
    dict(name="smoothed marks, constant innovation", type=7, sr=0.5, e={"base": 0.5}),
    dict(name="beta in disguise: x just above -10 on day 30 (no forfeiture), below -10 on day 400", type=6, sr=0.5,
         e={"base": 0.3, "days": {"30": -10.03, "400": -10.6}}),
    dict(name="cost-heavy: x just below 10 on day 40 (no failure forfeiture), above 10 on day 41", type=8, sr=0.5,
         e={"base": 0.0, "days": {"40": 9.96, "41": 10.5}}),
]
CHECKPOINTS = (0, 1, 2, 5, 10, 20, 50, 100, 150, 200, 252, 300, 377, 378, 400, 504, 600, 700, 755)


class InjectedGenerator:
    """Stands in for numpy's Generator in run_batch: returns the fixed inputs, in R1's draw order."""

    def __init__(self, types, srs, eps, uni):
        self.types, self.srs, self.eps, self.uni = types, srs, eps, uni
        self.day_normal = 0
        self.day_uniform = 0
        self.calls = []

    def choice(self, a, size=None, p=None):
        self.calls.append("choice")
        if isinstance(a, (int, np.integer)):
            assert a == 9
            return self.types.copy()
        return self.srs.copy()

    def integers(self, low, high, size=None):
        self.calls.append("integers")
        assert (low, high) == (1, 379), (low, high)  # d0, unused without re-pins
        return np.ones(size, dtype=np.int64)

    def standard_normal(self, shape):
        assert self.day_normal == self.day_uniform
        out = self.eps[:, self.day_normal].reshape(shape)
        self.day_normal += 1
        return out

    def random(self, shape):
        assert self.day_uniform + 1 == self.day_normal
        out = self.uni[:, self.day_uniform].reshape(shape)
        self.day_uniform += 1
        return out


def r1_vectors():
    r1 = load("r1_run")
    AGENTS = SEEDED_AGENTS + HAND_AGENTS
    N = len(AGENTS)
    types = np.array([[a["type"] for a in AGENTS]], dtype=np.int64)
    srs = np.array([[a["sr"] for a in AGENTS]])
    eps = np.empty((N, DAYS)); uni = np.empty((N, DAYS))
    for i, a in enumerate(AGENTS):
        if "seed" in a:
            e, u = daily_inputs(a["seed"])
        else:
            e = hand_built(a["e"])
            u = hand_built(a["u"]) if "u" in a else [0.5] * DAYS
        eps[i] = e; uni[i] = u
    gen = InjectedGenerator(types, srs, eps, uni)
    real = np.random.default_rng
    np.random.default_rng = lambda seed_parts: gen

    # The end of R1's day: the line that marks the budget end. Its locals then hold the day's state.
    source = open(os.path.join(CODE, "r1_run.py")).read().splitlines()
    marks = [i + 1 for i, line in enumerate(source) if line.strip() == "retired |= (t == act + BUDGET_DAYS - 1)  # budget end"]
    assert len(marks) == 1, marks
    end_of_day = marks[0]
    states = {}

    def tracer(frame, event, arg):
        if frame.f_code.co_name != "run_batch":
            return None

        def local(frame, event, arg):
            if event == "line" and frame.f_lineno == end_of_day:
                t = frame.f_locals["t"]
                if t in CHECKPOINTS:
                    L = frame.f_locals
                    states[t] = {k: L[k][0].tolist() for k in ("K", "Kf", "cum", "tot", "qforf", "fforf", "retired")}
            return local
        return local

    cfg = dict(N=N, p=0.5, arrivals="cohort", rp="RP0", ps="PS0", srdist="uniform")
    sys.settrace(tracer)
    try:
        out = r1.run_batch(cfg, 1, [0])
    finally:
        sys.settrace(None)
        np.random.default_rng = real
    assert gen.calls == ["choice", "choice", "integers"], gen.calls
    assert gen.day_normal == DAYS and gen.day_uniform == DAYS
    assert sorted(states) == list(CHECKPOINTS)
    agents = []
    for i, a in enumerate(AGENTS):
        inputs = dict(seed=a["seed"]) if "seed" in a else dict(name=a["name"], e=a["e"], u=a.get("u"))
        agents.append(dict(
            type=a["type"], sr=a["sr"], inputs=inputs,
            perAgentAdmissionDay=int(out["adm"]["per_agent"][0, i]),
            retirementDay=int(out["ret_day"][0, i]),
            tranche2Day=int(out["t2_day"][0, i]),
            checkpoints={str(t): {k: states[t][k][i] for k in states[t]} for t in CHECKPOINTS},
        ))
    return agents


A3_PATHS = 48
A3_SRS = (0.0, 1.0, 2.0, 3.0)


# Hand-built observation paths x (not mu + e): each tests one rule of first_passage_running.
HAND_PATHS = [
    dict(name="constant 0.3: the variance floor binds", x={"base": 0.3}),
    dict(name="constant 0.05: a late first passage", x={"base": 0.05}),
    dict(name="constant 0.3, then -10.5 on day 300: a breach after qualifying", x={"base": 0.3, "days": {"300": -10.5}}),
    dict(name="constant 0.3; exactly -4 on day 100 and exactly -10 on day 200: strict breach tests",
         x={"base": 0.3, "days": {"100": -4.0, "200": -10.0}}),
    dict(name="4 and 4.5 alternately for 30 days, then -0.2: the gain cap", x={"base": -0.2, "segments": [[0, 30, 4.0]], "days": {str(t): 4.5 for t in range(1, 30, 2)}}),
    dict(name="1.2 and -1.0 alternately", x={"base": -1.0, "days": {str(t): 1.2 for t in range(0, 756, 2)}}),
    dict(name="zeros: no bet, never qualifies", x={"base": 0.0}),
    dict(name="constant -0.3", x={"base": -0.3}),
]


def a3_vectors():
    eproc = load("eproc")
    paths = []
    for j in range(A3_PATHS):
        sr = A3_SRS[j % len(A3_SRS)]
        seed = 77001 + 31 * j
        e, _ = daily_inputs(seed)
        paths.append(dict(inputs=dict(sr=sr, seed=seed), x=[sr / math.sqrt(252) + v for v in e]))
    for h in HAND_PATHS:
        paths.append(dict(inputs=dict(name=h["name"], x=h["x"]), x=hand_built(h["x"])))
    out = {}
    for B in (4.0, 10.0):
        x = np.array([p["x"] for p in paths])
        first, breach = eproc.first_passage_running(x, B, [20, 200, 1000])
        out[str(int(B))] = [dict(first=[int(v) for v in first[i]], breach=int(breach[i])) for i in range(len(paths))]
    return [dict(inputs=p["inputs"], B4=out["4"][i], B10=out["10"][i]) for i, p in enumerate(paths)]


def main():
    target = sys.argv[1]
    result = dict(
        about="Reference vectors for the R-A1 kernel, computed by the frozen R1/R2 code (see the harness's docstring).",
        harness="research/r-a1/tools/export_reference_vectors.py",
        harnessSha256=sha256(os.path.abspath(__file__)),
        frozen=dict(
            manifestSha256=sha256(os.path.join(CODE, "..", "MANIFEST.sha256")),
            r1RunSha256=sha256(os.path.join(CODE, "r1_run.py")),
            eprocSha256=sha256(os.path.join(CODE, "eproc.py")),
        ),
        python=platform.python_version(), numpy=np.__version__,
        inputs=dict(generator="xorshift32 (13, 17, 5), uniform = output / 2^32", perDay="u1..u7",
                    normal="((u1 + u2) + u3 + u4 - 2) * sqrt(3)", shock=dict(probability=SHOCK_P, values=SHOCKS, chooser="u6 * 4")),
        days=DAYS, checkpoints=CHECKPOINTS,
        r1=r1_vectors(),
        a3=a3_vectors(),
    )
    with open(target, "w") as f:
        json.dump(result, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
