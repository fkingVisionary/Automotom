# R-A1 pre-registration

Fixed on 2026-11-24, before any of the engine's code was written and before any run, under the owner's R-A1 authorization of that day. Nothing in this directory is changed after it is committed. A change is a new version beside it, and the reason is recorded.

## What is registered

- `validation-config.json` (P2). The validation of the TypeScript port of R1's qualification e-process. It fixes:
  - the model, from `code/eproc.py`'s `first_passage_running`, which R2 and the frozen A.3 check both run;
  - the configurations: B = 10 and 4, Sharpe ratios 0, 1, 1.5, 2 and 3, thresholds 20, 200 and 1,000, and 20,000 paths per row;
  - the random number generator (`rng-v1`), every row's seed, and known-answer vectors from an independent implementation;
  - three exact checks:
    - the frozen code's own outputs on fixed inputs (`research/r-a1/reference/reference-vectors.json`, hashed);
    - the e-process's invariants on every one of the port's 200,000 paths;
    - the generator's vectors;
  - 40 statistical comparisons against `outputs/r2_daily_running.csv`: 30 shares qualified and 10 breach shares, each with its frozen value, standard error and file line;
  - the agreement rule: three combined standard errors. R1's 2-percentage-point clause for small standard errors is dropped, with the reason;
  - what each outcome leads to.
- `demo-agent.json` (P3). The first research agent: a skilled agent at SR 2.0 from R1's strategy library, its seed, a supplied threshold of 20, B = G = 10 and the 756-day budget, with R1's day loop and lifecycle spelled out. It runs once from this specification, and its outcome is reported whatever it is.

Before it was hashed, three independent reviewers checked this pre-registration: fidelity to the frozen code, reproducibility of the generator, and the reference values and rule. Their findings are all applied:
- the 2-percentage-point clause is dropped;
- the exact checks are added;
- the B = 10 breach rows are added;
- the generator's text is made unambiguous and its vectors registered;
- the consequences of each outcome are stated;
- the agent's lifecycle is spelled out;
- A.3's own figures are listed as diagnostics.

## Hashes

`PREREGISTRATION.sha256` lists the SHA-256 of both JSON files, of this document and of the reference vectors, in `sha256sum` format. The validation runner refuses to run unless `validation-config.json` matches its line. The commit that adds this directory comes before any commit containing the engine.

## What this does not claim

Neither run reproduces R1: R1's results are cohort statistics, and a cohort needs its own authorization. No qualification here carries authority, eligibility or a claim on capital. Nothing here chooses a parameter or settles R5, D-02 or any other open decision. The frozen bundle under `research/frozen/` is a read-only reference.
