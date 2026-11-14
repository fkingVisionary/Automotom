# Round 4: the model author's probes and records

- `round4-mutations-first-run.txt`: the first run of round 4's own mutations (26 of 35 caught); the
  nine survivors were given directed tests (`97ae94d`).
- `rv3-generated-upheld-details.ts`: the second review's `gen-upheld-audit` count, with each
  occurrence listed (OD-30 option, record status, what was removed, substance, authority).
  `node review/round4/rv3-generated-upheld-details.ts [seeds]`.
- `outputs/`: that probe at `e729b77`, and `review/round3/rv3-replay.ts` at `e729b77`
  (`node review/round3/rv3-replay.ts <absolute model dir>`), identical to
  `review/round3/rv3-replay-now.txt`.
- `probes-1-outputs/`: round 1's governance probes (`review/probes/p*.ts`, unchanged) at `e729b77`,
  each exit 0 (`node review/probes/<probe>.ts`). Against round 3's (`review/round3/probes-1-outputs/`)
  all are identical except `p5b` and `p5c`, where the proposal of an agent's refutation on an approved
  record now also names `execution:O1` (A39). The act is proposed for the human supervisor, as before.
