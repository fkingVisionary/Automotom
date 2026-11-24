# R-A1 closeout, addendum A3: check-gate history

Written on 2026-11-24. The repository's rule (CLAUDE.md) is that `pnpm check`, the full gate, must pass before committing. This addendum records, for every commit of R-A1, whether that held on the commit's exact tree. It was reconstructed from the session's transcript and gate logs, and from git. History is not rewritten: the reflog shows only commits and cherry-picks from `00e67ca` to `678376d`, with no reset, amend or rebase. `docs/STATUS.md` session 9 recorded only two commits as made without a gate run (`f4a50bf` and `dbe2a6f`), and stated both as failing. This addendum completes that record without editing it.

**Classification: process deviation, corrected forward.**

- **Without a complete check:** three commits.
- **Failing the gate:** two of them fail because of a defect in a test. This is shown for `dbe2a6f`, on its tree plus unrelated files, and inferred for `f4a50bf`, which has the same test with the results present. `42e19bb` corrected the test.
- **Checked only on a combined or slightly larger tree:** three more commits.
- **No commit followed a failing check.**
- **The closeout commit.** The commit that adds this closeout is itself made without `pnpm test`, and so without the complete gate, on the owner's instruction. It is a deliberate, recorded exception (`CLOSEOUT.md`).

The branch's state is verified below.

## Per commit

| Commit    | What                                | Complete check before it                                                                                                                                                                                                         | On the exact tree?                                                                                                                                                |
| --------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `00e67ca` | bundle preserved                    | exit 0, 1,686 tests                                                                                                                                                                                                              | yes                                                                                                                                                               |
| `8caf5b3` | pre-registration                    | exit 0, 1,686 tests                                                                                                                                                                                                              | yes                                                                                                                                                               |
| `9faa4ca` | engine, records, replay             | exit 0, 1,863 tests                                                                                                                                                                                                              | yes                                                                                                                                                               |
| `64f7644` | harness fix and its test            | exit 0, 1,889 tests, run on `64f7644` + `c6869a5` together                                                                                                                                                                       | **no**: checked only together with the next commit                                                                                                                |
| `c6869a5` | dashboard integration               | the same run                                                                                                                                                                                                                     | yes                                                                                                                                                               |
| `c7a16d4` | three lines of `.prettierignore`    | **none**: only `prettier --check`                                                                                                                                                                                                | **no check** (believed to pass; not run)                                                                                                                          |
| `f4a50bf` | the validation's results            | **none**                                                                                                                                                                                                                         | **no check; fails the gate** (inferred: see below)                                                                                                                |
| `dbe2a6f` | RA1-0001's record, cross-check tool | **none**: only the cross-check, a hash check and `prettier --check research`                                                                                                                                                     | **no check; fails the gate** (shown: see below)                                                                                                                   |
| `42e19bb` | the test's correction               | exit 0, 1,890 tests, run on `42e19bb` + `c4ba8d7` + an uncommitted Markdown edit                                                                                                                                                 | **no**: checked only together with the next commit                                                                                                                |
| `c4ba8d7` | "1 agent" in the singular           | the same run                                                                                                                                                                                                                     | almost: its tree plus one uncommitted Markdown edit (`research/README.md`). The edit was not committed with `c4ba8d7`; it was reworked and committed in `d8ae6cd` |
| `d8ae6cd` | review fixes                        | exit 0, 1,930 tests, in worktree commit `70470c6` (now unreachable), whose tree `70a59883…` is identical. After the check, a mutation probe edited two source files; both were restored and checked with `cmp` before the commit | yes, identical tree                                                                                                                                               |
| `9a1bd07` | last review fixes                   | exit 0, 1,931 tests, in worktree commit `c412a24` (now unreachable), whose tree `99eb81e5…` is identical; then a fresh GitHub clone with an empty store: exit 0, 1,931 tests                                                     | yes, identical tree; and fresh clone                                                                                                                              |
| `678376d` | STATUS, session 9                   | exit 0, 1,931 tests                                                                                                                                                                                                              | yes                                                                                                                                                               |

## The failing test, and its correction

- **The test.** `validate-a3 > runs the whole harness on a copy with test seeds, and records what the pre-registration asks`, in `modules/research/src/commands.test.ts`, as added in `64f7644`.
- **What it did.** It copied the whole of `research/r-a1/` from the checkout into a scratch repository, made the tree dirty, and asserted that the refused validation left no `research/r-a1/results` directory: `expect(existsSync(...)).toBe(false)`.
- **Why it failed.** Once `f4a50bf` had committed the real results, the wholesale copy contained them. The assertion then failed, whatever the harness did: "AssertionError: expected true to be false". The defect was in the test, not in the harness, the engine or any result.
- **The run that showed it.** The gate run of 20:44 UTC (log `scratchpad/gate-singular.log`), on `dbe2a6f`'s tree plus two unrelated dashboard files, with an unrelated `research/README.md` edit made during the run. It failed on that one test: 1 of 1,890 tests failed, exit 1.
  - At `dbe2a6f` the failure is therefore shown.
  - At `f4a50bf` it is inferred, not run: the test is identical there and the results directory is present.
  - The message of `42e19bb` states both as fact; strictly, only `dbe2a6f` was shown.
- **The correction.** `42e19bb` (20:52 UTC) makes the test copy only `preregistration/` and `reference/`, so its "nothing written" check means what it says. The next complete check passed.
- **Not rewritten, deliberately.** RA1-0001's record names `f4a50bf` as the commit that made it, so rewriting that commit would break the record's provenance.

## Other failed checks in R-A1

Two runs before `64f7644` and `c6869a5` failed, and were fixed before anything was committed:

- exit 2, a TypeScript error (TS4111) in the new harness test;
- exit 1, `.env.example` not documenting `RESEARCH_RUN_FILE`.

## The branch's verified state

Verified on 2026-11-24, read only, before the closeout commit. No test was run for this addendum, as the owner's instruction excludes running agents and simulations, and the test suite runs test-seed agents.

- **Branch.** HEAD `678376d` equals `origin/ccr-65bf8c16-hm49n3`. The only change in the working tree is the untracked `research/r-a1/closeout/` (these addenda). History is linear, with no merge.
- **What changed after the fresh-clone check.** `git diff 9a1bd07 678376d` touches only `docs/STATUS.md`. The code and data checked in the fresh clone are those on the branch.
- **The last complete gate:**
  - `678376d`, on its exact tree: 87 files, 1,931 tests, exit 0;
  - `9a1bd07`, in a fresh GitHub clone with an empty store: the same counts.
- **Registered and produced files.** All 4 hashes in `PREREGISTRATION.sha256` check. `preregistration/` and `reference/` are unchanged since `8caf5b3`, `results/` since `f4a50bf`, and `runs/` since `dbe2a6f`. Hashes:
  - `validation-a3.json`: `849ca979…`;
  - `validation-a3.md`: `37130481…`;
  - `RA1-0001.json`: `573372e6…`.
- **Frozen bundle.** 80 of 80 files check against `MANIFEST.sha256` (`4a61bb89…`), and the archive is `3cfcc857…`. `research/frozen/` is unchanged since `00e67ca`.
- **Reference-model branch.** It is at `ea890c6`, locally and on GitHub.

The closeout commit that adds these addenda is documentation only. The gate's steps other than `test`, run before it, and their results are recorded in `CLOSEOUT.md`.
