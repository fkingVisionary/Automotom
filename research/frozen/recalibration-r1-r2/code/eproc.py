"""Core e-process functions for R1 and R2, as specified in prereg/PREREGISTRATION.md.

Section references (2.2, 2.3, ...) are to the pre-registration.
All functions are vectorized over paths with numpy. No market, lifecycle or
allocation logic lives here.
"""
import math
import numpy as np

DAYS_PER_YEAR = 252
B_U = 4.0          # gain cap for the qualification test (2.2)
B_L = 4.0          # loss floor for the failure test (2.3)
PRIOR_N = 20.0     # pseudo-observations at zero mean, unit variance (2.2)
V_FLOOR = 0.25     # floor on the running variance (2.2)
CAP_FACTOR = 0.9   # cap = 0.9 / (bound + hurdle) (2.2)


def bets(S, Q, n, cap, prior_n=PRIOR_N):
    """Predictable bet lambda = clip(m / v, 0, cap) from past segment statistics (2.2)."""
    m = S / (n + prior_n)
    v = np.maximum(V_FLOOR, (Q + prior_n) / (n + prior_n) - m * m)
    return np.clip(m / v, 0.0, cap)


def innovations(rng, shape, tails):
    """Unit-variance innovations: 'normal', 't4' or 't3' (2.1)."""
    if tails == "normal":
        return rng.standard_normal(shape)
    nu = {"t4": 4.0, "t3": 3.0}[tails]
    z = rng.standard_normal(shape)
    chi = rng.chisquare(nu, shape)
    t = z / np.sqrt(chi / nu)
    return t / math.sqrt(nu / (nu - 2.0))


def sr_to_mu(sr, periods_per_year=DAYS_PER_YEAR):
    return sr / math.sqrt(periods_per_year)


def first_passage_running(x, B, thresholds, prior_n=PRIOR_N):
    """Qualification e-process with running-moment bets on observations x (P, T).

    Returns (first_time (P, nT) with -1 if never, breach_time (P,) with -1 if never).
    Admission at threshold T needs K >= T and cumulative sum of x > 0 (2.2).
    A breach x < -B forfeits the evidence for the rest of the path.
    """
    P, T = x.shape
    thr = np.asarray(thresholds, dtype=float)
    cap = CAP_FACTOR / B
    S = np.zeros(P); Q = np.zeros(P); n = 0.0
    K = np.ones(P); cum = np.zeros(P)
    alive = np.ones(P, dtype=bool)
    first = np.full((P, thr.size), -1, dtype=np.int64)
    breach = np.full(P, -1, dtype=np.int64)
    for t in range(T):
        xt = x[:, t]
        lam = bets(S, Q, n, cap, prior_n)
        y = np.minimum(xt, B_U)
        K = K * (1.0 + lam * y)
        br = alive & (xt < -B)
        if br.any():
            breach[br] = t
            alive &= ~br
        K = np.where(alive, K, 0.0)
        S += y; Q += y * y; n += 1.0; cum += xt
        ok = alive & (cum > 0.0)
        hit = (K[:, None] >= thr[None, :]) & ok[:, None] & (first < 0)
        if hit.any():
            first[hit] = t
    return first, breach


def first_passage_mixture(x, B, thresholds, n_grid=10):
    """Mixture over a geometric grid of fixed bets from cap/100 to cap (4.2, N3)."""
    P, T = x.shape
    thr = np.asarray(thresholds, dtype=float)
    cap = CAP_FACTOR / B
    grid = cap * np.geomspace(0.01, 1.0, n_grid)
    logK = np.zeros((P, n_grid))
    cum = np.zeros(P)
    alive = np.ones(P, dtype=bool)
    first = np.full((P, thr.size), -1, dtype=np.int64)
    breach = np.full(P, -1, dtype=np.int64)
    for t in range(T):
        xt = x[:, t]
        y = np.minimum(xt, B_U)
        br = alive & (xt < -B)
        if br.any():
            breach[br] = t
            alive &= ~br
        safe = np.where(alive, y, 0.0)
        logK += np.log1p(grid[None, :] * safe[:, None])
        cum += xt
        mx = logK.max(axis=1)
        K = np.exp(mx) * np.exp(logK - mx[:, None]).mean(axis=1)
        K = np.where(alive, K, 0.0)
        ok = alive & (cum > 0.0)
        hit = (K[:, None] >= thr[None, :]) & ok[:, None] & (first < 0)
        if hit.any():
            first[hit] = t
    return first, breach


def daily_paths(rng, P, T, sr, tails="normal", vol_regime=False):
    """Risk-normalized daily observations for one agent type (2.1, 4.3).

    With vol_regime, true volatility switches between 1 and 2 (stressed episodes
    start at rate 1 per year, mean length 60 days); x = r / s_prev, where s is an
    EWMA (0.94) volatility estimate floored at 0.5 and started at 1.
    """
    mu = sr_to_mu(sr)
    eps = innovations(rng, (P, T), tails)
    if not vol_regime:
        return mu + eps
    start_p = 1.0 / DAYS_PER_YEAR
    stay_p = 1.0 - 1.0 / 60.0
    stressed = np.zeros(P, dtype=bool)
    s2 = np.ones(P)
    x = np.empty((P, T))
    for t in range(T):
        u = rng.random(P)
        stressed = np.where(stressed, u < stay_p, u < start_p)
        sigma = np.where(stressed, 2.0, 1.0)
        r = sigma * (mu + eps[:, t])
        s_prev = np.sqrt(np.maximum(s2, 0.25))
        x[:, t] = r / s_prev
        s2 = 0.94 * s2 + 0.06 * r * r
    return x


def to_weekly(x):
    """Weekly observations: sums of 5 daily observations divided by sqrt(5) (4.4)."""
    P, T = x.shape
    W = T // 5
    return x[:, : W * 5].reshape(P, W, 5).sum(axis=2) / math.sqrt(5.0)
