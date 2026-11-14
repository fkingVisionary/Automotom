# Round 4: the final mutation run

The final mutation run of round 4, on a snapshot of `e729b77` (the reviewed commit; `git archive`),
from 2026-11-14T02:41:58Z to 10:07:48Z. The model's code at every later commit of the round is the
same; only `src/findings.ts` and `scripts/report.ts` (the registry and its report) changed.

- `run-mutations.sh` and `baseline.ts`: the scripts, as run (`run-mutations.sh e729b77`, detached).
  They write to the session's scratch directory, which is not part of the repository.
- `run.log`: the run's own log, phase by phase.

| Phase | What                                                                                                     | Output                                              | Result                                                                                   |
| ----- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| check | `node scripts/mutate-verifier.ts --check`                                                                | `run.log`                                           | 276 of 276 apply, exit 0                                                                 |
| 0     | every distinct test set that a mutation runs, without a fault, with the runners' options (`baseline.ts`) | `0-baseline-rest.txt`, `0-baseline-pg.txt`          | 4 of 4 and 6 of 6 pass, exit 0; the longest single test 64 s, against a timeout of 300 s |
| A     | the suite's 191 mutations other than the boundary's, in two runners, TMPDIR in the scratch directory     | `A-suite-first-half.txt`, `A-suite-second-half.txt` | 95 of 96 and 92 of 95 caught (187 of 191)                                                |
| R     | the third review's governance mutations (`review/probes-3/my-mutations-r3.ts`; 18 of its 19 apply)       | `R-third-reviewer-governance.txt`                   | 18 of 18 caught, exit 0                                                                  |
| B     | the suite's 85 boundary mutations, nothing else running, TMPDIR unset                                    | `B-suite-boundary.txt`                              | 85 of 85 caught, exit 0                                                                  |
| P     | the third review's boundary mutations (3 of its 4 apply), TMPDIR unset                                   | `P-third-reviewer-boundary.txt`                     | 3 of 3 caught, exit 0                                                                    |
| Z     | the baseline again                                                                                       | `Z-baseline-rest.txt`, `Z-baseline-pg.txt`          | 4 of 4 and 6 of 6 pass, exit 0                                                           |

The third review's two mutations whose text no longer occurs (`my-audit-authority-constant` and
`my-pg-no-agent-share-lock`) are ported into the suite with the same fault, as
`r4-ported-my-audit-authority-constant` (phase A) and `r4-ported-my-pg-no-agent-share-lock` (phase
B); both are caught. The reviewer's script is unchanged.

`results/verifier-mutations.json` is assembled from phases A and B (276 entries), since the script
writes it only when it runs every mutation itself.

**The four survivors** (phase A), each probed on an extraction of the commit and on a copy with the
fault applied (`../survivors/`; nothing is corrected):

- `r3-confirm-release-party-unchecked`: not equivalent; a gap of the tests (RV6);
- `r4-mf23-held-evidence-supports`: not equivalent; a gap of the tests (MF-23);
- `r4-mf24-submission-names-no-record`: not equivalent; a gap of the tests (MF-24);
- `r4-mf24-confirmer-party-to-what-is-taken`: possibly equivalent; in every case tried another check
  refuses the same confirmation; not established either way (MF-24).

The fourth review's 17 mutations are not in this run: they were re-run by the author with the
reviewer's own runner (`../../probes-4/author-rerun/`; `review/REVIEW-4.md`): 11 caught, 6 survive.
