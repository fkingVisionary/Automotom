import math, sys
import numpy as np
sys.path.insert(0, sys.argv[1])
import r2_repro as m

def sequential(xrow, B, prior=20.0):
    cap = 0.9 / B
    S = Q = 0.0; n = 0; logK = 0.0; dead = False
    out = []
    for x in xrow:
        mm = S / (n + prior)
        v = max(0.25, (Q + prior) / (n + prior) - mm * mm)
        lam = min(max(mm / v, 0.0), cap)
        y = min(x, 4.0)
        if x < -B:
            dead = True
        if not dead:
            logK += math.log(1 + lam * y)
        S += y; Q += y * y; n += 1
        out.append(-np.inf if dead else logK)
    return np.array(out)

rng = np.random.default_rng(5)
for B in (4.0, 10.0):
    x = 0.3 + 1.6 * rng.standard_normal((50, 300))   # heavy enough to hit breaches at B=4
    logK, alive, pnl, fb = m.e_process(x, B)
    worst = 0.0
    nbreach = 0
    for i in range(50):
        ref = sequential(x[i], B)
        vec = np.where(alive[i], logK[i], -np.inf)
        both = np.isfinite(ref)
        assert np.array_equal(both, np.isfinite(vec)), "alive mask mismatch"
        worst = max(worst, float(np.max(np.abs(ref[both] - vec[both]))) if both.any() else 0.0)
        nbreach += int(fb[i] < 300)
    print(f"B={B}: max |diff| = {worst:.3e}, paths with breach = {nbreach}")
