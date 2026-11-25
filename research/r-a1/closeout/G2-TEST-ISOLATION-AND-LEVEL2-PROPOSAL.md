# G2: test isolation, Level 2 reproduction, and the family-wise acceptance procedure (proposal)

Prepared on 2026-11-25 under the owner's authorization of "source-code inspection and preparation of a narrowly scoped test-isolation proposal only". **It is a proposal for the owner's review.**

- **Nothing executed.** No test, agent, simulation, reference code or validation procedure was run.
- **Nothing changed.** No code, test, configuration, frozen file or HSD-4 vector was changed.
- **Nothing authorised.** No part of the R1 cohort is implemented or authorised.
- **Reviewed.** Two independent read-only referees reviewed a first draft, one for statistics and one for the feasibility of the test isolation. Their corrections are incorporated. The first draft's acceptance procedure was unsound for rare-count and quantile rows; Part C replaces it.

The owner's decisions on G1, which this proposal serves:

1. All six historical scope deviations are permanently recorded, and the original records stay unchanged.
2. HSD-4's reference vectors are kept for provenance and diagnostics. They are not authoritative validation evidence until they are independently regenerated under an explicitly authorised procedure, and they are not to be regenerated yet.
3. HSD-1's cell 12 reproduction claim must be re-established independently before it is relied on.
4. Level 2 reproducibility: the EAE implementation must reproduce the frozen results under a pre-registered statistical acceptance procedure. Byte-for-byte reproduction of the Python is a separate reference check, not a substitute.
5. The 287-row comparison needs a pre-registered family-wise acceptance rule. Independent per-row three-standard-error decisions are not the sole criterion, and every discrepancy and diagnostic is preserved.
6. Ordinary `pnpm test` must not launch large research workloads or write validation results into the repository. Ordinary regression tests are separated from explicitly authorised research validation.
7. A missing reference result must cause an explicit failure, never an unrequested validation run.

---

## Part A. Test isolation (proposed changes)

### A0. Scope

**What it touches:**

- `modules/research/src/commands.ts` (the command layer);
- the research test files, including test files under `src/engine/`;
- a new `src/testing/` helper;
- `packages/testing` (a `cwd` option for child processes);
- `vitest.config.ts`, a new `vitest.research.config.ts` and one package script;
- the architecture tests;
- documentation, including CLAUDE.md's description of the gate.

**What it does not touch:**

- no non-test file under `modules/research/src/engine/` (an implementation check: the diff touches nothing there except `*.test.ts`);
- the frozen bundle;
- the registered files (`research/r-a1/preregistration/`, `reference/`, `results/`, `runs/`);
- the decision records.

Changing what `pnpm test` covers reverses a recorded convention ("every test is part of `pnpm test`, and therefore of the gate"), so it needs the supervisor's approval. Research-tier files stay typechecked and linted by the gate; they are only not executed by it.

### A1. Nothing registered runs unrequested (decision 7)

**The hazards found:**

- **The root-level test.** `commands.test.ts` runs `validate-a3` at the repository root and relies on the committed results to refuse. In a checkout without them, `pnpm test` would run the registered validation (10 × 20,000 paths) and write into the repository.
- **`--out` today.** `validate-a3 --out /tmp/x` at a clean root checks only the output directory, so it would re-run the registered validation now.
- **`run-agent`.** It recognises a registered specification only by its path. A copy of `demo-agent.json` placed elsewhere would run RA1-0001's registered seed, unlabelled.

**Proposed:**

1. **A ledger of completed registrations, checked first.**
   - **The ledger.** `research/r-a1/ledger/completed-runs.sha256` (outside `preregistration/`, whose content must not change) lists:
     - `validation-config.json` `875bd807…` → `results/validation-a3.json` `849ca979…` and `results/validation-a3.md` `37130481…`;
     - `demo-agent.json` `15cf322b…`, with its seed "r-a1/agent/1" → `runs/RA1-0001.json` `573372e6…`.
   - **The same entries in code.** A constant in `commands.ts` holds them too, like `REGISTRATION_COMMIT`, so a checkout of the fixed code cannot lose them. The file must agree with the constant.
   - **Order of checks.** `validate-a3` checks the ledger before anything else. It is keyed on the sha256 of the configuration's text and on the ledger's repository-relative output paths, whatever `--out` and any flag say. For a completed registration it always fails, with fixed text naming the case:
     - "results missing: expected … sha256 …";
     - "results differ from the ledger";
     - "already run: it runs once".
   - **A broken ledger is a failure.** A missing, unreadable or malformed ledger, or one that disagrees with the constant, is an explicit failure, never an empty ledger.
   - **`--out`** is removed from `validate-a3`, or allowed only for a configuration that is not in `PREREGISTRATION.sha256`.
2. **An explicit request for any registered workload.** `validate-a3`, and `run-agent` for any specification under `preregistration/`, compute nothing without `--authorised-registration <sha256>`, equal to the registered file's hash.
3. **`run-agent` refuses a completed registration's agent wherever it is.** The check is keyed on the canonical agent specification (its seed at least), not on the file's path or agent id: test specifications reuse "RA1-0001" as an id. A byte-identical copy of a registered specification at another path is refused.
4. **Tests that never reach a registered workload.**
   - Every refusal test runs in a **scratch, test-seed registration**: a re-hashed configuration with `r-a1/test/…` seeds and at most 10 paths per row, or a test agent, committed in a scratch git repository with its own ledger entry. These tests never use the real 875bd807 configuration or the real demo specification. Each one asserts the exact message and an empty stdout.
   - Ordinary tests cover:
     - (a) without the flag: refused before any computation;
     - (b) results deleted but the ledger entry present: an explicit failure naming the missing file;
     - (c) `--out <tmp>` with a ledgered configuration: the ledger refusal;
     - (d) a copy of a scratch-registered agent at another path: refused;
     - (e) a pure hash test that the repository's ledger holds the two entries above, by value, and that its results and record match them.
   - Every later refusal stays ordinary on such a scratch: changed registration, hash mismatch, dirty tree, generator failure and run-once.
   - The forged-hash and borrowed-label replay refusals are rebuilt on the scratch-registered test agent. They no longer replay RA1-0001.
5. **No command at the repository root.**
   - The test helper's default working directory becomes a scratch directory. The repository root is reachable only through a helper limited to hash checks: no replay, no command.
   - An architecture rule forbids passing the root (`ROOT`, `repositoryFile("")`) as `cwd` to `runResearchCommand`.
   - `runSourceProcess` gains a `cwd` option, so the end-to-end research test runs the command in a scratch git copy, with specs and output under tmpdir and `r-a1/test/` seeds only.

### A2. Required reference files fail explicitly (decision 7)

Every test or command that reads a registered or reference file does so through `requireRegisteredFile(path, sha256)`. On a missing file it fails with "required reference file missing: <path> (expected sha256 …)", and on a mismatch with "… differs". It never computes a substitute.

### A3. Two test tiers (decision 6)

**The ordinary tier (`pnpm test`, part of `pnpm check`)** runs fixtures, refusals and bounded regression of the single-agent engine on `r-a1/test/` seeds. It does not run:

- any registered seed or input beyond the known-answer draws (5 next32, 3 uniforms and 3 normals per seed, each from a fresh stream, at most about 30 next32 calls);
- any registered run or replay;
- any validation harness;
- any HSD-4 vector content.

Its design budget is about 200,000 agent-days plus path-days per run, against about 4.8 million today (static estimates).

**The research tier (`pnpm test:research`, never part of a gate)** holds every test that does any of the following:

- executes engine code on registered seeds or inputs beyond the known-answer draws;
- replays a registered record;
- runs the validation harness;
- reads HSD-4 vector content.

It runs only under an explicit authorization, recorded in STATUS with its command and result.

**Mechanism:**

- Research-tier files are named `*.research.test.ts`.
- `vitest.config.ts`'s `unit` and `integration` projects exclude them, keeping `configDefaults.exclude`.
- `vitest.research.config.ts`, built with `mergeConfig` from a shared base so it keeps the `@ecosystem/source` resolve conditions, includes only `{apps,packages,modules,adapters}/*/src/**/*.research.test.ts`. The include is anchored, so it never picks up `.claude/worktrees/`.
- `pnpm test` stays `vitest run` with the default configuration, so it cannot load research-tier files. A new script, `"test:research": "vitest run --config vitest.research.config.ts"`, is documented as requiring authorization.
- `tests/architecture/test-suite.test.ts` asserts that no default project matches a research file, that the research configuration matches only those files, and that `check` and `test` never invoke `test:research`.
- Both tiers run with new-snapshot writing disabled (`--ci`). A snapshot is taken only with an explicit `-u` on one file, during an authorised step, and is recorded.

**What goes where:**

| Today                                                                                                                                                               | Proposed                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commands.test.ts`: the scratch `validate-a3` harness end to end with the registered config's shape (81 vector agents, 2,000 paths × 756 days)                      | research tier; the ordinary refusal tests run on tiny test-seed scratches (A1.4)                                                                                                                                                                                                       |
| `commands.test.ts`: the replays of RA1-0001 and the borrowed-label case                                                                                             | research tier; the ordinary tier keeps (e), a hash check, and rebuilds the refusals on a test agent                                                                                                                                                                                    |
| `engine/reference.test.ts`, r1 section (HSD-4, 81 agents, run twice)                                                                                                | research tier, labelled "HSD-4: provenance and diagnostic only, not authoritative validation evidence (owner decision 2, 2026-11-25)"                                                                                                                                                  |
| `engine/reference.test.ts`, a3 section (56 paths × 2 bounds)                                                                                                        | **owner decision.** These vectors were written by the same exporter invocation (HSD-4) by running the frozen `first_passage_running`. **Default: research tier**, with the same label. Alternative: keep them in the gate as a regression check only, read through an a3-only accessor |
| `engine/validation.test.ts`: 2 × 400 paths                                                                                                                          | 1 × 100 paths, with a new snapshot taken with `-u` during the authorised implementation                                                                                                                                                                                                |
| `runs/answers.test.ts`: `find()` searches of up to 400 seeds per outcome (up to 2,813 runs)                                                                         | pinned test seeds per outcome, found once during the authorised implementation; about 20 runs                                                                                                                                                                                          |
| `engine/random.test.ts` (known-answer draws, registered seeds)                                                                                                      | ordinary, under the known-answer exception, read through an accessor that returns only `knownAnswerVectors`                                                                                                                                                                            |
| `engine/agent.test.ts` (hand-built single-day states)                                                                                                               | ordinary (fixtures)                                                                                                                                                                                                                                                                    |
| run, record and file-read-model tests, the remaining commands tests, the API research integration test, the end-to-end research run (test seeds, in a scratch copy) | ordinary; bounded                                                                                                                                                                                                                                                                      |

**Guards in the ordinary tier.** Architecture rules, on files not named `*.research.test.ts`:

1. **No registered seed literals.** No string literal beginning `r-a1/` other than `r-a1/test/`. The known-answer exception is by location: `random.test.ts`, through the accessor.
2. **No registered or vector reads.** No use of `REFERENCE_VECTORS_PATH`, `reference-vectors.json`, `checkReferenceVectors`, `runReferenceAgent`, `r1AgentDraws`, `VALIDATION_CONFIG_PATH` or `DEMO_AGENT_PATH`, except through the accessors named above. No reads (`readFileSync`, `repositoryFile`) of `research/r-a1/runs/` or `results/`, except through the hash-only helper. `apps/api/src/env.test.ts`, which holds a path only as a configuration value, is allow-listed.
3. **`validate-a3` only through the refusal helper.** It is invoked only through a `src/testing/` helper that asserts exit 1 and an empty stdout. No literal registered hash (875bd807…, 15cf322b…) appears in an ordinary test.
4. **No long timeouts.** No per-test timeout above the default.
5. **A runtime cap, with no engine change.** The ordinary projects' setup wraps the engine's exported `createRandom` through module mocking. Any stream seeded with a registered seed may then draw at most 64 next32 values, against at least 1,512 per agent-day-run. `commands.ts` also refuses registered seeds without the flag, which covers child processes.

### A4. Implementation and verification of this change (when authorised)

1. **Order of commits:**
   - first, the tier split: excludes, the research configuration, renames and moves, `test-suite.test.ts`, the CLAUDE.md wording, with no change to `commands.ts`. Every gated tree then runs only the ordinary tier;
   - then A1 and A2;
   - then the guards.

   Each commit is checked with the full `pnpm check` on its exact tree. Every gated tree therefore runs the whole ordinary tier: the end-to-end and API tests, the known-answer draws, and the a3 vectors if the owner keeps them.

2. **Pinned seeds and the new snapshot** run the single-agent engine on test seeds. That is part of the authorised implementation, and recorded.
3. **Mutation checks, each run only against test-seed scratches:**
   - remove the ledger check, and (b) fails;
   - remove the flag check, and (a) fails;
   - restore `--out` behaviour, and (c) fails;
   - put a registered seed in an unused constant, and only the architecture test is run, and it fails;
   - raise the runtime cap, and the guard test fails.
4. **A fresh-clone gate and an independent review.**
5. **The research tier is not run** as part of this change unless separately authorised.

---

## Part B. The Level 2 reproduction methodology (proposal)

**Target: R1's cell 12** (frozen `code/r1_run.py`, `grid()` and `cell_job()`):

- N = 200, prevalence p = 0.15, base variant;
- cohort arrivals, no re-pins (RP0), no paper hypotheses (PS0), uniform Sharpe distribution;
- 400 runs as one batch, with seed `[20261118, 1, 12, 0]`;
- its 287 summary rows are lines 3159-3445 of `outputs/r1_results.csv` (sha256 `2698e245…`).

**Level 2 claim.** The EAE implementation, run with its own generator (rng-v1), produces cell 12's statistics in agreement with the frozen implementation's, under Part C's pre-registered family-wise procedure.

### B1. The verification ladder

Each step that executes code needs its own authorization.

| Step | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Executes                                |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| L2-0 | Authorization: lifts "e-LOND across multiple agents" for the named steps only, naming the code that may run                                                                                                                                                                                                                                                                                                                                                                                                                                           | nothing                                 |
| L2-1 | Port R1's cohort layer to the EAE engine (§B2), with unit tests on test seeds                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | the port's tests                        |
| L2-2 | **Independent regeneration of reference data** under a new, separately registered exporter, running the frozen code on fixed inputs (replaces HSD-4's role, decision 2). It produces per-procedure vectors and whole-batch vectors from **injected batches of at least 20 runs × N = 200**. Pre-registered coverage: days with several admissions under each e-LOND variant, including at least one front admission out of index order; annual-review admissions; e-BH admissions with frozen values; BH and BY cutoffs; retirements; tranche-2 days. | the frozen cohort code, on fixed inputs |
| L2-3 | **Exact check:** the EAE cohort on the same injected inputs. Admissions, `thr_log`, tranche and retirement days and integer-valued rows must be equal. Real-valued rows must agree to 1e-12 relative. A discrepancy traced to \|K − threshold\| ≤ 1e-12 · threshold is reported as a tie, not a logic error.                                                                                                                                                                                                                                          | the EAE cohort, on fixed inputs         |
| L2-4 | **Level 1 reference check (decisions 3, 4):** the frozen code, once, on cell 12's own seed. It must reproduce the 287 rows byte for byte. A read-only tracer, like the existing exporter's, also captures the frozen batch's **per-run outputs**: per-run admissions for every procedure, run-tagged `thr_log`, tranche and retirement days, and per-run type and Sharpe draws. Part C needs them.                                                                                                                                                    | the frozen cohort code, once            |
| L2-5 | Pre-registration, hashed: configuration, seeds (including a reserve set), the comparison set, Part C in full, diagnostics, consequences                                                                                                                                                                                                                                                                                                                                                                                                               | nothing                                 |
| L2-6 | **The single Level 2 run:** the EAE cohort, cell 12, 400 runs × 200 agents × 756 days (60.5 million agent-days), rng-v1, recording its draws' summary statistics for Part C's sampling checks                                                                                                                                                                                                                                                                                                                                                         | the EAE cohort, once                    |
| L2-7 | Independent review before L2-6, and an adversarial review after it; report and stop                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | nothing                                 |

### B2. What the port must reproduce, from the frozen code

- **Population, per run:**
  - types drawn from 9 classes with probabilities [p, (1 − p)·q/85 for q in 58, 10, 5, 2, 4, 3, 2, 1];
  - Sharpe ratios drawn from {0.5, 1.0, 1.5, 2.0} with probability ¼ each, drawn for every agent;
  - means by type as in `run_batch`;
  - activation on day 0;
  - d0 drawn but unused without re-pins;
  - hypothesis indices 0..N−1;
  - n_plan = N.
- **Daily, per agent:** the R-A1 kernel unchanged (P1). FAILED cannot fire without re-pins (closeout A2), and is computed anyway.
- **e-LOND (three variants), daily, exactly as R1's lines 169-191:**
  - each day, repeat until no candidate is left: within each run, admit the lowest-index agent that is currently a candidate, increase R, recompute every threshold;
  - so a lower-index agent can be admitted after a higher-index one;
  - γ is `gamma_front` for front, and 1/n_plan for spread; S1 excludes type 3;
  - log each admission's threshold.
- **Other procedures:**
  - online e-BH, with weights 1/n_plan;
  - annual e-BH on days 251, 503 and 755;
  - after the horizon: three-year e-BH, the z-test p-values from the sums of x, BY with c = H_N, and BH.
- **Summary:** every statistic of `summarize`, with its exact formula:
  - the FORMAL and ECON type masks;
  - power by Sharpe ratio and horizon;
  - shares of admissions by type;
  - `np.quantile`'s default linear interpolation;
  - the tranche capital-days share;
  - hypotheses beyond the plan.
- **Generator (proposed):** rng-v1 streams named "r1/cell12/v1/run/<r>/population" and "r1/cell12/v1/run/<r>/agent/<i>", with a reserve set "r1/cell12/v2/…". Each agent draws its normal, then its uniform, each day. The draw order is fixed in the pre-registration.

### B3. Records, replay and outputs (proposed)

- **Per run:** seeds, configuration, every procedure's admissions, `thr_log`, tranche and retirement days, and the draw summaries. Per-day agent state is not stored: at RA1-0001's 98 KB per agent, it would be about 8 GB.
- **Replay:** any run, or any single agent, can be recomputed exactly from its seeds and checked against the run's stored outputs.
- **Writing:** results are written once, under A1's rules (flag, ledger), with hashes and provenance. Files only; no PostgreSQL.

---

## Part C. The family-wise acceptance procedure (proposal)

### C1. Design

The first draft used per-row Wald statistics with Holm's correction. The referee showed it invalid:

- share and decaying rows with frozen counts of 1 to 16 get a zero bootstrap standard error when the EAE count is 0, so a correct port would fail with probability of the order of 75% to 90%;
- R1's power standard errors ignore the within-run dependence of the joint procedures (design effects up to about 3.3), so those p-values are invalid, and Holm cannot repair invalid marginal p-values;
- the quantile rows are discrete atoms.

**Replacement: a run-level permutation test.** Under the null hypothesis that both implementations sample the same distribution, the 400 frozen runs (from L2-4's per-run capture) and the 400 EAE runs (L2-6) are exchangeable. Permuting the run labels gives an exact finite-sample null for every row statistic, jointly, under any dependence between rows. It handles rare counts, ratios pooled across runs, and quantile atoms without approximation.

### C2. The rows

**Exact by construction: 38 rows.** They are fixed at registration with their line numbers:

- `hypotheses_beyond_plan`;
- the 36 three-year-procedure power rows at horizons under three years (those procedures admit only after the horizon);
- the S1 share of `tail_visible` (S1 excludes type 3).

Any nonzero EAE value in them fails. The count is derived from the code and is verified line by line at registration.

**Statistical: the other 249 rows**, so m = 249, fixed at registration and never dependent on the outcome.

For each statistical row i, the statistic is computed from per-run data on each side exactly as `summarize` computes it. Let d_i = EAE_i − frozen_i.

### C3. The acceptance rule

Using P = 20,000 random permutations of the 800 run labels, with a registered seed:

- **Studentize.** t_i = d_i / sd_perm(d_i). A row whose permutation standard deviation is 0 has identical values in all 800 runs, so it agrees if d_i = 0 and fails otherwise.
- **Westfall–Young max-T.** Adjusted p-value p̃_i = (1 + #{π : max_j |t_j^π| ≥ |t_i|}) / (P + 1).
- **Omnibus.** T = Σ t_i², with p_T = (1 + #{π : T^π ≥ T}) / (P + 1).
- **Direct checks of the sampling semantics**, on the EAE draws (they have exact nulls and high power):
  1. a multinomial χ² of the 80,000 types against the nine registered probabilities;
  2. a χ² of the Sharpe levels;
  3. the mean and variance of the 60.5 million normals;
  4. a Kolmogorov–Smirnov test of the uniforms;
  5. the crisis frequency of tail agents against 1/1008.

**The EAE implementation PASSES if and only if:**

1. every exact row is equal;
2. no statistical row has p̃_i < 0.006 (max-T, α = 0.006);
3. p_T ≥ 0.002 (omnibus, α = 0.002);
4. none of the five sampling checks rejects at 0.0004 each (α = 0.002 in total).

**False-FAIL probability of a correct implementation: at most 0.006 + 0.002 + 0.002 = 1%** by the union bound. Each permutation test is valid in finite samples, up to Monte Carlo error, and the Monte Carlo standard error is reported. The per-row three-standard-error flags are kept as diagnostics only, as the owner decided.

### C4. Power, pre-registered

- **A table of minimum detectable effects** per metric family, computed at registration from L2-4's per-run frozen data. With 400 runs a side, a single row's minimum detectable effect is about 7 run-level standard errors; diffuse ones are detected through the omnibus. Using more EAE runs (for example 1,600) lowers the minimum detectable effect by about 20%, at four times the workload. That is an owner decision.
- **Positive controls,** to show the rule can fail. The summary-level version of the rule, applied to other frozen cells against cell 12 (for example cells 10, 11 and 47, chosen at registration), on rows with a standard error, must FAIL. This needs no execution: it is arithmetic on the frozen CSV.

### C5. Preserved for every row, whatever the outcome

- the row's identity (procedure, metric, file line) and class;
- the frozen and EAE values, d, the permutation standard deviation, t, the raw permutation p-value and p̃;
- the run-level design effect;
- flags at |t| > 2 and > 3;
- the sampling checks' statistics.

### C6. Diagnostics, pre-registered and not part of acceptance

- t quantiles against the normal, by procedure and metric family;
- counts of |t| > 2 and > 3, and sign balance;
- the 30 largest |t|;
- L2-4's Level 1 result, reported separately;
- HSD-4's vectors, where used, marked diagnostic.

### C7. Consequences, pre-registered

- **PASS:** reported as the pre-registered Level 2 result, with every row and diagnostic.
- **FAIL:**
  - reported as it is;
  - investigated upstream. A defect must be shown by a failing L2-3 exact check, or by a code-level discrepancy with the frozen source, not by row agreement;
  - after the fix, L2-3 is re-run, then the single repeat is run on the **reserve seed set**, never the same seeds;
  - both runs are reported, the repeat decides at the same α, and there is no further repeat or reseeding.
- **Any change to the rows, the rule, α, P or the seeds after hashing invalidates the registration.**

---

## Part D. Recommended order and decisions for the owner

**Decisions requested:**

1. **The a3 vectors:** research tier (default), or kept in the gate as a regression check only.
2. **The gate convention:** the supervisor's approval to change "every test is part of `pnpm test`", with the CLAUDE.md wording.
3. **The size of the EAE run:** 400 runs (default), or more for power.

**Order:**

1. Implement Part A (test isolation). It runs only the ordinary tier and test-seed single agents, for the snapshot and pinned seeds.
2. Then L2-0 to L2-7, each step authorised and reported separately: the port; independent regeneration of the reference data; the exact check; the Level 1 reference check with per-run capture; pre-registration; the single Level 2 run.

The first R1 cohort remains unauthorised.
