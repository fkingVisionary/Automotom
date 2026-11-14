# The third review's probes, re-run in round 4

Each probe of `review/probes-3/`, unchanged, run from `reference-models/p0-013`:
`node review/probes-3/<probe>.ts`, every one exit 0. These outputs are from `e729b77`, the commit of
the fourth review. The first round-4 run (`174a23f`) is in this directory's history. Against it, every
output is identical except:

- `h1-upheld-then-reconfirmed`: the comparison's known T7 count is 3 in every variant (was 1 or 2).
  It is one status difference persisting over three steps: the second oracle returns the record to
  review when the challenge is raised (T7), and the model keeps it qualified and blocks its gates.
  Nothing is unclassified, and the outcome is unchanged: the item stays refuted and a contradiction
  blocks.
- `h4-n5-not-equivalent`: the reference now also reports the dimension unsupported, because an
  estimate recorded after seeing the others adds no support (MF-22).
- `h6-survivor-scenarios`: one more check reports a surviving scenario, one step earlier (the
  comparison of execution views).

`pg-r3-attacks.txt`: `node --test --test-concurrency=1 review/probes-3/pg-r3-attacks.test.ts`, TMPDIR
unset, at `e729b77`: 10 of 10 pass, the same tests and results as the boundary author's round-4 run.
