"""Validation before any grid run: reproduce the document's A.3 figures with eproc.py.

A.3 (normal returns, B = 4, 4,000 paths): share qualified within 3 years at
thresholds 20 / 200 / 1,000 is about 22.2 / 6.3 / 2.1% at SR 1.0, 49.0 / 21.3 / 10.0% at
SR 1.5, 78.1 / 50.1 / 32.3% at SR 2.0, and 2.1 / 0.1 / 0.0% with no skill.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from eproc import daily_paths, first_passage_running

THR = [20, 200, 1000]
P, T = 20000, 756
print("A.3 validation, normal, 3 years, 20,000 paths per row (seed 20261118 + offset)")
for B in (4.0, 10.0):
    for k, sr in enumerate((0.0, 1.0, 1.5, 2.0, 3.0)):
        rng = np.random.default_rng([20261118, 1, int(B), k])
        x = daily_paths(rng, P, T, sr)
        first, breach = first_passage_running(x, B, THR)
        shares = [(first[:, i] >= 0).mean() for i in range(len(THR))]
        print(f"B={B:4.1f} SR {sr:.1f}: " + " / ".join(f"{100*s:5.1f}%" for s in shares)
              + f"   breaches {100*(breach>=0).mean():.2f}%")
