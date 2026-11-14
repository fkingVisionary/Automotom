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
- `probes-1-outputs/pg-attacks.txt`: round 1's `review/probes/pg-attacks.test.ts`, unchanged, at
  `e729b77`, TMPDIR unset: 8 of 9 pass. H2 fails before its attack, at its own setup (`column "standing"
of relation "objections" does not exist`): it was written for round 1's schema. Since round 2,
  resolutions are append-only events. R13, which H1 and H2 reproduced, is tested against the current
  schema by `test/postgres/r-series.test.ts` (R13), which passes, and by the mutation
  `history-any-resolution-clears`. The probe is kept as it was.
- `outputs/postgres-verification.e729b77.txt`: every file of `test/postgres/`, alone, then the whole
  suite at the default seeds and with `MODEL_PG_SEEDS=60`, then the PostgreSQL probes, all at `e729b77`
  with TMPDIR unset (the commands are in RESULTS.md, section 9).
- `r2-cross-record-dissent-on-approved.ts`: after the fourth review, a variation of R2 through RX1 and
  RX3. On an approved record also held, one agent refutes the item recorded on another record that a
  dissent's corroboration rests on. Output at `e729b77` in `outputs/`: under every option the act is
  proposed for the human supervisor (it would end the dissent), the dissent stands, and the start is
  refused after the human supervisor releases the hold. Same-record control: the same. RX1 does not
  reach an approved record.
- `survivors/`: the survivors of the final mutation run at `e729b77`, each probed on an extraction of
  the commit (`orig`) and on a copy with the fault applied (`mutant`), to show it is not equivalent.
  Nothing is corrected.
  - `release-confirm-probe.ts`, for `r3-confirm-release-party-unchecked`. Under OD-30 (b), the held
    agent itself, or an agent related to it, confirms another's proposed release of a hold on it. The
    model refuses (`separation-of-duties`); the mutant applies it. Round 3's test made the confirmer
    a party to a protected record, which MF-24's broader check now refuses by itself. No test covers
    a confirmer who is related to the held agent but no party to the records the hold protects.
  - `mf23-probe.ts`, for `r4-mf23-held-evidence-supports`. After a confirmed hold on the contributor
    of a value's evidence, the model's values count neither for standing nor as support, and the
    qualification gate fails. On the mutant they still count as support, the gate passes and qualify
    is applied; the second oracle reports it (SCORED-T6). MF-23's directed test asserts standing only,
    and steps through no gate.
  - `mf24-probe.ts`, for `r4-mf24-submission-names-no-record`. P1, X's submitter, confirms K1's
    proposed submission. While the objection it would take away stands, the model and the mutant
    both refuse, because MF-24's broader check refuses P1 too. Once K1 has retracted that objection
    before the confirmation, the model refuses, and the mutant applies it and the first
    specification reports INV-O3. No test covers that order.
  - `mf24b-probe.ts`, for `r4-mf24-confirmer-party-to-what-is-taken`, the broader check itself. In
    every case tried, another check refuses the same confirmation: MF-24's test, and a predecessor's
    challenge that protects the confirmer's record, dismissed or upheld. The two outputs are
    identical, so this mutation may be equivalent; that is not established either way.
