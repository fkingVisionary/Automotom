# Results

The design under test is P0-013 as committed at `471f0b3`; the documents are unchanged since.
"Documented" is that design as written; "reference" is this model's proposed mechanism.

- **Round 1** (`55acc4e` to `68f63b7`) built the model, which was then reviewed (R1 to R14).
- **Round 2** (`c2c680f` to `023c2e2`) added an independent specification and a privilege boundary.
  Its review (`review/REVIEW-2.md`) found RV1 to RV14. Round 2's results are in this file as it stood
  at `023c2e2`.
- **Round 3** (`29ea782` to `a330e91`) corrected RV1 to RV14 and commissioned a second oracle from an
  independent author. Its review (`review/REVIEW-3.md`) found RW1 to RW10, two of them high, and
  showed the corrections of RV2, RV3 and RV6 to be incomplete. Round 3's results are in this file as
  it stood at `a330e91`.
- **Round 4** (this round, from `cabd8c8`):
  - corrected the rule behind RW1 and RW2, not only their sequences, and the other RW findings;
  - had the second oracle's author extend it to evidence levels, values, dissents and execution;
  - had the boundary's author put architecture B under test, with the contribution graph (RW6) and
    the idempotency of a refused request (RW9);
  - corrected what the expanded oracle and the boundary's author found in the model (MF-18 to
    MF-27);
  - was reviewed again (section 11, `review/REVIEW-4.md`). It found one high defect (RX1: one verifier ends another agent’s dissent by refuting evidence recorded on another record), four medium and four low; they are returned uncorrected, and they reopen four findings this round had prevented.

Every result below comes from a run of the tests, scripts or probes named, at the commit given in
`docs/STATUS.md` (session 10), with its exact commands, seeds and exit codes. `TRACEABILITY.md` gives,
for each of the 143 findings, its rule, transition, actor, failure path, invariant, tests,
evidence and result, in the five classifications the round requires.

No document in `docs/` was changed but `docs/STATUS.md`. Architecture B and the proposed wording of
12.8 and 12.9 are for the human supervisor's review (`proposals/`); P0-013 is not amended.

| Deliverable (round 4, section 15)                    | Where                                                |
| ---------------------------------------------------- | ---------------------------------------------------- |
| 1. The corrected evidence-verification state machine | section 1, `VERIFICATION_STATE_MACHINE.md`           |
| 2. RW1 and RW2                                       | section 2                                            |
| 3. The expanded independent oracle                   | section 4, `src/oracle2/SPECIFICATION.md` section 14 |
| 4. RW6: contribution and hold propagation            | section 5                                            |
| 5. RW9: idempotency                                  | section 6                                            |
| 6. Every RV and RW finding                           | sections 3 and 8, `TRACEABILITY.md`                  |
| 7. Architecture B in the reference model             | section 7, `PRIVILEGE_BOUNDARY.md`                   |
| 8. The proposed 12.8 and 12.9                        | section 7, `proposals/12.8-12.9-architecture-b.md`   |
| 9. Adversarial and mutation results                  | section 9                                            |
| 10. The independent review                           | section 11, `review/REVIEW-4.md`                     |
| 11. Outstanding human decisions                      | section 12                                           |
| 12. Commits and branch                               | section 13                                           |

**Final status: see the end of this file.** P0-013 remains unapproved. Phase 1 remains locked. The
human reviewer retains final authority.

## 1. The rule, and the state machine

The third review found the corrections of rounds 2 and 3 incomplete in one place: decisions about
evidence. Both of its high findings (RW1, RW2) came from a later verification undoing an earlier
decision, and from the first specification sharing the reading that let it. Round 4 corrected the
rule, not the two attacks. The rule is in `VERIFICATION_STATE_MACHINE.md`:

- **Seven things kept apart:** an item's verification level; agreement; disagreement; refutation; a
  person's decision; whether an objection stands; whether an approval can be acted on.
- **A decision lasts until it is decided again.** A person's record is undone only by a person's
  later record. An agent's refutation, or one an upheld challenge wrote, is undone only by a
  reinstatement, itself a decision under rule 4. Nothing an agent records later undoes either.
- **A confirmed proposal is the confirmer's decision, for decisions only.** What the human
  supervisor confirms is a person's record, naming the agent who proposed it. A contribution (an
  assessment, a submission, evidence, a challenge, a hold, a request) stays its author's (MF-26).
- **Disagreement with a decision is a contradiction, not a level.** An agent's finding that
  contradicts a decision in effect is recorded and changes nothing by itself. The service raises a
  blocking contradiction against the item, at most one standing per item. Upholding it decides for
  the finding; dismissing it leaves the decision. Only the human supervisor settles it when a
  person's record is involved, or when the opportunity is approved.
- **"Upheld" has one meaning.** It refutes the disputed evidence and never raises a level. An agent's
  "upheld" that ends an objection without applying what it names is compared under rule 4 like any
  other end. Undoing an upheld challenge's refutation counts as ending that challenge.
- **Lineage of evidence.** A computation is no better supported than its weakest parent, is refuted
  while a parent is, and rests on its parents' sources and contributors, unless a person decided it.
  It corroborates another item only if it was not worked out from that item, and only through
  parents independent of it that count (MF-21; CORROBORATION-LINEAGE in RD-O4).
- **Only the human supervisor restores execution eligibility** on an approved opportunity (A39). An
  agent's act after which an approval that could not be acted on can be is recorded as proposed,
  naming `execution:<opportunity>` and every objection it would end, under every option of OD-30.

**Was C1's "drop to claimed" right? No, and neither was its correction.** 9.3 as written ("if
verifiers disagree, the item is claimed") lets any later confirmation take a refutation's effect away:
C1. Rounds 2 and 3 kept the item's base level instead, which let one later confirmation outweigh a
refutation the human supervisor had confirmed: RW1 and RW2. A disagreement is now a contradiction to
be decided, by the authority the decision it contradicts needs. The documented mechanism keeps 9.3 as
written (tested), so the defect it shows stays visible.

The document gives every transition of an item (21) with its initial state, trigger, who may make it,
the evidence required, the resulting state, and its effect on objections, on the approval and on
execution eligibility, and whether the human supervisor is needed. It also covers values (measured,
derived, estimated; conflicting and dissenting estimates), execution eligibility, and what it does not
settle (RD-R4).

Seven mechanism flags hold the documented behaviour for comparison (`src/governance/policy.ts`),
each `true` under the documented mechanism and `false` in the reference:
`refutationUndoneByLaterRecord`, `confirmedProposalIsProposers`, `resolvedConflictNeverReturns`,
`partyCheckedOnOwnRecordOnly`, `computationIgnoresParents`, `partyByCurrentPlacementOnly` and
`agentsRestoreExecution`.

## 2. RW1 and RW2

The reviewer's probes were run again, unchanged, against the corrected model; their outputs are in
`review/probes-3/outputs-round4/`, next to the originals.

| Probe | Round 3                                                                                           | Round 4                                                                                                                                          |
| ----- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `h1b` | the refutation the human supervisor confirmed is V4's; V2 confirms; W starts, under (a), (b), (c) | the refutation is the human's; after V2's confirmation the item stays refuted, a contradiction stands, the start is refused, under (a), (b), (c) |
| `h1c` | a conflict the supervisor settled never returns; qualification applies                            | the item stays refuted, a contradiction stands, qualification is refused                                                                         |
| `h1`  | V4 upholds, then confirms; the challenge is gone with nothing changed; the gate passes            | the item stays refuted; a contradiction stands; the gate is blocked, under (b) and (c)                                                           |

Directed tests (`test/governance/round4.test.ts`; each follows both oracles at every step):

- **RW1 exactly, under OD-30 (a), (b) and (c).** The human supervisor confirms an agent's upheld
  refutation on an approved opportunity; one verifier then confirms the item. The item stays refuted,
  a contradiction stands, and the start is refused.
- **Several later confirmations by several verifiers:** one contradiction, the item stays refuted.
- **New contradictory evidence:** a confirmation citing a new, independent capture is recorded and
  reviewed, not applied.
- **The human supervisor dismisses the contradiction:** the refutation stands and nothing starts.
- **An agent refutes an item a person verified:** recorded and reviewed, not applied.
- **RW2 exactly, under each option:** an agent's upholding then confirming leaves the item refuted.
- **Several agents, and repeated upholding and confirming:** the item stays refuted, and every act
  stays on record.
- **On an approved opportunity the reinstatement is the human supervisor's alone,** also after the
  item was moved off that record before the approval.
- **A settled conflict returns** when the refuted side is reinstated (MF-18 was found here).
- **Evidence-level reversal through a merge:** a merge and its reversal change no item's level or
  refutation.

The first specification now reports what round 3's model did (`test/oracle/round4-oracle.test.ts`):
a refutation the human supervisor confirmed recorded as an agent's (INV-HUMAN-DECISION), a record
changed or removed (INV-HISTORY), a reinstatement that undoes an upheld challenge without its
authority (INV-UNDONE), on an approved opportunity (INV-A-HUMAN).

## 3. RW3, RW4, RW8 and the rules whose removal went unnoticed (RW5, RW7)

**RW3.** Rule 2 follows lineage for every act about an objection: a resolution and its confirmation
are judged against every record the challenge protects; a verification against the item's record,
its lineage, and whatever a standing objection resting on the item protects. `h2` and `h2b`, run
again, are refused (`separation-of-duties`) under every option of OD-30. It does not reach a dissent
whose support rests on the item through a corroboration, or through a computation, recorded on
another record (RX1); and the removal of its last branch is noticed by no test (RX7). RW3 is
therefore REPRODUCED — CORRECTION INCOMPLETE.

**RW4.** The classification of disagreements with the second oracle is causal. A judgement of an act
is weighed against the records and the oracle's view as they stood before the act (an act that ends
an objection leaves no trace of it after), and it is A2 only where the reversal is the cause:

- a party finding, if the agent is a party only to records the reversal separated and the model no
  longer protects;
- a hold finding, if the suspended record is among a hold's separated extras;
- a gate refusal, if every objection the oracle counts against the record reaches it that way;
- never an over-strict refusal.

`h3`, run again: both of the reviewer's mutants are reported after the reversal, where they were
hidden. Narrowness tests in `test/governance/oracle2-compare.test.ts` check each rule both ways. The
fourth review found round 4's own classes broader than their readings (A32, A33, STRICTER and the
execution SCOPE rule: RX1, RX3, RX5), so RW4 is REPRODUCED — CORRECTION INCOMPLETE.

**RW8.** A merge that upholds a possible duplicate is audited (`act: "merge"`); a confirmed proposal
is audited as the confirmer's decision, naming the proposer; an agent's confirmation carries the
authority `second-party-under-od30`; `triage` is given only to the service's possible duplicates.
`h5`, run again, shows all four.

**RW5 and RW7.** Each rule the reviewer's mutations removed unnoticed now has a directed test that
asserts it: a contributor's legal concern blocks at once; the deadline at T11; rule 2 through a hold's
lineage; moving an objection off an approved opportunity; an upheld against an item already refuted
(model and specification); N5 under the documented mechanism (the estimator's later estimate does not
replace its earlier one); N21 (a confirmer needs the act's permission). In the final mutation run
(section 9), N5, N21 and each of the reviewer's seven are caught, so RW7 is REPRODUCED AND PREVENTED.
RW5 is not: the same gap recurs in variations, in the fourth review (RX5, RX7) and in four survivors of
the suite's own mutations, so it stays REPRODUCED — CORRECTION INCOMPLETE (the authorisation's section
9).

## 4. The expanded oracle

**Who wrote it, from what.** The second oracle's author, who wrote neither the model nor the first
specification, extended `src/oracle2/` from the documents, the supervisor's round-4 requirements,
the record vocabulary and the interface (`src/oracle2/interface.ts`, which this round extended with
views of items, values, dissents and execution). It wrote the extension's specification first
(`src/oracle2/SPECIFICATION.md`, section 14), with 29 new decisions (A28 to A56), each with the
alternative it rejected. It read neither the model's rules nor the first specification;
`test/oracle2/independence.test.ts` still checks that it imports neither. It disclosed two reads
outside its brief: `policy.ts` returned the `Mechanism` type, which it did not use, and the preface of
`review/REVIEW-3.md`.

**What it now models**, by its own rules:

- every item's level and refutation: the four rules of 9.3, records fixed when written (A30), a held
  refutation as no disagreement (A31), refutations held by fixpoint (A32), computations' lineage
  (A33);
- what "upheld" applies (A37), the confirmer as decider (A28), adjudicated refutations that no later
  confirmation undoes (A29), contradictions and their review (A34 to A36);
- which values count for standing and for support (10.4's blind rule, own figures, replacement,
  holds, rates), dissents and their kinds (A44 to A47), conflicts that must be raised and must
  return (A46, A48);
- the gates' scored conditions and whether a venture may start (A38, A55), and that only the human
  supervisor restores an approved opportunity's eligibility (A39).

Its view gives, after every step, each item's refutation and level, each value's standing and
support, each standing dissent with what it protects, and each approved record's execution. The
bridge compares all of them with the model's (`src/bridge/oracle2.ts`, `compareViews`), as well as the
objections, canonical records and statuses compared since round 3.

**Its own attack tests** (`test/oracle2/evidence-attacks.test.ts`, `evidence-values.test.ts`; 79
oracle tests in all) carry the outcomes a wrong model would give: RW1 exactly under each OD-30
option, with several confirmations, with new contradictory evidence and as `h1b` (it reports
`EXECUTION-ALLOWED` and `HUMAN-DECISION-UNDONE`); RW2 exactly, with several agents and repeated
(`SCORED-T6`, `REFUTATION-UNDONE`); a contradiction after a human decision, a level reversal through
a merge, C1's concern, staleness, computation lineage, conflicts that must return, and controls. A
scratch run by its author removed A28, A29 and A31 in turn: each removal fails the tests of its own
rule.

**What it found** in the model, step by step over 150 generated runs, that the model and the first
specification shared (section 8): MF-21, MF-22, MF-23, MF-24 and MF-26, and MF-20 earlier in the
round. Each is corrected in both, with a directed test and mutations. In the final mutation run,
mutations that remove part of MF-23's and MF-24's corrections survive, so those two are REPRODUCED —
CORRECTION INCOMPLETE (section 9). MF-26 was the model author's
own error in correcting RW1: the oracle's evidence views caught a correction that broke something
else.

**What it got wrong**, and what was done:

- Its corroboration read the second item's state before evidence lineage, so a computation refuted
  through its parent still corroborated (four runs). Returned to its author with the cases; corrected
  by its author in its own code (9df8219, e87bb20). The model's reading is 9.3's.
- MF-27 (a hold that does not reach a record whose values cite evidence moved by a reassignment) is
  shared by the model, the first specification and the oracle. The boundary's author found it from
  the contribution graph. It is corrected in the model and the first specification, and not in the
  oracle, which is its author's: the comparison does not watch that rule.

**The comparison, and its classification.** A difference of views is explained from its root, in
`src/bridge/explain.ts`. A difference of an item is explained by a reading of that item's own records;
whatever rests on the item (a computation, a value, a dissent, an approval) inherits its cause; a
value's own readings are checked on the value's own records. Every rule checks its reading's
circumstances in the model, and `test/governance/explain-narrow.test.ts` shows each one both ways:
once where the circumstances hold, and once where they do not and the same difference is forced
through a hand-made view, which stays unclassified. Ten mutations broaden one rule each (`r4-bridge-*`
in `scripts/mutations/oracle2.ts`); each is caught (section 9).

That does not make the rules narrow enough. The fourth review found four broader than the readings
they stand for, each explaining a real defect away:

- A32 hid a removal across records (RX1, `q2c`);
- A33 hid an ignored refutation by the human supervisor (RX5);
- STRICTER labelled a case where the model is the less strict (RX3);
- the execution SCOPE rule can be broadened unnoticed (RX5).

| Over 150 generated runs                   | Unexplained events |
| ----------------------------------------- | ------------------ |
| The views compared, before any of this    | 56,106             |
| After MF-21 to MF-24, MF-26 and the rules | 0                  |

**The readings that remain** (RD-O4, for the supervisor), each with its two sides:

| Reading                | The model                                                                                                         | The second oracle                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| A29                    | a verifier's own refutation stays; a later confirmation is reviewed as a contradiction                            | verifiers disagree: the item is `claimed`, flagged for a person (9.3 as written)                   |
| A32                    | a single refutation applied when no objection rested on the item stays in effect                                  | held, while an objection that would stand without it rests on the item                             |
| A33                    | a person's decision about a computation outranks its parents                                                      | the parents cap and refute it                                                                      |
| A39                    | an agent's act that by itself makes an approved record's approval actionable waits for the human supervisor       | an act that makes the execution gate's scored conditions pass waits for them, whatever else blocks |
| A42                    | a contributor's first non-blind value, then less favourable revisions, counts for standing                        | the latest, while none was blind                                                                   |
| A43                    | a contributor related to a submitter counts as the submitter (10.4, "one assessment")                             | only the submitter itself                                                                          |
| A45                    | under rate evidence, the latest rate observed within two days on the value's record                               | the latest rate recorded                                                                           |
| A46                    | a service conflict whose side stops counting stays, blocking, until resolved (10.6 point 4)                       | reduced: the act is rule 4's and names it                                                          |
| A47                    | a change of a dissent's kind is a weakening under every policy                                                    | only where estimates may outvote an estimated dissent                                              |
| CORROBORATION-CHECK    | only an `independent-source` check corroborates                                                                   | any confirmation against a valid second item                                                       |
| CORROBORATION-LINEAGE  | a computation corroborates only through parents independent of the item that count (source, party, rating, holds) | its parents read only for a cycle and for their level                                              |
| DUPLICATE-UPHELD       | an upheld duplicate challenge against a value leaves it out (10.7)                                                | an upheld duplicate is a merge, and leaves nothing out                                             |
| ESTIMATE-WITH-FACT     | an estimated dissent blocks a dimension that agreeing facts support                                               | estimates are used only where no fact is (10.5 steps 2 and 4)                                      |
| LINEAGE-SOURCE         | a computation rests on its parents' sources and holds                                                             | on its own source only                                                                             |
| SCOPE (derived values) | a derived value its calculation does not give is recorded and counts nowhere                                      | refused at intake (10.3's table), so the oracle takes the stated amount                            |
| SCOPE (A55)            | the deadline, the validity of an approval and the same-inputs condition decide T11                                | not in the vocabulary: taken as met                                                                |

In every reading but three, the model's is the stricter, or the one the documents state. A32 and A45
decide neither way, and in A39 the model is the less strict (RX3).

**What is still not independent:**

1. **The vocabulary and the interface.** Both sides read the same record types, and the model's
   author wrote the interface's new views.
2. **The classification of disagreements**, which is the model author's. It is narrowed by tests and
   by mutations, and the reviewer was asked to attack it (section 11).
3. **MF-27's rule**, which all three verifiers missed.
4. **The supervisor's round-4 requirements**, which both authors read from the same text.
5. **Its reading of evidence levels.** The fourth review judged it a shared reading, not an
   independent one (section 11). Its central rules were read through the vocabulary the model's
   author added (`cabd8c8`). On the points RW1 and RW2 turn on, it repeats the model's reading. It
   found MF-21 to MF-26 as a second implementation would; its agreement on RW1 and RW2 is weak
   evidence.

## 5. RW6: the contribution graph and the propagation of holds

**In the boundary** (its author's; PRIVILEGE_BOUNDARY.md, "The contribution graph"):
`gov.dependency_set(ids, as_of)` gives, for the members of one canonical record, every hold subject
that suspends them: the records themselves; every agent that filed a submission on them,
contributed evidence they use, or assessed a value they use; and the source of every evidence item
they use. "Use" follows derived values' inputs, citations and computations' parents at any depth,
wherever recorded, and submissions where their latest reassignment put them. Every record counts,
counted or not. With `as_of`, only what was committed by then. One definition serves the single
suspension check of T8, T10, T11, T17 and reassignment, the shared locks of 12.9 point 5, and the
history check, which reads it as it stood at each start's commit.

Tested (`test/postgres/contribution-graph.test.ts`, 49 tests): a direct submission; evidence only;
values; derived values; several records citing the same evidence; reassignment; merges;
replacement; holds placed before and after T10; T8. Each use too: suspension, shared locks (a hold
waits for the start), the second line (40001) and the history check. The reviewer's `PA`, re-run
unchanged: refused (`hold`) under A and B, nothing for the history check to report.

**In the model:** `dependents()` follows a computation's parents, evidence, verifications,
assessments, reassignments and merges, and (MF-27) the records whose values cite the evidence wherever
it now is. Directed tests (`round4.test.ts`, "RW6 in the model") show a hold reaching each kind of
contribution, before an approval (it is refused) and after (the start is; the approval stands).

**Not covered:** the item a corroboration was made against, when it is recorded on another record. A
provisional hold on its source or its contributor suspends nothing in the model, either
specification or the boundary, and the venture starts (RX2). RW6 is therefore REPRODUCED — CORRECTION
INCOMPLETE.

**Open:** the hold policy (OD-30's release option, OD-33). The boundary does not model scores, so a
confirmed hold on a source or an agent keeps refusing (fails closed) where the design continues on
what remains (the proposal's choice E).

## 6. RW9: idempotency of a refused request

The semantics (PRIVILEGE_BOUNDARY.md, "Idempotency and decisions"):

- **The key identifies a request**, one per requester and key. The same key with other contents is
  refused (`idempotency-key-reused`) and changes nothing.
- **Each filing is an ask**; the authority decides one ask at a time, under the request's lock, and
  records each decision.
- **A start binds the request.** A replayed filing or processing returns it and writes nothing.
- **A refusal answers its ask and binds nothing.** Processing again without a new ask returns the same
  refusal; filing again under the same key is a new ask, decided afresh on what is committed then. A
  refusal therefore never prevents a legitimate retry.
- **An error answers nothing.** It is recorded; the ask stays pending for the next processing. A
  statement timeout or cancel inside the decision is now trapped and recorded (`error: 57014`).

Tested (`test/postgres/idempotency.test.ts`, 17; `requests.test.ts`, 7): success; refusal; a retried
refusal; a retry after the block is resolved; concurrent identical requests (one start, one
reservation); the same key with different contents; rollback; termination of the backend mid-call and
before commit; a failed commit (a deferred unique constraint). No duplicate start or reservation in
any of them. What is written in which transaction is tabled in PRIVILEGE_BOUNDARY.md. The reviewer's
`PC`, re-run: the retry is accepted where round 3 gave 23505.

Not recorded in the database: a filing whose own transaction venture management aborts; a refusal
through the authority's direct entry points; an attempt cut short outside the decision (termination,
crash, failed commit, a cancel while waiting for the request row). Nothing is reserved or bound in any
of them.

The fourth review found the requests' identity weaker than documented (RX8). A filing of the same key
while the authority decides the pending ask becomes, after the refusal, a second ask. A request names
only an opportunity, so one refused before any approval starts the record it was later merged into.
Neither made a second start.

## 7. Architecture B, and the proposed wording of 12.8 and 12.9

Architecture B is the boundary under test; A stays as a tested comparison. Property by property
(PRIVILEGE_BOUNDARY.md, "The properties the supervisor requires"):

| Property                              | Shown by                                                                                                                                                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 The authority owns the transaction | venture management can execute only `request_start` and `start_request_status` (checked against the catalog); every other function 42501; it cannot undo a start; the authority commits as soon as it decides          |
| P2 Enforced isolation                 | every entry point refuses at REPEATABLE READ, SERIALIZABLE and READ UNCOMMITTED, under A and B; the authority's own session, given another level by five methods, refuses and records nothing; the second line (40001) |
| P3 Restricted caller privileges       | no table privilege for any role (catalog), the catalog audit, shadowing tests including one by the authority's own session                                                                                             |
| P4 Protected reservation              | the R5 attacks fail; competing starts never exceed the pool; concurrent processing of one request reserves once                                                                                                        |
| P5 Protected start recording          | the start row names its request and its checks; one start per request and per kind per opportunity; one answer per ask                                                                                                 |
| P6 Atomic commit or rollback          | a rollback, a termination mid-call and before commit, a failed commit: nothing left behind                                                                                                                             |
| P7 Canonical locking                  | concurrent merges; two concurrent reassignments of one submission                                                                                                                                                      |
| P8 Governance revalidation            | holds and objections committed while a start waits are seen, through the graph too, before and after T10                                                                                                               |
| P9 Auditable decisions                | a start, a refusal, an error and a refusal before any check each record requester, key, ask time, decider, decision time, everything checked, outcome and start; under A a refusal leaves no record                    |

The fourth review found three gaps against these properties:

- the contribution graph has no corroboration edge, so P8 misses a hold on a corroborating item's
  source or contributor (RX2);
- a request names only an opportunity, and a filing during a decision becomes a new ask (P5, P9; RX8);
- no test notices if T10 or a reassignment stops taking the shared locks of 12.9 point 5 (P7; RX7).

None of them made a second start or reservation.

The proposed replacement wording of 12.8 and 12.9 is in `proposals/12.8-12.9-architecture-b.md`, for
the supervisor's review, with every change against the current text, the property each preserves,
the consequential changes elsewhere, and the choices left open (A to E: the owner of T8, how the
venture is created, errors, re-deciding a refusal, confirmed holds). `docs/` is unchanged. Architecture
B is a design direction, not an implementation: P0-013 remains unapproved.

## 8. Every RW and RV finding, and the new defects

The reproductions were run again at `e729b77` (the reviewed commit), unchanged: the third review's
probes into `review/probes-3/outputs-round4/`, the second review's into `review/probes-2/outputs-round4/`.
A finding is classified prevented only where its own reproduction, and the variations listed, now
fail for the reason the correction gives, and removing the correction is noticed (section 9).

| ID   | Severity | Round 4                            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---- | -------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RW1  | High     | REPRODUCED AND PREVENTED           | `h1b`, `h1c` (section 2); directed tests under OD-30 (a), (b), (c), with several confirmations, new contradictory evidence and the human supervisor's dismissal; the second oracle's own RW1 tests; INV-HUMAN-DECISION                                                                                                                                                                                                                |
| RW2  | High     | REPRODUCED AND PREVENTED           | `h1` under (b) and (c), and its sequence under (a) (the item stays refuted, a contradiction blocks); directed tests with several agents and repeated upholding and confirming; the second oracle's own RW2 tests                                                                                                                                                                                                                      |
| RW3  | Medium   | REPRODUCED — CORRECTION INCOMPLETE | `h2`, `h2b` refused (`separation-of-duties`) under every option; MF-24 extends rule 2 to confirmations of a proposed submission or retraction. Not through a corroboration or a computation recorded elsewhere (RX1); a branch unwatched (RX7)                                                                                                                                                                                        |
| RW4  | Medium   | REPRODUCED — CORRECTION INCOMPLETE | `h3`: both of the reviewer's mutants reported; narrowness tests of every rule both ways; the mutations that broaden a rule are caught. Round 4's own classes A32, A33, STRICTER and SCOPE are too broad (RX1, RX3, RX5)                                                                                                                                                                                                               |
| RW5  | Medium   | REPRODUCED — CORRECTION INCOMPLETE | a directed test for each of the seven rules; the reviewer's seven caught in the final run (section 9). The same gap recurs: RX5, RX7, and four survivors of the suite's own mutations (section 9)                                                                                                                                                                                                                                     |
| RW6  | Medium   | REPRODUCED — CORRECTION INCOMPLETE | the boundary's contribution graph (section 5); the model's `dependents()`; MF-27; the reviewer's `PA` refused under A and B. Not through a corroborating item recorded elsewhere (RX2)                                                                                                                                                                                                                                                |
| RW7  | Low      | REPRODUCED AND PREVENTED           | `h4` (the reference blocks in every case; the documented mechanism's estimator rule is asserted); the suite's `N5-estimator-most-favourable-value`, caught in the final run by its directed test (section 9)                                                                                                                                                                                                                          |
| RW8  | Low      | REPRODUCED AND PREVENTED           | `h5`: the merge's audit entry, the confirmer as decider naming the proposer, the authority labels, `triage`                                                                                                                                                                                                                                                                                                                           |
| RW9  | Low      | REPRODUCED AND PREVENTED           | section 6; the reviewer's `PC` accepted on retry                                                                                                                                                                                                                                                                                                                                                                                      |
| RW10 | Low      | REPRODUCED — CORRECTION INCOMPLETE | round 3's statements were corrected in its results (`a330e91`); the draft of these results again stated more than the runs show (RX9). This file states each limit with the finding that sets it                                                                                                                                                                                                                                      |
| RV1  | Critical | REPRODUCED AND PREVENTED           | `pg-isolation` and `pg-boundary-attacks` P1, re-run at `e729b77` (`review/probes-2/outputs-round4/`): `pg-boundary-attacks` 11 of 11; `pg-isolation` 5 of 7, its two failures being its own wait step, since under B the authority now refuses at once; isolation enforced under A and B                                                                                                                                              |
| RV2  | High     | REPRODUCED AND PREVENTED           | `g1b` re-run, identical to round 3 (every resolution proposed or refused, no start, under (a), (b), (c)); RW1; A39; the directed test of a move off an approved opportunity, and the reviewer's `my-approved-lineage-move-ignored` caught (section 9). The fourth review's attacks on approved records (`q7`, `q8`) and the author's variation through RX1 (`review/round4/r2-cross-record-dissent-on-approved.ts`) found no reversal |
| RV3  | High     | REPRODUCED — CORRECTION INCOMPLETE | see below                                                                                                                                                                                                                                                                                                                                                                                                                             |
| RV4  | High     | REPRODUCED AND PREVENTED           | `g4` re-run, identical                                                                                                                                                                                                                                                                                                                                                                                                                |
| RV5  | Medium   | REPRODUCED AND PREVENTED           | `g2` (G2) re-run, identical                                                                                                                                                                                                                                                                                                                                                                                                           |
| RV6  | Medium   | REPRODUCED — CORRECTION INCOMPLETE | `g5` re-run, identical; RW3; MF-24; the directed test of rule 2 through a hold's lineage, and the reviewer's `my-hold-party-no-lineage` caught (section 9). The suite's `r3-confirm-release-party-unchecked` survives: no test covers a confirmer related to the held agent and no party to what the hold protects (`review/round4/survivors/release-confirm-probe.ts`)                                                               |
| RV7  | Medium   | REPRODUCED AND PREVENTED           | `g6` re-run, identical                                                                                                                                                                                                                                                                                                                                                                                                                |
| RV8  | Medium   | REPRODUCED AND PREVENTED           | `pg-boundary-attacks` P2 and `s8-approved-merged`, re-run at `e729b77` (`review/probes-2/outputs-round4/`): 11 of 11 and 1 of 1                                                                                                                                                                                                                                                                                                       |
| RV9  | Medium   | REPRODUCED AND PREVENTED           | `pg-boundary-attacks` P3, re-run at `e729b77`; the history check reads merges as committed                                                                                                                                                                                                                                                                                                                                            |
| RV10 | Medium   | REPRODUCED AND PREVENTED           | the second review's mutations, in the suite (`scripts/mutations/review2.ts`; section 9)                                                                                                                                                                                                                                                                                                                                               |
| RV11 | Medium   | REPRODUCED AND PREVENTED           | `g8` re-run: after the human supervisor confirms the refutation, a verifier's later confirmation leaves the item refuted in the model and the first specification, with no violation. Round 4's rule supersedes 9.3's "claimed" (section 1); the documented mechanism keeps 9.3 as written                                                                                                                                            |
| RV12 | Medium   | REPRODUCED AND PREVENTED           | `g2` (G3) re-run, identical                                                                                                                                                                                                                                                                                                                                                                                                           |
| RV13 | Low      | REPRODUCED AND PREVENTED           | `pg-boundary-attacks` P4, re-run at `e729b77`; under B the execution authority owns T8                                                                                                                                                                                                                                                                                                                                                |
| RV14 | Low      | REPRODUCED AND PREVENTED           | corrected in round 3's results                                                                                                                                                                                                                                                                                                                                                                                                        |

**RV3, what remains.** An "upheld" that applies nothing is compared under rule 4 as the end it is
(round 3), and every round-4 attack on it fails: RW2's sequence under every option, an upheld against
an item already refuted, the 15 occurrences recorded in round 2 (`review/round3/rv3-replay-now.txt`,
replayed identically at `e729b77`: 9 proposed, 3 refused by rule 2, 3 applied under (a)). But under
OD-30 (a), whose definition is "one holder of the permission who is not a party", an agent's
"upheld" of another agent's blocking challenge against the opportunity, which applies nothing,
still ends it at once, as that agent's dismissal would. In the reference's 150 generated runs this
happens 8 times, each under (a), with no substance and the authority `verify-not-party`, none on an
approved opportunity (`gen-upheld-audit`, re-run). The round-4 authorisation says that "an action
that applies no substantive resolution must not terminate a blocking challenge". That holds under (b)
and (c), where the act is proposed, and on an approved opportunity under every option, where it is
the human supervisor's (A39). It does not hold under (a). The documents do not say what upholding a
challenge against the opportunity changes, and the design recommends never (a). Both are the human
supervisor's to decide (section 12); this round does not settle them. C3 and F-02 are classified with
it.

**Findings whose classification round 4 changed:**

- **From REPRODUCED — CORRECTION INCOMPLETE (round 3) to REPRODUCED AND PREVENTED:** RW1 and RW2
  (section 2); RW7 (N5 caught); RW8 (section 3); RW9 (section 6); RV2 and R2 (RW1, A39; the fourth
  review's attacks on approved records and the author's variation through RX1 found no reversal).
- **From REPRODUCED AND PREVENTED to REPRODUCED — CORRECTION INCOMPLETE:** C4, through RX1.
- **Corrected this round and reopened by the fourth review**, so still REPRODUCED — CORRECTION
  INCOMPLETE: RW3 (RX1, RX7), RW4 (RX1, RX3, RX5) and RW6 (RX2).
- **Still REPRODUCED — CORRECTION INCOMPLETE:** RW5 (variations survive), RW10 (RX9), RV3, C3 and
  F-02 (OD-30 (a), below), RV6 (a survivor of the final run).
- **New:** MF-18 to MF-24, MF-26 and MF-27 (the table below); RD-R4 and RD-O4, UNRESOLVED — HUMAN
  POLICY DECISION (section 10); RX1 to RX9, each REPRODUCED — CORRECTION INCOMPLETE (section 11).

In all, 143 findings (`TRACEABILITY.md`): 82 REPRODUCED AND PREVENTED, 21 REPRODUCED — CORRECTION
INCOMPLETE, 27 UNRESOLVED — HUMAN POLICY DECISION, 10 NOT REPRODUCED and 3 UNRESOLVED — TECHNICAL
LIMITATION.

**Defects the round's own verification found in the model** (each corrected, with a directed test and
mutations that remove the correction; each with the verifier that found it):

| ID    | Severity | Defect                                                                                                           | Found by                                                                                       |
| ----- | -------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| MF-18 | Medium   | Upholding a service conflict also left out the value it names as its target, and counted that as substance       | the directed test of RW1's conflict variation; the model and the first specification shared it |
| MF-19 | Medium   | Party status counted a contribution only where it is now                                                         | the second oracle (seeds 27, 106)                                                              |
| MF-20 | Medium   | Completing a lead recorded no submission                                                                         | the second oracle (seed 89)                                                                    |
| MF-21 | Medium   | A corroboration counted while its second item, or what that item was worked out from, no longer counted          | the second oracle (49 of 150 runs; the lineage cases after its own correction)                 |
| MF-22 | Medium   | A value recorded after seeing the others added support                                                           | the second oracle                                                                              |
| MF-23 | Medium   | A value kept counting while its evidence was out of the scores under a confirmed hold                            | the second oracle                                                                              |
| MF-24 | High     | Rule 2 did not reach a confirmation of a proposed submission or retraction                                       | the second oracle (seed 34)                                                                    |
| MF-26 | High     | A confirmed contribution was recorded as the confirmer's: introduced by this round's own first correction of RW1 | the second oracle                                                                              |
| MF-27 | Medium   | A hold did not reach a record whose values cite evidence a reassignment moved elsewhere                          | the boundary's author, from the contribution graph; all three verifiers shared it              |

MF-23 and MF-24 are REPRODUCED — CORRECTION INCOMPLETE: the model's correction stands, but a mutation
that removes part of it survives the final run (section 9). The other seven are REPRODUCED AND
PREVENTED. MF-25 was not assigned: its candidate turned out to be a reading (SCOPE). Three of these are
interactions between the round's corrections: MF-18 (the lasting refutation and the service's
conflicts), MF-26 (the confirmer as decider and contributions) and MF-27 (the contribution graph and
reassignment).

## 9. Adversarial and mutation results

Every command below was run at the commit named, with the exit code given. PostgreSQL runs had
`TMPDIR` unset. `MODEL_SEEDS`, `MODEL_PG_SEEDS` and `MODEL_SHRINK` are the seeds of the generated runs,
the boundary's schedules, and whether a failure is shrunk.

| Check                                                                                                                                                                                                                                                                    | Commit                               | Command                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model install and type-check, fresh clone                                                                                                                                                                                                                                | `ce7831a`                            | `CI=true pnpm install --ignore-workspace --frozen-lockfile`; `pnpm run typecheck`                                                                                                                     | exit 0; exit 0                                                                                                                                                                                                                                                                                            |
| Model tests: the governance model, the R-series, the RV and RW directed tests, round 4's directed tests, both oracles and the comparison, properties, documents, and the PostgreSQL boundary (A and B, privilege, isolation, schedules, contribution graph, idempotency) | `ce7831a`, the same fresh clone      | `env -u TMPDIR MODEL_SEEDS=150 MODEL_PG_SEEDS=12 pnpm test`                                                                                                                                           | 644 of 644 pass (139 suites) in 642 s, exit 0                                                                                                                                                                                                                                                             |
| Concurrent schedules, larger                                                                                                                                                                                                                                             | `ce7831a`                            | `env -u TMPDIR MODEL_PG_SEEDS=60 node --test --test-concurrency=1 --test-timeout=1800000 test/postgres/boundary-history.test.ts test/postgres/history.test.ts test/postgres/history-check.test.ts`    | seeds 1 to 60 for each harness: 17 of 17 pass in 144 s, exit 0                                                                                                                                                                                                                                            |
| PostgreSQL, file by file and the whole suite                                                                                                                                                                                                                             | `e729b77`, a clean extraction        | each of the 14 files of `test/postgres/` alone, then all of them, then all of them with `MODEL_PG_SEEDS=60`; `node --test --test-concurrency=1` with `--test-timeout=300000` (`600000` with 60 seeds) | every file exit 0; 242 of 242 in 276 s, and 242 of 242 in 373 s, exit 0 (`review/round4/outputs/postgres-verification.e729b77.txt`)                                                                                                                                                                       |
| Report                                                                                                                                                                                                                                                                   | `ce7831a`                            | `node scripts/report.ts`                                                                                                                                                                              | 143 findings, 28 scenarios, 14 wording checks: every stated result agrees; exit 0                                                                                                                                                                                                                         |
| Generator coverage                                                                                                                                                                                                                                                       | `ce7831a`                            | `node scripts/coverage.ts 150`                                                                                                                                                                        | every path the generator must reach is reached; exit 0 in 174 s                                                                                                                                                                                                                                           |
| The second oracle                                                                                                                                                                                                                                                        | `ce7831a`                            | `node scripts/oracle2-compare.ts 150`                                                                                                                                                                 | 0 unclassified disagreements; exit 0 in 243 s                                                                                                                                                                                                                                                             |
| Reproducibility                                                                                                                                                                                                                                                          | `ce7831a`                            | the fresh clone after the report, coverage, comparison and Prettier, then `git status --short`                                                                                                        | no file changed                                                                                                                                                                                                                                                                                           |
| The fourth review's probes                                                                                                                                                                                                                                               | `e729b77`                            | each `node review/probes-4/<probe>.ts`; `env -u TMPDIR node --test --test-concurrency=1 review/probes-4/q5-pg-boundary.test.ts`                                                                       | the 15 governance probes give the reviewer's output byte for byte, and `q11` and `q12` also on the reviewer's mutants; `q5` 6 of 6 (`review/REVIEW-4.md`)                                                                                                                                                 |
| The third review's probes                                                                                                                                                                                                                                                | `e729b77`                            | each `node review/probes-3/<probe>.ts`; `node --test --test-concurrency=1 review/probes-3/pg-r3-attacks.test.ts` (TMPDIR unset)                                                                       | each exit 0, the differences from round 4's first run explained (`review/probes-3/outputs-round4/`); 10 of 10                                                                                                                                                                                             |
| The second review's probes                                                                                                                                                                                                                                               | `e729b77`                            | each `node review/probes-2/<probe>.ts`; its three PostgreSQL probes (TMPDIR unset)                                                                                                                    | each exit 0; identical to round 3's re-run except `g8` and `gen-upheld-audit`, explained; `pg-boundary-attacks` 11 of 11, `s8-approved-merged` 1 of 1, `pg-isolation` 5 of 7, exit 1: its two failures are its own wait step, since the authority now refuses at once (`review/probes-2/outputs-round4/`) |
| Round 1's probes                                                                                                                                                                                                                                                         | `e729b77`                            | each `node review/probes/<probe>.ts`; `node --test --test-concurrency=1 review/probes/pg-attacks.test.ts` (TMPDIR unset)                                                                              | each exit 0, identical to round 3's except `p5b` and `p5c` (A39); `pg-attacks` 8 of 9: H2 fails at its own setup, written for round 1's schema (`review/round4/probes-1-outputs/`)                                                                                                                        |
| RV3 replay and the generated upholds                                                                                                                                                                                                                                     | `e729b77`                            | `node review/round3/rv3-replay.ts <model directory>`; `node review/round4/rv3-generated-upheld-details.ts`                                                                                            | identical to `review/round3/rv3-replay-now.txt`; 8 in 150 runs, each under OD-30 (a), with no substance                                                                                                                                                                                                   |
| R2 through RX1 on an approved record                                                                                                                                                                                                                                     | `e729b77`                            | `node review/round4/r2-cross-record-dissent-on-approved.ts`                                                                                                                                           | under (a), (b) and (c) the refutation is proposed for the human supervisor and the start is refused; the same-record control the same                                                                                                                                                                     |
| Verifier mutations                                                                                                                                                                                                                                                       | `e729b77`, a snapshot                | `review/round4/final-run/run-mutations.sh e729b77`                                                                                                                                                    | 272 of 276 caught; the baseline passes before and after; 4 survivors, probed (above)                                                                                                                                                                                                                      |
| The third review's mutations                                                                                                                                                                                                                                             | `e729b77`                            | `node review/probes-3/my-mutations-r3.ts <ids>`, within the same run                                                                                                                                  | 21 of 21 caught; its other 2 ported into the suite, and caught                                                                                                                                                                                                                                            |
| The fourth review's mutations                                                                                                                                                                                                                                            | `e729b77`, a clean extraction        | `node review/probes-4/my-mutations-r4.ts <ids>` (`--check`: 17 of 17 apply)                                                                                                                           | 11 caught, 6 survive, each as the reviewer reported (`review/probes-4/author-rerun/`)                                                                                                                                                                                                                     |
| Survivor probes                                                                                                                                                                                                                                                          | `e729b77` and a copy with each fault | each `node review/round4/survivors/<probe>.ts`                                                                                                                                                        | three survivors not equivalent; one possibly equivalent (`review/round4/survivors/`)                                                                                                                                                                                                                      |
| Gate, flows, accessibility                                                                                                                                                                                                                                               | `ce7831a`                            | `fresh-clone.sh` with `FLOWS=1`, a fresh clone and a cold store                                                                                                                                       | `pnpm check` exit 0: 1,457 tests (unit 1,164, dom 103, integration 190 with 49 end-to-end). The flows and the accessibility measures pass; no password or email address in the API logs. 422 s                                                                                                            |
| All 144 repository mutations                                                                                                                                                                                                                                             | `0fef31f`                            | `mutations.py` from `docs/verification/`, in a clone                                                                                                                                                  | 144 of 144 caught in 1,740 s, exit 0; the clone unchanged afterwards. Nothing outside `reference-models/` changed from `0fef31f` to `ce7831a`                                                                                                                                                             |
| Prettier                                                                                                                                                                                                                                                                 | `ce7831a`, and this commit           | `npx prettier --check reference-models docs/STATUS.md`                                                                                                                                                | every file formatted                                                                                                                                                                                                                                                                                      |
| Documents                                                                                                                                                                                                                                                                | this commit                          | `git diff --stat a330e91 -- . ':!reference-models'`                                                                                                                                                   | only `docs/STATUS.md`; no approved text changed                                                                                                                                                                                                                                                           |

**The final mutation run** (`e729b77`, a snapshot of the commit; each fault alone in a copy, with the
runners' options: `--test-concurrency=1 --test-timeout=300000`, `MODEL_SEEDS=40 MODEL_PG_SEEDS=6
MODEL_SHRINK=0 MODEL_FAIL_FAST=1`). Before any fault, every distinct test set that a fault runs was
run without one, with the same options, and passed; it was run again after the last fault.

| Phase | Mutations                                                                                  | Result                                                                                          | Time     |
| ----- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | -------- |
| 0     | none: the 10 distinct test sets that the mutations run, unmutated (`baseline.ts`)          | 4 of 4 and 6 of 6 pass, exit 0; the longest single test 64 s, against a timeout of 300 s        | 896 s    |
| A     | the suite's 191 other than the boundary's, in two runners, TMPDIR in the scratch directory | **187 of 191 caught**: governance 87 of 88, oracle2 20 of 20, round4 58 of 61, review2 22 of 22 | 9,676 s  |
| R     | the third review's governance mutations (18 of its 19 apply)                               | 18 of 18 caught, exit 0                                                                         | 1,951 s  |
| B     | the suite's 85 boundary mutations, nothing else running, TMPDIR unset                      | **85 of 85 caught**, exit 0                                                                     | 13,097 s |
| P     | the third review's boundary mutations (3 of its 4 apply), TMPDIR unset                     | 3 of 3 caught, exit 0                                                                           | 270 s    |
| Z     | none: the baseline again                                                                   | 4 of 4 and 6 of 6 pass, exit 0                                                                  | 859 s    |

In all, **272 of the suite's 276 mutations are caught, and 21 of the third review's 21.** The third
review's two mutations whose text no longer occurs (`my-audit-authority-constant`,
`my-pg-no-agent-share-lock`) are ported into the suite with the same fault, and both are caught. Every
output, the scripts as run and the run's log are in `review/round4/final-run/`;
`results/verifier-mutations.json` holds the 276 entries.

**The four survivors.** Each was probed on an extraction of the commit and on a copy with the fault
applied (`review/round4/survivors/`). They were found after the review, so they are recorded and
returned for human assessment, not corrected:

| Survivor                                   | What it removes                                                     | Equivalent?                                                                                                                                                                                                                                         | Finding |
| ------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `r3-confirm-release-party-unchecked`       | the party check on the confirmation of a proposed release of a hold | **No.** Under OD-30 (b) the held agent itself, or an agent related to it, confirms another's proposed release; the model refuses (`separation-of-duties`) and the mutant applies it. MF-24's broader check now refuses the case round 3's test used | RV6     |
| `r4-mf23-held-evidence-supports`           | MF-23's check in a value's support                                  | **No.** After a confirmed hold on the contributor of a value's evidence, the mutant's values still count as support and the qualification gate passes; the second oracle reports it (SCORED-T6). MF-23's directed test asserts standing only        | MF-23   |
| `r4-mf24-submission-names-no-record`       | the record a proposed submission names, for rule 2                  | **No.** Once the objection the submission would take away has gone, the record's own submitter confirms it; the model refuses, the mutant applies it, and the first specification reports INV-O3. No test covers that order                         | MF-24   |
| `r4-mf24-confirmer-party-to-what-is-taken` | MF-24's broader check                                               | **Possibly.** In every case tried another check refuses the same confirmation, and the outputs are identical; not established either way                                                                                                            | MF-24   |

**The fourth review's mutations** are not in this run. Its 17 were re-run by the author with the
reviewer's own runner on an extraction of `e729b77` (`review/probes-4/author-rerun/`): 11 caught and
6 survive (RX5, RX7; section 11).

## 10. Readings and limitations

**Readings for the supervisor.** Where the documents allow more than one reading, the model adopts
one, records the other, and is tested both ways where a mechanism flag holds the documented reading:

- **RD-R4** (decisions about evidence): (1) reversing an agent's decision about an item is decided
  under rule 4, and by the human supervisor alone on an approved opportunity or over a person's
  record; (2) a refutation the human supervisor decided stays until they decide again, and while the
  opportunity is approved an agent's act that would make the approval actionable again is theirs to
  confirm (A39); (3) party status is judged when a record is made; (4) a computation is no better
  supported than its weakest parent, unless a person decided it. Each alternative is recorded in the
  registry.
- **RD-O4** (the comparison with the second oracle): the sixteen readings in the table of section 4.
  In every one but three, the model's is the stricter or the one the documents state: A32 and A45
  decide neither way, and in A39 the model is the less strict (RX3).
- The readings of earlier rounds (RD-A2, A7, A9, A11, A18) stand.

**Limitations:**

- **MF-27 in the second oracle.** It is corrected in the model and the first specification, not in
  the oracle, which is its author's; the comparison does not watch that rule.
- **The second oracle's independence** stops at the vocabulary, the interface, the classification of
  disagreements (the model author's, narrowed by tests and mutations) and the supervisor's
  requirements, which both authors read (section 4).
- **The boundary has no scores.** A confirmed hold on a source or an agent keeps refusing a start
  where the design would continue on what remains (the proposal's choice E). It fails closed.
- **What the database cannot enforce:** that a session commits as soon as the authority decides, and
  the attempts that are cut short outside the decision (LIM-57014, narrowed this round: a statement
  timeout or cancel inside the decision is now trapped and recorded).
- **A blocked source is reachable by no act** (evidence from it is refused at intake), so a
  computation's blocked parent is checked but cannot be exercised.
- **Generated runs** cover what the generator produces. Every critical attack of the round has a
  directed reproduction as well (section 2 and the tests named in section 8).

## 11. The independent review

One independent agent reviewed `e729b77` in an extracted copy and changed nothing
(`review/REVIEW-4.md`, its report as delivered; its probes and mutations in `review/probes-4/`). It
wrote neither the model nor either oracle nor the boundary. It was asked to make the eight attacks of
the authorisation with new sequences, to judge the second oracle's evidence-level specification before
relying on it, to write mutations, and to attack the draft of these results.

The author re-ran every finding: each probe gives the reviewer's output byte for byte, and each of
the reviewer's mutations gives the reviewer's result. **None was corrected**; they are returned for
human assessment.

| ID  | Severity | Finding                                                                                                                                                                                                                   | Defect of                                                                            |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| RX1 | High     | One verifier ends another agent's dissent, with nothing compared or named, by refuting a corroboration's second item, or a computation's parent, recorded on another record; the record's own submitter can do it as well | reference mechanism (and the documented one); the comparison hides one variant (A32) |
| RX2 | Medium   | A provisional hold on the source or contributor of such a corroborating item suspends nothing, and the venture starts                                                                                                     | model, both specifications, boundary                                                 |
| RX3 | Medium   | A39 as implemented is narrower than stated: support an agent restores on an approved record is used once another block ends, unconfirmed; the comparison calls the model the stricter                                     | reference mechanism, comparison                                                      |
| RX4 | Medium   | Where a contradiction between agents already stands about an item, agents settle a finding that contradicts the human supervisor's refutation (under OD-30 (a) and (b))                                                   | reference mechanism                                                                  |
| RX5 | Medium   | Explanation classes broader than their readings: A33 and the execution SCOPE rule (A32 and STRICTER in RX1 and RX3)                                                                                                       | comparison, tests                                                                    |
| RX6 | Low      | An upheld against an item a person verified opens no contradiction, and ends the challenge                                                                                                                                | model, second oracle                                                                 |
| RX7 | Low      | Round-4 rules whose removal no test notices: four of the reviewer's mutations survive                                                                                                                                     | tests                                                                                |
| RX8 | Low      | The boundary's request identity and replays during a decision differ from its documentation and the proposal                                                                                                              | boundary                                                                             |
| RX9 | Low      | Statements of the draft of these results that the runs contradict                                                                                                                                                         | results text (corrected here)                                                        |

They reopen four findings this round had classified as prevented: C4 (through RX1), RW3 (RX1,
RX7), RW4 (RX1, RX3, RX5) and RW6 (RX2). RX1 is an interaction of this round's own corrections with an
earlier one: MF-21 and the lineage rules made a value's support depend on records elsewhere, and the
comparison, rule 2 and the dependents a hold suspends were not extended to follow that dependence. RX1
does not reach an approved record. There the same refutation is held for the human supervisor under
every option, because the approved-state rule compares every objection that would end
(`review/round4/r2-cross-record-dissent-on-approved.ts`, the author's).

**Its verdict on the second oracle:** a shared reading (section 4, point 5).

**What it tried and could not break:**

- the human supervisor's refutation, made or confirmed, in 24 new sequences under every option of
  OD-30 (`q7`);
- human authority through lineage: an objection raised on an approved record's closed predecessor is
  the human supervisor's to end, and reopening it is refused (`q8`);
- staleness and holds on verifiers (`q10`);
- the boundary's contribution graph through a derived value's input on another record (`q5`, P4B);
- the committed runs' A32 and STRICTER events, which are genuine readings (`q9`).

**Its mutations:** of its 17, 11 are caught and 6 survive (section 9). The report's summary says 9
and 8, but its own table, and the author's re-run, give 11 and 6: the probe-only mutants of `q11` and
`q12` are two of the table's faults.

## 12. Outstanding human decisions

**Open decisions, kept open as the authorisation requires:** OD-05, OD-08, OD-11, OD-12, OD-30,
OD-31, OD-32, OD-33 and OD-34. Each is a policy variable of the model, or an install option of the
boundary, and the tests run under every option where it matters.

**Decisions this round's results need:**

1. **The rule of section 1** (lasting decisions, disagreement as a contradiction, the meaning of
   "upheld", A39). It departs from 9.3 as written ("if verifiers disagree, the item is claimed") and
   from 12.8 as written, where an approval is actionable again once the gate passes. Adopting it would
   need P0-013 amended; no wording for 9.3 or 10.7 is drafted, as the authorisation asked only for
   12.8 and 12.9.
2. **RV3 under OD-30 (a):** what upholding a challenge against the opportunity itself changes, and
   whether an agent's "upheld" that changes nothing may end a blocking challenge under (a) as a
   dismissal would (section 8).
3. **The readings** of RD-R4 and RD-O4 (section 10), each with its alternative.
4. **Architecture B's open choices** (the proposal, A to E): who owns T8; how the venture is created;
   whether an error answers the ask; whether a refused request may be decided again without a new
   ask; how a start's checks recompute the gate under a confirmed hold.
5. **Whether to adopt the proposed wording of 12.8 and 12.9** (`proposals/12.8-12.9-architecture-b.md`).
6. **The review's findings** (section 11) and the final run's four survivors (section 9), returned
   uncorrected.
7. **Whether a further round is authorised**, and P0-013's approval, which this round does not give.

## 13. Commits and branch

Branch `ccr-65bf8c16-hm49n3-reference-model`, from `a330e91` (round 3's last commit), pushed to
`origin` after every commit; no history was rewritten and nothing was force-pushed. Outside
`reference-models/`, only `docs/STATUS.md` changed this round.

| Commit        | Contents                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `cabd8c8`     | Groundwork: the vocabulary and the second oracle's evidence view                               |
| `9956356`     | Groundwork: the oracle's world carries the scoring profiles and rates                          |
| `08c9a03`     | Decisions about evidence are not undone by later verification (RW1, RW2, RW3, RW8)             |
| `95879f8`     | The state machine; directed tests for every surviving rule; a causal A2 (RW4, RW5, RW7, MF-18) |
| `8601d6d`     | The regenerated report, formatted                                                              |
| `73270b8`     | Who has contributed; computation lineage in the specification; causal A2 for judgements        |
| `174a23f`     | The round-4 mutations, the findings registry, the third review's probes re-run                 |
| `5d1c033`     | Hold propagation in the model; a person's decision over lineage; the approval column           |
| `97ae94d`     | Directed tests for the nine round-4 mutations that survived their first run                    |
| `08f8782`     | The second oracle covers evidence, values and execution (its author's)                         |
| `c4f40d2`     | What the expanded second oracle found (MF-21 to MF-27), and the comparison of its views        |
| `7cfaa76`     | Architecture B under test, the contribution graph, idempotency (the boundary's author's)       |
| `5e62e26`     | B by default in the remaining A-only tests; T8 and a submitter-only case                       |
| `e7aec27`     | The privilege boundary under architecture B, and the proposal for 12.8 and 12.9                |
| `e7f8039`     | The boundary's schedules with 300 seeds                                                        |
| `300b1a2`     | A39, the remaining readings of the comparison, and their narrowness                            |
| `0fef31f`     | The registry for RW6, RW9, MF-21 to MF-27 and the comparison's readings                        |
| `e87bb20`     | The second oracle reads a corroborating item with its lineage (its author's correction)        |
| `1a00fb0`     | Corroboration through the second item's lineage (MF-21)                                        |
| `e729b77`     | The third review's agent share-lock mutation, ported; **the commit reviewed**                  |
| `f9e0f5a`     | The second and third reviews' probes re-run at `e729b77`                                       |
| `32fc02e`     | Round 1's probes and the generator coverage at `e729b77`                                       |
| `8ac08e4`     | The PostgreSQL verification and probes at `e729b77`                                            |
| `8cbf0a2`     | The fourth independent review, recorded uncorrected (RX1 to RX9), and the reclassification     |
| `ef1961c`     | The fourth review's mutations, re-run by the author                                            |
| `feff0e9`     | A variation of R2 through RX1, on an approved record (the author's probe)                      |
| `897b66f`     | The final run's first two survivors, shown not equivalent                                      |
| `508edbd`     | The two MF-24 survivors, probed                                                                |
| `9b585c3`     | The statuses that depend on the final mutation run                                             |
| `ce7831a`     | The final mutation run's record; **the commit verified from fresh clones**                     |
| (this commit) | These results, and the `docs/STATUS.md` entry                                                  |

The reviewed commit is `e729b77`. Every later commit changes only documents, records and results:
the probes and the PostgreSQL verification at `e729b77` (`f9e0f5a`, `32fc02e`, `8ac08e4`), the
review and its re-runs (`8cbf0a2`, `ef1961c`), the author's probes after it (`feff0e9`, `897b66f`,
`508edbd`), and the final run's statuses and record (`9b585c3`, `ce7831a`). Of `src/`, `scripts/` and
`test/`, only `src/findings.ts` and `scripts/report.ts` (the registry and its report) changed after
`e729b77`.

## Final status

**BLOCKED — MODEL INTEGRITY INSUFFICIENT.**

| Requirement (round 4)                                                                                       | Met?                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An agent never restores execution eligibility by manipulating verification levels or by a hollow resolution | **No.** RW1 and RW2, with their variations, are prevented under every OD-30 option. But one verifier ends another agent's dissent by refuting evidence recorded on another record, with nothing compared (RX1, high). And support agents restore on an approved record is used without the human supervisor's confirmation once another block ends (RX3) |
| RW1: a later verification never silently undoes a human decision                                            | **Yes**, in every sequence tried, the reviewer's 24 included. A finding that contradicts the human supervisor's refutation can escape their review where a contradiction between agents already stands (RX4)                                                                                                                                             |
| RW2: "upheld" has one meaning; a no-op ends no blocking challenge                                           | **Partly.** RW2's sequence is prevented under every option. Under OD-30 (a) an agent's upheld that applies nothing still ends a challenge against the opportunity, as a dismissal would (RV3); an upheld against a person's record opens no contradiction (RX6)                                                                                          |
| The state machine (C1), with the nine attributes                                                            | Yes (`VERIFICATION_STATE_MACHINE.md`, 21 transitions). The model departs from it in RX3 and RX6                                                                                                                                                                                                                                                          |
| An expanded independent oracle                                                                              | It covers evidence levels, values, dissents and execution, and found seven of the model's defects. The reviewer judged its evidence-level reading shared, not independent; the comparison's classes can hide a defect (RX5)                                                                                                                              |
| RW6: holds through every contribution                                                                       | **No.** Not through a corroborating item recorded on another record (RX2), in any of the four verifiers                                                                                                                                                                                                                                                  |
| RW9: refused-request idempotency                                                                            | Yes: no second start or reservation in any test. The request's identity is weaker than documented (RX8)                                                                                                                                                                                                                                                  |
| Architecture B and the proposed 12.8 and 12.9                                                               | Under test and proposed (`proposals/`), for the supervisor's decision; `docs/` unchanged                                                                                                                                                                                                                                                                 |
| Verification repeated                                                                                       | Yes: every check of the authorisation's section 14, with its commands, seeds, exit codes and commits (section 9). The model's tests pass from a fresh clone of `ce7831a`; 272 of 276 mutations are caught, and the four survivors and the fourth review's six are recorded, not hidden                                                                   |
| One independent review, new findings returned uncorrected                                                   | Yes (section 11): nine findings, none corrected                                                                                                                                                                                                                                                                                                          |
| Open decisions kept open                                                                                    | Yes: OD-05, OD-08, OD-11, OD-12 and OD-30 to OD-34                                                                                                                                                                                                                                                                                                       |

**What round 4 shows:**

- the rule behind RW1 and RW2 is corrected. Under every option, no sequence tried undoes a decision
  about evidence by a later verification, and the human supervisor's refutation stands;
- the expanded second oracle found seven defects the model and its first specification shared, and
  each is corrected in the model; mutations of MF-23's and MF-24's corrections survive (section 9);
- architecture B is under test, with a contribution graph and the idempotency of refused requests;
- every probe of the four reviews was run again.

**What it does not show:**

- that the comparison and rule 2 follow a value's support wherever it rests: the round's own
  corrections made support depend on records elsewhere, and RX1 and RX2 are the result;
- that A39 holds back every use of support an agent restores on an approved record (RX3);
- that the verifier notices the removal of every rule: four of the suite's 276 mutations survive the final run, three of them not equivalent (RV6, MF-23, MF-24), and six of the fourth review's 17 (RX5, RX7);
- that the second oracle reads evidence levels independently of the model.

The fourth review's findings are returned for human assessment, uncorrected. Whether a further
correction round is authorised is the supervisor's decision.

Passing its tests does not approve P0-013. P0-013 remains unapproved. No production implementation is
authorised. Phase 1 remains locked. The human reviewer retains final authority.
