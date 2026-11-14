# Evidence verification: the state machine (round 4)

This is the reference mechanism's rule for how evidence verification, disagreement, refutation,
objection resolution and execution eligibility interact. It answers the round-4 authorisation:

- **RW1:** a refutation that the human supervisor confirmed was reversed by one agent's later
  confirmation, and the venture started.
- **RW2:** a verifier upheld a challenge against an item, then confirmed the item, and the challenge
  was gone with nothing changed.

It is a proposal for the human supervisor's review, not a change to `docs/OPPORTUNITY_DISCOVERY.md`.
The documented mechanism keeps 9.3 as written. The reference differs through five flags in
`src/governance/policy.ts`:

- `refutationUndoneByLaterRecord`;
- `confirmedProposalIsProposers`;
- `resolvedConflictNeverReturns`;
- `partyCheckedOnOwnRecordOnly`;
- `computationIgnoresParents`.

The rule is enforced in `src/governance/model.ts`. It is restated, by the same author, in
`src/oracle/spec.ts` and `src/oracle/invariants.ts`. The second oracle (`src/oracle2/`) was given the
supervisor's requirements and the documents, not this file.

## 1. The central rule

> An agent must never be able to restore execution eligibility by manipulating verification levels
> or resolving a challenge without substantively resolving the underlying objection.

It is met by keeping apart seven things that 9.3 lets one level computation decide. The first five
are computed from records alone; the last two are what they affect.

| Concept                     | What it is                                                                                 | Where it comes from                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Evidence verification level | `claimed`, `captured`, `corroborated`, `verified`: what the item's confirmations establish | the platform's capture and verifiers' confirmations (9.3 rule 3)                   |
| Evidence agreement          | verifiers' findings that agree with the decision in effect                                 | verification records                                                               |
| Evidence disagreement       | a finding that contradicts the decision in effect                                          | a verification record, which opens a **contradiction**                             |
| Refutation status           | whether a refutation is in effect                                                          | a refutation record not followed by a reinstatement, or a person's latest decision |
| Human adjudication          | the human supervisor's decision about an item: their record, or one they confirmed         | a verification record whose author is the human supervisor                         |
| Objection standing          | which objections stand (10.9)                                                              | records; levels matter only at `captured`, as 10.9 says                            |
| Execution eligibility       | whether T11 may record a start                                                             | approval, standing objections, holds, category, and the execution gate             |

Four rules follow:

1. **A decision in effect stays in effect.** It is reversed only by another decision with at least
   its authority. A later finding never reverses it.
   - "A decision in effect" means a refutation in effect, or a person's confirmation in effect.
   - A later finding is _recorded_ and opens a contradiction for review.
2. **A person's decision is reversed only by a person** (9.3 rule 1).
   - A proposal that the human supervisor confirms is their decision. The record it writes is
     theirs, and names the agent that proposed it.
3. **Reversing an upheld challenge's substance is ending that challenge.**
   - Reinstating an item that an upheld challenge refuted takes away what the challenge achieved.
   - It is therefore compared under rule 4 as the end of that challenge.
   - So it needs the authority that dismissing the challenge would have needed, and on an
     opportunity approved for execution, the human supervisor's.
4. **History is never erased.**
   - Verification records, resolutions, refutations, reinstatements, contradictions, proposals,
     confirmations and audit entries are only ever added.
   - No later event removes the fact that an objection or a refutation existed.

## 2. Was C1's "drop to claimed" an appropriate general rule?

No, and neither was the round-2 alternative.

- **9.3 as written:** "if verifiers disagree, the item is `claimed`." This lets a manufactured
  disagreement end a dissent unseen (C1). One refutation, held, plus any later confirmation makes
  the item `claimed`. The dissent's support needs `captured`, so it falls, and no comparison is
  made.
- **Rounds 2 and 3:** disagreement left the item at its base level. That closed C1, but it let a
  later confirmation undo a refutation in effect, including one the human supervisor confirmed (RW1)
  and one an upheld challenge wrote (RW2).

Both rules let a level computation decide what is a matter for a decision. The reference replaces
"disagreement" as a level with **contradiction** as a decision to be made:

- A refutation in effect stays in effect.
- A contradicting finding is recorded and opens a blocking review.
- Only someone with the authority settles it.

C1's own scenario no longer arises. A refutation that would end a dissent is compared under rule 4,
so it is proposed rather than held. A later confirmation then finds no refutation in effect to
contradict, and ends nothing (`test/governance/round4.test.ts`, "C1's concern").

## 3. States of an evidence item

An item's state is its level, unless a refutation in effect overrides it. Three further dimensions
are orthogonal to that.

| State                       | Meaning                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| `claimed`                   | captured by the contributor; nothing established                                                  |
| `captured`                  | captured by the platform                                                                          |
| `corroborated`              | confirmed by a non-party verifier against a second, independent capture from another rated source |
| `verified`                  | confirmed by an authorised auditor where OD-12 (b) allows, or by a person                         |
| **refuted** (by a finding)  | an agent verifier's refutation is in effect                                                       |
| **refuted** (by a decision) | an upheld challenge (or the resolution of a conflict) refuted it                                  |
| **refuted** (by a person)   | the human supervisor's latest record about it refutes it, directly or by confirming a proposal    |

The three orthogonal dimensions are:

- **contradiction:** a blocking contradiction stands against the item, or not;
- **stale:** per dimension, from the profile's validity period;
- **computation:** an item worked out from parents (9.2) is at most as good as its weakest parent,
  and refuted while any parent is refuted.

## 4. Transitions

Each row gives what happens to one item, under the reference mechanism.

- **Human:** whether the human supervisor is needed.
- **Gate:** the transition's effect on execution eligibility.
- **Approval:** no transition in this table withdraws an approval. Only the human supervisor does
  (T12, or upholding a situation that is gone, 12.6). The only effect on an approval is whether it
  is actionable or blocked (12.8), which follows the gate column.

| #   | From                                         | Trigger                                                             | Who may                                                                                                                                                                                     | Evidence required                                                                                                                                                                                                               | To                                                                                             | Effect on objections                                                                                                                                                                                       | Approval                                                     | Gate (T6, T10, T11)                                          | Human                                                |
| --- | -------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ | ---------------------------------------------------- |
| 1   | —                                            | evidence attached, captured by the contributor                      | a holder of `evidence`; source not blocked                                                                                                                                                  | the item; a computation names existing parents                                                                                                                                                                                  | `claimed`                                                                                      | none                                                                                                                                                                                                       | stands; actionable or blocked as the gate column says (12.8) | none: `claimed` counts at no gate (9.4)                      | no                                                   |
| 2   | —                                            | evidence attached, captured by the platform                         | as 1                                                                                                                                                                                        | as 1                                                                                                                                                                                                                            | `captured`                                                                                     | may make a value count, and so add a conflict (10.6); removes none                                                                                                                                         | stands; actionable or blocked as the gate column says (12.8) | may help, from a rated source at the levels the profile asks | no                                                   |
| 3   | `claimed`, `captured`                        | confirmation, independent source                                    | a `verify` holder who is a party to none of: the item's opportunity, its lineage, and what any objection resting on the item protects (RW3)                                                 | a second item, captured and not refuted, from another rated source that is not blocked, not held out, not by a related submitter; for a computation, everything it was worked out from as well, and not the item itself (MF-21) | `corroborated`                                                                                 | adds at most (a conflict); ends none (9.3)                                                                                                                                                                 | stands; actionable or blocked as the gate column says (12.8) | may help                                                     | no                                                   |
| 4   | `claimed`, `captured`, `corroborated`        | confirmation by examination                                         | an authorised auditor under OD-12 (b); otherwise no level change                                                                                                                            | the examination                                                                                                                                                                                                                 | `verified` (OD-12 (b)); else unchanged                                                         | as 3                                                                                                                                                                                                       | stands; actionable or blocked as the gate column says (12.8) | may help                                                     | no                                                   |
| 5   | any                                          | a person confirms                                                   | the human supervisor                                                                                                                                                                        | their examination                                                                                                                                                                                                               | `verified` (person); ends every refutation before it                                           | adds at most; an open contradiction stays until resolved                                                                                                                                                   | stands; actionable or blocked as the gate column says (12.8) | may help                                                     | yes                                                  |
| 6   | `claimed` to `verified` (not by a person)    | refutation by a verifier                                            | as 3                                                                                                                                                                                        | the finding                                                                                                                                                                                                                     | **refuted** (finding)                                                                          | if the item supports a standing objection, the refutation ends it: compared under rule 4 (proposed under OD-30 (b) and (c), applied and counted under (a); human only on an approved opportunity)          | stands; actionable or blocked as the gate column says (12.8) | takes support away at once: may block                        | where rule 4 asks                                    |
| 7   | `verified` by a person                       | refutation by a verifier                                            | as 3                                                                                                                                                                                        | the finding                                                                                                                                                                                                                     | unchanged (a person's decision outranks)                                                       | the service opens a blocking **contradiction**                                                                                                                                                             | stands; actionable or blocked as the gate column says (12.8) | the contradiction blocks                                     | to settle it: yes                                    |
| 8   | any                                          | a person refutes                                                    | the human supervisor                                                                                                                                                                        | their examination                                                                                                                                                                                                               | **refuted** (person)                                                                           | as 6, by the human supervisor                                                                                                                                                                              | stands; actionable or blocked as the gate column says (12.8) | blocks what rested on it                                     | yes                                                  |
| 9   | not refuted                                  | a challenge against the item is upheld                              | a non-party `verify` holder or the human supervisor (10.7); rule 4 if its effect ends another objection; the human supervisor on an approved opportunity                                    | the challenge's evidence                                                                                                                                                                                                        | **refuted** (decision), the decider's; a person's if the human supervisor decided or confirmed | the challenge ends, excluded from the comparison because its substance is applied (10.9 step 5)                                                                                                            | stands; actionable or blocked as the gate column says (12.8) | takes support away                                           | on an approved opportunity                           |
| 10  | **refuted** (any)                            | a challenge against the item is upheld                              | as 9                                                                                                                                                                                        | —                                                                                                                                                                                                                               | unchanged                                                                                      | no substance: compared as the end of the challenge (rule 4)                                                                                                                                                | stands; actionable or blocked as the gate column says (12.8) | none                                                         | as rule 4                                            |
| 11  | any                                          | a challenge against the item is dismissed                           | as 9                                                                                                                                                                                        | —                                                                                                                                                                                                                               | unchanged                                                                                      | the challenge ends: rule 4                                                                                                                                                                                 | stands; actionable or blocked as the gate column says (12.8) | may unblock                                                  | as rule 4; on an approved opportunity, yes           |
| 12  | not refuted                                  | a conflict (10.6) is upheld naming the item                         | as 9                                                                                                                                                                                        | the two sides                                                                                                                                                                                                                   | **refuted** (decision)                                                                         | the conflict ends; it **returns** if the item is later reinstated and the values still disagree. The value the service named as the conflict's target is bookkeeping: upholding leaves it counting (MF-18) | stands; actionable or blocked as the gate column says (12.8) | as 9                                                         | as 9                                                 |
| 13  | **refuted** (any)                            | a confirmation by a verifier                                        | as 3                                                                                                                                                                                        | the finding (any corroborating item)                                                                                                                                                                                            | unchanged                                                                                      | the service opens a blocking **contradiction**; at most one stands per item; repeated confirmations are recorded and open no other                                                                         | stands; actionable or blocked as the gate column says (12.8) | the contradiction blocks                                     | to settle it: as row 14                              |
| 14  | **refuted** (finding or decision)            | the contradiction is upheld (for the confirmation)                  | a non-party `verify` holder or the human supervisor; **rule 4, as the end of every upheld challenge whose refutation it reverses** (row 9); the human supervisor on an approved opportunity | —                                                                                                                                                                                                                               | reinstated: the level the confirmations support                                                | the contradiction ends; each upheld challenge whose substance is reversed counts as taken away                                                                                                             | stands; actionable or blocked as the gate column says (12.8) | may unblock                                                  | under OD-30 (c), and on an approved opportunity: yes |
| 15  | **refuted** (person), or `verified` (person) | the contradiction is upheld                                         | **the human supervisor only**                                                                                                                                                               | —                                                                                                                                                                                                                               | reinstated, or refuted (person)                                                                | as 14                                                                                                                                                                                                      | stands; actionable or blocked as the gate column says (12.8) | may unblock or block                                         | yes                                                  |
| 16  | any                                          | the contradiction is dismissed                                      | as 14; the human supervisor where a person's record is involved                                                                                                                             | —                                                                                                                                                                                                                               | unchanged: the decision stands                                                                 | the contradiction ends: rule 4 (dismissing a blocking challenge always takes an objection away)                                                                                                            | stands; actionable or blocked as the gate column says (12.8) | may unblock                                                  | as rule 4                                            |
| 17  | any                                          | time passes the dimension's validity                                | —                                                                                                                                                                                           | —                                                                                                                                                                                                                               | stale for that dimension                                                                       | none: staleness never ends an objection (9.6)                                                                                                                                                              | stands; actionable or blocked as the gate column says (12.8) | stops helping a gate                                         | no                                                   |
| 18  | a computation                                | a parent becomes refuted, or reinstated                             | as the parent's transition                                                                                                                                                                  | —                                                                                                                                                                                                                               | refuted while a parent is; otherwise at most the weakest parent's level                        | as the parent's                                                                                                                                                                                            | stands; actionable or blocked as the gate column says (12.8) | as the parent's                                              | as the parent's                                      |
| 19  | any                                          | a merge, a reversal of one, a reassignment                          | as 8.5, T16, T17                                                                                                                                                                            | —                                                                                                                                                                                                                               | **unchanged**: no record's standing or level depends on where it now counts                    | objections move with their records (10.9); compared under rule 4                                                                                                                                           | stands; actionable or blocked as the gate column says (12.8) | as compared                                                  | as T16, T17                                          |
| 20  | any                                          | a hold on its source or its submitter (provisional, then confirmed) | 12.5                                                                                                                                                                                        | —                                                                                                                                                                                                                               | unchanged                                                                                      | the hold is an objection; while provisional it suspends every opportunity depending on the subject, through computations' parents too; once confirmed it takes the subject's evidence out of the scores    | stands; actionable or blocked as the gate column says (12.8) | suspends, then takes out of scores                           | confirming: yes                                      |
| 21  | any                                          | its source is blocked                                               | the human supervisor                                                                                                                                                                        | —                                                                                                                                                                                                                               | unchanged; it stops counting, as does every computation resting on it                          | as a change of what counts                                                                                                                                                                                 | stands; actionable or blocked as the gate column says (12.8) | stops helping                                                | yes                                                  |

**Values.**

- **Measured.** A value counts for standing when a cited supporting item is at least `captured`, not
  refuted, and rests only on rated sources that are not blocked or under a confirmed hold,
  computations' parents included. It counts as support at a gate when the item also reaches the
  gate's level and is not stale.
- **Derived (calculated).** It counts when every input counts and the calculation still gives it.
  Its support is the weakest input's (10.3).
- **Estimated.** These are aggregated: the median as the central value, the range, and their spread.
  Wide disagreement lowers the confidence grade.
  - Conflicting estimates are not a conflict (10.5).
  - An estimate that breaches a threshold is an estimated dissent. It stands while it counts, and
    acts through the median. Being outvoted is not its end.
  - A measured or derived value that counts and disagrees with it puts the dimension in conflict
    (10.6).

**Execution eligibility (T11)** is recomputed on what is committed. A start is allowed when all of
these hold:

- the approval stands;
- no blocking objection in effect stands against the opportunity, including a contradiction;
- no hold suspends it;
- its category and its ancestors are not prohibited;
- the execution gate passes: every threshold dimension is supported at the profile's execution
  level by counted values that are not stale, with no dissent and no conflict.

Nothing makes an approval actionable again but the end of what blocked it (12.8). Where that end is
a decision, the decision needs the authority above.

On an approved opportunity, only the human supervisor restores execution eligibility (A39). An
agent's act after which an approval that was not actionable becomes actionable (a withdrawal, a
resolution, a reinstatement, a release, a retraction or a verification: whatever ended what blocked
it) is recorded as proposed. The proposal names `execution:<opportunity>` and every objection the act
would end, and takes effect only when the human supervisor confirms it. No OD-30 option changes this.
The act's other effects wait with it. This is the cautious reading of the round-4 authorisation's
section 3; RD-R4 records the alternative, under which only acts that end a decision would need the
human supervisor.

**What "upheld" means.** The round-4 authorisation asks which of five operations an upheld
challenge is. They are kept apart:

| Operation                              | Is it what "upheld" does?                                                                                                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supports the challenger's position     | No. Agreeing that a challenge should block is confirming it as blocking (`confirmBlocking`). Supporting its evidence is a verification.                                                            |
| Confirms the existence of a conflict   | No. The service raises conflicts (10.6); a verifier confirms a challenge proposed as blocking.                                                                                                     |
| Proposes a resolution                  | Only as recorded: an agent's resolution whose effect takes an objection away, or reverses a decision, is recorded as proposed and takes effect as rule 4 allows.                                   |
| Refutes the disputed evidence          | **Yes**, for a challenge against an item or a conflict naming one. The substance is a refutation by decision, attributed to whoever decided it, that stays in effect until a decision reverses it. |
| Changes an evidence verification level | No. Upholding never raises a level, and a refutation overrides the level rather than changing it.                                                                                                  |

For other targets, upholding has the substance 10.7 gives:

- a value is left out;
- every value resting on a disputed assumption is left out;
- a situation that is gone expires the opportunity, or, while it is approved, withdraws the approval
  by the human supervisor's decision;
- a possible duplicate is upheld only by merging;
- a contradiction is decided for the later finding.

An "upheld" that applies none of these is compared as the end it is (RV3).

## 5. What this does not settle

- **RD-R4, a reading for the supervisor.** One alternative is that reversing an agent's decision
  about an item should always need the human supervisor, not rule 4's authority. The reference
  applies rule 4 (as for any end of an objection) and the human supervisor's authority on approved
  opportunities and over a person's decisions.
- **New evidence.** Evidence for a dimension that does not contradict a refuted item, but supports
  the dimension on its own, is new support, not a reversal. 12.8 makes the approval actionable again
  once the gate passes on it; where an agent's act is what makes it pass, the act waits for the human
  supervisor (A39, section 4).
  - Whether a refutation the human supervisor decided should keep the approval blocked until they
    look again is theirs to decide (RD-R4).
  - Content offered again under a new identifier is caught by the hash (9.2). That is not modelled
    here.
- **Party status.** It is judged when a record is made. A later merge or reassignment changes no
  verification record's standing, so it can neither undo a refutation nor raise a level (row 19).
  Re-judging confirmations by today's parties would lower levels, which is safe for gates but could
  end a dissent through a merge. That would be compared, and the reference does not do it.
- **Rate limits** on contradictions, and the cost of a false one: a delay, as for conflicts.
