import math, sys
import numpy as np
sys.path.insert(0, sys.argv[1])
import r1_repro as r1
import r2_repro as r2

n_runs = 5
sim = r1.simulate(0.15, 424242, n_runs=n_runs, record=n_runs * r1.N_AGENTS)
X = sim["rec_x"]
logK, alive, pnl, fb = r2.e_process(X, r1.B_LOSS)
logKf, alive_f, _, fbf = r2.e_process(-X, r1.G_GAIN)      # failure process: z = min(-x, 4), forfeited when x > G
ok = ~sim["forf"]
print("final logK max |diff| (unforfeited):", np.max(np.abs(logK[ok, -1] - sim["logK"][ok])))
print("forfeit flags agree:", np.array_equal(~alive[:, -1], sim["forf"]))
okf = ~sim["forf_f"]
print("final logKf max |diff|:", np.max(np.abs(logKf[okf, -1] - sim["logKf"][okf])))

# Independent sequential e-LOND on precomputed trajectories.
N = r1.N_AGENTS
adm_ok = 0
for r in range(n_runs):
    sl = slice(r * N, (r + 1) * N)
    K, A, P, Kf, Af = logK[sl], alive[sl], pnl[sl], logKf[sl], alive_f[sl]
    retired = np.zeros(N, bool); admitted = np.zeros(N, bool); day = np.full(N, -1)
    Rcount = 0; thr_list = []
    for t in range(r1.H3_DAYS):
        for i in range(N):
            if admitted[i] or retired[i]:
                continue
            if (Af[i, t] and Kf[i, t] >= math.log(20) and P[i, t] < 0) or P[i, t] <= -r1.LOSS_BUDGET:
                retired[i] = True
        changed = True
        while changed:
            changed = False
            for i in range(N):
                if admitted[i] or retired[i] or not A[i, t] or P[i, t] <= 0:
                    continue
                thr = max(20.0, 1.0 / (0.1 * (1.0 / 200) * (Rcount + 1)))
                if K[i, t] >= math.log(thr):
                    admitted[i] = True; day[i] = t + 1; Rcount += 1; thr_list.append(thr)
                    changed = True
                    break
    same = np.array_equal(admitted, sim["admitted"][sl]) and np.array_equal(day, sim["admit_day"][sl])
    sim_thr = [th for rr, th in sim["thr_records"] if rr == r]
    print(f"run {r}: admissions ref={admitted.sum()} sim={sim['admitted'][sl].sum()} "
          f"same sets+days={same} same thresholds={np.allclose(thr_list, sim_thr)}")
