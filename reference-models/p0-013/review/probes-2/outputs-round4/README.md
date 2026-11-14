# The second review's probes, re-run in round 4

Each governance probe of `review/probes-2/`, unchanged, run at `e729b77` (the commit of the fourth
review) from `reference-models/p0-013`: `node review/probes-2/<probe>.ts`, every one exit 0. The PostgreSQL probes were run with TMPDIR unset: `node --test --test-concurrency=1
--test-timeout=300000 review/probes-2/<probe>.test.ts`. `pg-boundary-attacks` passes 11 of 11 and
`s8-approved-merged` 1 of 1. `pg-isolation` passes 5 of 7, exit 1. Its two failures, architecture B at
REPEATABLE READ and at SERIALIZABLE, are its own wait step: the authority refuses at once, so the start
never waits for the lock ("never waited for a lock"). That is RV1's correction working, as round 3's
reviewer recorded (`review/REVIEW-3.md`). All three give the same tests and results as round 3's
re-run.

Against round 3's re-run (`review/probes-3/rv-rerun/`), every output is identical except:

- `g8-level-disagreement`: after the human supervisor confirms the refutation, a verifier's later
  confirmation now leaves the item refuted in the model and the first specification (round 3:
  `claimed` in both). This is round 4's rule (RESULTS.md, section 1; RW1).
- `gen-upheld-audit`: 8 upholds in 8 runs (round 3: 7 in 6), and 78 challenges on a closed record
  (round 3: 86); the generated runs differ because the model does. Each of the 8 is under OD-30 (a),
  with no substance (`review/round4/rv3-generated-upheld-details.ts`; RESULTS.md, section 8, RV3).
