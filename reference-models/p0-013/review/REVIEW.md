# Independent review of the reference model

One independent adversarial review, as the authorisation requires, of the model at `55acc4e` (the
code is identical at `e6e7a6e`, which only rewords text). The reviewer was one agent that had not
written the model, asked to construct attacks not already in the suite and to return findings
without correcting them. Its worktree was created at the wrong commit (`a0dda88`), so it extracted
`55acc4e` with `git archive` and worked on that copy; it made no commits.

**Nothing below has been corrected.** The model's code is as reviewed. What changed after the review
is only the reporting: the findings that the review defeats were classified again in
`src/findings.ts` (and so in `TRACEABILITY.md`), the review's findings were added there as R1 to R14,
and `RESULTS.md` states which of its claims the review contradicts. The review's report is model
output; the author re-ran every probe below against the reviewed code before recording anything.

## The probes

Copied unchanged from the reviewer's scratch area into `review/probes/`, with their import paths
adjusted to the new place and one loop's type widened so that the model's type-check accepts it
(`p1b.ts`; behaviour unchanged). They are evidence, not part of `pnpm test`. From
`reference-models/p0-013`:

```sh
node review/probes/<probe>.ts
node --test --test-concurrency=1 review/probes/pg-attacks.test.ts   # PostgreSQL 16
```

Each governance probe checks every step with the model's own oracle and prints the violations it
reported, which for the attacks below is none: that is part of the finding.

## Findings, as re-run by the author

| ID  | Severity   | What it breaks                              | Mechanism, policy            | Defect of                                                   | Probe                                                              | Re-run                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ---------- | ------------------------------------------- | ---------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | High       | O8, A4; C7, F-02, F-04 as prevented         | reference, recommended       | reference mechanism; oracle                                 | `p1-successor-merge.ts`, `p1b.ts`                                  | reproduced: an inherited challenge, request or dissent stops counting after the merge; X reaches `active-venture`; no violation reported                                                                                                                                                                                                                                     |
| R2  | High       | A3; the F-06 note                           | reference, OD-30 (a) and (b) | reference mechanism; oracle                                 | `p5b.ts`, `p5c.ts`, `p4-confirm-after-approval.ts`, `gen-audit.ts` | reproduced: under (b) a refutation confirmed by a second agent lifts `dissent:demand` on an approved opportunity and the venture starts; reported only as `POLICY:OD-30(b)`; under (c) refused                                                                                                                                                                               |
| R3  | High       | A3, O4; M15, F-02 as prevented              | reference, recommended       | reference mechanism; oracle                                 | `p7-service-withdraws.ts`, `gen-service-withdraw.ts`               | reproduced: the service withdraws its situation-gone challenge and its conflict; the approval becomes actionable; 3 cases in the model's own generated runs, none flagged                                                                                                                                                                                                    |
| R4  | High       | D9; M7 as prevented                         | reference schema             | documents (12.9); reference schema                          | `pg-attacks.test.ts` D1                                            | reproduced: `starts committed after the deadline: 1`                                                                                                                                                                                                                                                                                                                         |
| R5  | Medium     | D6, D7, D8                                  | reference schema             | documents (12.9 states no roles); reference schema; harness | `pg-attacks.test.ts` A1 to A6                                      | reproduced: borrowed txid passes the trigger and the orphan check; an update moves a reservation to a blocked opportunity; `SET CONSTRAINTS ALL IMMEDIATE` then deleting the T11 leaves 1 reservation and 0 transitions; `session_replication_role = replica` reproduces H3; an extra undebited reservation rides on a T11. A4 (savepoint re-arms the trigger) did not break |
| R6  | Medium     | M13 as prevented                            | reference, recommended       | reference mechanism; documents (12.5)                       | `p6-hold-on-verifier.ts`                                           | reproduced: `dependents of agent V2: []`, X starts; the item stays corroborated after the hold is confirmed                                                                                                                                                                                                                                                                  |
| R7  | Medium     | policy integrity: OD-11                     | both                         | model faithfulness                                          | `p3-siblings-family.ts`, `p3b.ts`                                  | reproduced: siblings counted as one family; the gate passes where OD-11 (a) blocks; the control blocks                                                                                                                                                                                                                                                                       |
| R8  | Medium     | T16, T3, category conditions; the OD-05 row | both                         | model faithfulness                                          | `p2-reopen-skips-triage.ts`, `p9-od05-unconfirmed.ts`              | reproduced: reject and reopen skip triage with a duplicate standing; under OD-05 (b) an agent funds investigations on an unconfirmed and on a prohibited category                                                                                                                                                                                                            |
| R9  | Medium     | O8 (another route around C7)                | both                         | model faithfulness                                          | `p11-merged-strongid.ts`                                           | reproduced: resubmitting a merged record's identifier creates a fresh record with no predecessor                                                                                                                                                                                                                                                                             |
| R10 | Medium     | O3                                          | reference                    | reference mechanism                                         | `p12-misc.ts` (b)                                                  | reproduced: a party's direct refutation is refused, but naming the item in another resolution refutes it                                                                                                                                                                                                                                                                     |
| R11 | Low–medium | T15, OD-33                                  | both                         | model faithfulness                                          | `p8-investigation-after-expiry.ts`                                 | reproduced: expired, investigation open, tasks start                                                                                                                                                                                                                                                                                                                         |
| R12 | Low–medium | O2; a new documents defect                  | both                         | documents (10.9 against 11.4); an unraised reading          | `p10-risk-at-ceiling.ts`                                           | reproduced: risk 3 at ceiling 3 gives no objection                                                                                                                                                                                                                                                                                                                           |
| R13 | Low        | the history oracle                          | harness                      | oracle                                                      | `pg-attacks.test.ts` H1, H2                                        | reproduced: a later row version hides an earlier violation                                                                                                                                                                                                                                                                                                                   |
| R14 | Low        | policy options and defaults                 | —                            | policy encoding                                             | `p12-misc.ts` (a)                                                  | reproduced (a): under OD-34 (b) a reviewer ends an approved investigation by rejecting the opportunity                                                                                                                                                                                                                                                                       |

The reviewer's own one-line suggestions, recorded and not applied: R1, resolve successors through
the canonical opportunity and compare subjects as well as keys; R2, route every agent act on an
opportunity approved for execution to the human, confirmations included; R3, refuse withdrawals by
the service; R4 and R5, let the service own the commit, or enforce the checks with privileges and with
triggers on update and delete, and force the txid; R7, aggregate by the relation, not by the root
ancestor; R8, implement T16's target states and the category conditions.

## What the reviewer tried that did not break

`SET CONSTRAINTS` inside a savepoint then rolled back (the commit still fails); a reservation for a
blocked opportunity beside a legitimate T11; a merge proposal confirmed after approval; a merge
proposal confirmed by its proposer or a relative; ageing rate evidence; determinism under shuffled
insertion; cross-opportunity citations and targets; merges regrouping blind values or submitters;
reassignment and the release of another agent's hold under (c); corroborating a rate item; a canonical
opportunity changing between lock and insert. Not covered: two pools locked in different orders
(each start reserves from one pool), commit-timestamp ties, and a reverse merge racing a start (the
PostgreSQL schema has no reversal).

The reviewer confirmed that the model's own checks pass as stated: the type-check, 117 of 117 tests,
`MODEL_PG_SEEDS=60`, the report, the six documented counterexample classes with the same first seeds,
and no violation outside the policy labels in the reference's generated runs. Its point is what those
checks cannot see.
