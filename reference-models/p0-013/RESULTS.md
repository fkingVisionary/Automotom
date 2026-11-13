# Results

The design under test is P0-013 as committed at `471f0b3`; the documents are unchanged since.
"Documented" is that design as written; "reference" is this model's proposed mechanism.

- **Round 1** (`55acc4e` to `68f63b7`) built the model, which was then reviewed (R1 to R14).
- **Round 2** (`c2c680f` to `023c2e2`) added an independent specification and a privilege boundary.
  Its review (`review/REVIEW-2.md`, RV1 to RV14) found:
  - a critical defect in the boundary;
  - three high defects in the model.

  They were returned uncorrected. Round 2's results are in this file as it stood at `023c2e2`.

- **Round 3** (this round, from `29ea782`):
  - corrected RV1 to RV14 and MF-6;
  - commissioned a second oracle from an independent author;
  - corrected what that oracle found;
  - was reviewed again (section 10, `review/REVIEW-3.md`). The third review found ten more problems,
    RW1 to RW10, two of them high. They were verified by the author and **not corrected**, as the
    authorisation requires. They show the corrections of RV2, RV3 and RV6 to be incomplete.

Every result below comes from a run of the tests, scripts or probes named, at the commit given in
`docs/STATUS.md` (session 9), with its exact commands, seeds and exit codes.

`TRACEABILITY.md` gives, for each of the 123 findings:

- its rule, transition, actor and failure path;
- its invariant, tests and evidence;
- its result, in the five classifications this round requires.

No document was changed.

**Final status: see the end of this file.** P0-013 remains unapproved. Phase 1 remains locked. The
human reviewer retains final authority.

## 1. RV1 to RV14

Each original attack was rerun against the corrected model or boundary. The reviewer's probes are
preserved unchanged in `review/probes-2/`, with their outputs in `review/probes-2/outputs/` (round 2)
and `review/probes-2/outputs-round3/` (round 3).

| RV   | The invariant, and the correction (smallest mechanism)                                                                                                                                                                                                            | Independent regression                                                                                                                                                         | Result                                                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| RV1  | A start decides on what committed before its lock. Every entry point of the boundary refuses unless its transaction runs at READ COMMITTED; every write raises `lock_version`, a second line                                                                      | `test/postgres/isolation.test.ts`, with independent connections and real roles (section 5); the reviewer's `pg-isolation` attacks refused                                      | REPRODUCED AND PREVENTED                                                                             |
| RV2  | No agent ends, weakens or moves an objection that protects an opportunity approved for execution. Any agent act or confirmation that would, and every resolution of a challenge against one, is the human supervisor's, through lineage, under every OD-30 option | `round3.test.ts` RV2 (every OD-30 option × objection × resolution; several generations; acts through unrelated records); both oracles report it                                | REPRODUCED — CORRECTION INCOMPLETE: RW1 reverses the human supervisor's decision by a later act; RW5 |
| RV3  | An end is excluded from rule 4 only when the upheld substance is applied. Every resolution is audited (`state.audit`)                                                                                                                                             | the 15 generated occurrences replayed (`review/round3/rv3-replay-now.txt`); `INV-AUDIT`; the second oracle                                                                     | REPRODUCED — CORRECTION INCOMPLETE: RW2, a two-act no-op upheld; RW5; RW8                            |
| RV4  | A successor keeps what it inherited. Lineage follows the successors of every record of a merged group; every merge records what each objection protected before and after                                                                                         | `round3.test.ts` RV4 (one merge, reopening after it, successors, repeated merge and reopening, human and agent merges, resubmission, objections of three origins); `INV-MERGE` | REPRODUCED AND PREVENTED                                                                             |
| RV5  | A change of a dissent's blocking effect is an end. Rule 4 compares effects per opportunity, including a weakening of a dissent's kind                                                                                                                             | `round3.test.ts` RV5; `INV-BLOCKS`                                                                                                                                             | REPRODUCED AND PREVENTED                                                                             |
| RV6  | A party does not end its own objection. Rule 2 applies to releasing a hold and to confirming a release, through the hold's lineage and its dependents                                                                                                             | `round3.test.ts` RV6, all four of the reviewer's cases; `PARTY_RULED` covers both acts                                                                                         | REPRODUCED — CORRECTION INCOMPLETE: RW3 (confirmations and verifications through lineage); RW5       |
| RV7  | A possible duplicate (one the service raised, 8.3) is upheld only by merging; a dismissal of it is compared                                                                                                                                                       | `round3.test.ts` RV7, with cross-tree intake; the second oracle                                                                                                                | REPRODUCED AND PREVENTED                                                                             |
| RV8  | One canonical identity, one start. The boundary's merge enforces every condition of T17 that it can compute, and records merge events                                                                                                                             | `test/postgres/merge.test.ts`; the reviewer's two attacks refused                                                                                                              | REPRODUCED AND PREVENTED                                                                             |
| RV9  | The history check judges each start on what stood at its commit. Both harnesses read merges, holds and category events as they were then                                                                                                                          | `test/postgres/history-check.test.ts` tests the check itself, including the reviewer's false negative and false positive                                                       | REPRODUCED AND PREVENTED                                                                             |
| RV10 | Removing any of the eleven rules is noticed. Each has a directed test and a rule of the specification. N5 was claimed equivalent; it is not (RW7)                                                                                                                 | the reviewer's mutations (section 2)                                                                                                                                           | REPRODUCED AND PREVENTED                                                                             |
| RV11 | If verifiers disagree, the item is claimed (9.3 rule 2). The specification implements this, as each mechanism reads it                                                                                                                                            | `round3.test.ts` RV11; `round3-oracle.test.ts`                                                                                                                                 | REPRODUCED AND PREVENTED                                                                             |
| RV12 | No venture starts in a prohibited category or under one. The execution gate reads the category's ancestors, and the test world has a hierarchy                                                                                                                    | `round3.test.ts` RV12                                                                                                                                                          | REPRODUCED AND PREVENTED                                                                             |
| RV13 | T8 is not venture management's. It is a separate entry point that venture management cannot reach. Every error in processing a request is recorded, except a statement timeout (LIM-57014)                                                                        | `test/postgres/requests.test.ts`                                                                                                                                               | REPRODUCED AND PREVENTED                                                                             |
| RV14 | This file and the results files are written from round 3's runs, and every count is the run's own                                                                                                                                                                 | `docs/STATUS.md` session 9                                                                                                                                                     | REPRODUCED AND PREVENTED                                                                             |

"Prevented" means that the original attack and its directed variants are refused or compared in the
configurations tested, and that removing the correction is caught (section 2). RW5 lists corrections
whose removal no test notices. It is not a proof. Every test here was written by the author, apart
from the second oracle and its tests.

**Upheld, defined (RV3).** Upholding a challenge applies its substance and names the records it
changed (10.7):

- **Disputed item:** the item is refuted (9.3).
- **Disputed value:** the value stops counting.
- **Disputed assumption:** every value resting on the assumption stops counting.
- **Situation gone:** the opportunity expires. If it is approved, the human supervisor's upholding
  withdraws the approval (12.6, T12).

Further rules:

- A possible duplicate is upheld only by merging the two records (8.3).
- Refuting evidence is a verification record that refutes the item. Corroborating evidence raises a
  level and ends nothing (9.3).
- Dismissing a challenge ends it with no substance.
- Every resolution is recorded with:
  - its substance;
  - the objection it ends;
  - the actor's authority;
  - rule 4's comparison;
  - its outcome.
- An "upheld" that changes nothing is not the exclusion of 10.9 step 5: it is compared like any
  other end.
- A resolution never restores execution eligibility: T11 checks every condition again.

**What the third review showed about this definition.** It judges the substance at the resolving act
only. Under the reference, a later act can undo what an upheld refutation changed. One verifier's
later confirmation of the item brings it back to its base level (the reference's C1 reading of
verifiers' disagreement). So:

- **RW2:** one verifier upholds, then confirms the item again, and another agent's blocking challenge
  is gone with nothing changed.
- **RW1:** a refutation the human supervisor confirmed on an approved opportunity is recorded as the
  proposing agent's. One agent reverses it, and the venture starts. Under the documented mechanism
  the item drops to claimed and both decisions hold.

The 15 occurrences from round 2's runs, replayed against the corrected model
(`review/round3/rv3-replay-now.txt`, and the test that replays them). Each challenge is followed by
the act that raised it, since the corrected model numbers some records differently:

| Outcome               | Count | Detail                                                                                                                  |
| --------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------- |
| Proposed under rule 4 | 8     | the challenge stands                                                                                                    |
| Refused               | 3     | the upholding agent is a party through lineage (`separation-of-duties`); the challenge stands                           |
| Applied               | 3     | all under OD-30 (a), outside an approval, as counted ends: named in the outcome and in the audit, with nothing excluded |
| Not replayable        | 1     | seed 141: the record its challenge names is not created by the corrected model from the same acts                       |

The applied three are OD-30's open question, not a defect. The reviewer's own count over 150 new runs
(`gen-upheld-audit`) is 7 in 6 runs. All 7 are of the same kind: OD-30 (a), a closed record, and no
approved opportunity protected (`review/round3/README.md`).

## 2. MF-6 and the verifier mutations

**MF-6 is corrected:**

- R10's test asserts the reason.
- A directed test reaches a party to the item's opportunity inside the challenge's support, through a
  reassignment.
- The mutation `auth-party-refutes-through-resolution` is caught.

Round 3's refusal tests (`refused()` and `proposed()` in `round3.test.ts`) each assert:

- the exact actor;
- the party relation, computed by the specification, not the model;
- the protected opportunity;
- the reason;
- that nothing changed except the log and the audit record.

`scripts/mutate-verifier.ts` puts each fault, one at a time, into a copy of the model and runs the
tests that should notice it (`MODEL_SEEDS=40`, `MODEL_PG_SEEDS=6`, no shrinking, stopping at the first
failure).

- A mutation whose text does not occur exactly once stops the run with an error.
- A mutation counts as caught only when the run exits non-zero. A crash would also count, so the
  report names the failing tests. Every catch below names at least one test that asserts a rule.

**The final run** used a snapshot of `dc054bb` (`git archive`):

- The 120 mutations other than the boundary's ran in two runners, with TMPDIR under the scratchpad.
  A container restart stopped them after 84; the remaining 36 were run again on the same snapshot.
- The boundary's 43 ran with nothing else running, with TMPDIR unset. The throwaway PostgreSQL
  servers need a directory the `postgres` user can read. Under a 0700 directory `initdb` fails, and
  the mutation would be counted as caught falsely; the reviewer pointed this out. Every boundary
  catch names a rule's test.
- `results/verifier-mutations.json` is assembled from the runners' logs, since the script writes it
  only when it runs every mutation itself.

**The three survivors of the suite:**

- **N5:** RW7.
- **N21:** a confirmer needs no permission. Round 2 caught it only through generated runs; the
  generator has changed since, and no directed test asserts the rule.
- **`o2-agent-challenge-always-in-effect`:** the comparison checks a challenge's standing and
  protection, not its blocking effect. No traced step reaches a gate while an agent's challenge is
  not yet in effect.

| Family                                                                             | Mutations | Caught                                            |
| ---------------------------------------------------------------------------------- | --------- | ------------------------------------------------- |
| Round 2's own                                                                      | 41        | 41                                                |
| The second review's (N1 to N22, and P1 to P8 with P8b)                             | 31        | 29: N5 and N21 survive                            |
| of which round 2's 16 survivors (N1, N2, N5 to N11, N15, N17, N20, P1, P6, P7, P8) | 16        | 15: N5 survives                                   |
| Round 3's corrections: model, specification, invariants, boundary                  | 81        | 81                                                |
| The second oracle and the classification of its disagreements                      | 10        | 9: `o2-agent-challenge-always-in-effect` survives |
| **Total, the suite at `dc054bb`**                                                  | **163**   | **160**                                           |
| The third review's own (`review/probes-3/my-mutations-r3.ts`)                      | 23        | 15: eight survive (RW4, RW5)                      |

**N5 is not equivalent (RW7).** This draft first said it was, from a test that checks the reference
mechanism only. Under the documented mechanism, one assessor's superseded estimate still counts, and
the mutant (the estimator's most favourable value) clears a demand threshold the model blocks
(`review/probes-3/h4-n5-not-equivalent.ts`). N5 survives.

Round 2's other 15 survivors are caught in the final run. Each is caught by a test that asserts the
rule's own effect, not only a refusal:

| Survivors | Caught by                                         |
| --------- | ------------------------------------------------- |
| N1 to N20 | RV10's directed tests N1 to N20                   |
| P1 and P8 | `privilege.test.ts`, its directed P1 and P8 cases |
| P6 and P7 | `history-check.test.ts`                           |

The first 84 mutations of the governance family were run at an earlier state of round 3
(`review/round3/governance-mutations-snapshot1.txt`): 79 were caught. Each survivor was given a test,
or (N5) shown equivalent.

## 3. The independent oracle

**Who wrote it, from what.** A separate agent wrote `src/oracle2/`. It worked only from:

- the documents;
- the record vocabulary (`src/governance/types.ts`);
- the `Policy` type;
- an interface written for it (`src/oracle2/interface.ts`).

It had no access to the model's functions or to the first specification. Before writing code it set
out its specification (`src/oracle2/SPECIFICATION.md`), with its 27 ambiguities (A1 to A27). Each
ambiguity is decided and its alternative stated.

`test/oracle2/independence.test.ts` checks that the oracle imports nothing from the model or from the
first specification, statically or dynamically. The oracle has 39 tests of its own.

**Its state differs from the model's by design** (its section 2):

- statuses are sets of possibilities;
- merges are edges, and a reversal takes an edge out of force;
- strong identifiers are derived, not stored;
- each submission keeps its history of placements;
- lineage is chosen by the oracle at intake;
- protection is a closure, unioned with all protection the objection ever had (its A2).

Expected outcomes come from its own rules. It never adopts the model's outcome. It does follow the
model's world after an act the model applied, so that one departure does not cascade. It reads the
model's created records only for:

- identifiers;
- the content of records the service raised by itself.

**How it is used.** `src/bridge/oracle2.ts` turns each model step into the oracle's trace and compares
the two views of every challenge, request and hold:

- standing;
- canonical association;
- protection;
- status.

Every test built on `Trace` (`test/governance/helpers.ts`: round 3's directed tests and the R series)
follows the oracle at every step, as do 150 generated runs (`test/governance/oracle2-compare.test.ts`,
`scripts/oracle2-compare.ts`). The scenario reproductions (`src/governance/scenarios.ts`) and
`approval.test.ts` follow neither oracle (RW10).

A disagreement with no traced cause fails the test. A cause is one of:

- a reading of the supervisor's to make (A2, A7, A9, A11, A18);
- a limitation (T7);
- a correction of the reference mechanism (C4, M10, R10, RV7);
- the oracle's stated scope (SCOPE);
- the model being stricter (STRICTER).

**What it found.** Eleven defects of the model that both the model and the first specification had
passed (MF-7 to MF-17, section 8). Among them:

- **MF-7:** round 2's own correction of MF-3 was itself a defect.
- **MF-9:** the first specification shared this defect.

Each defect has a directed test and a mutation, and each mutation is caught. The oracle also surfaced
five readings for the supervisor and three that round 3 adopted (section 9). This is evidence that it
does not merely restate its author's reading of the documents.

**Mutations of the oracle.** Ten mutations corrupt the oracle (lineage, merged groups, human
authority, no-op upholding, possible duplicates, agent challenges, parties, rule 4) or the
classification. Each must be caught by the oracle's own tests or by the comparison. Nine are caught.
`o2-agent-challenge-always-in-effect` survives (section 2).

**The classification is the author's, and was narrowed in round 3.** As first written, it attributed
every disagreement after any reversal of a merge to A2. That would have hidden a real defect anywhere
in a run that contained a reversal.

It now attributes A2 only when:

- the oracle protects every opportunity the model protects, and more;
- every extra opportunity is a record the reversal separated;
- for a judgement of an act, the objection concerned differs in that way.

Under the narrowed rule:

- all 2,749 protection disagreements of class A2 in 150 runs fit;
- three party and hold judgements fit (each traced by hand: in seed 61, the challenge's protection
  kept O10 after the reversal, and the acting agent's parent had contributed to O10);
- five over-strict refusals now fall to their own classes.

Unit tests and two mutations (`bridge-a2-any-reversal`, `bridge-unknown-is-explained`) guard the
narrowing.

**The narrowing is not enough (RW4).** For a judgement, A2 is attributed when any objection that the
act concerns, or whose extra records the act names, differs in that way. It is not checked that the
finding is about that objection. The third review showed what this lets through:

- after a human merge and reversal of two other records, a mutant that records a party's resolution
  as a proposal is fully hidden;
- a mutant that merges a held record is filed as A2 because of an unrelated challenge;
- a broadening of the A9 class survives.

**What is not independent, stated plainly:**

1. **The vocabulary.** Both read the same record types. A rule that the types cannot express cannot
   be checked by either.
2. **The inheritance rule.** The author wrote the oracle's brief, and with it the inheritance rule
   that the supervisor required. Both implement the author's statement of that rule.
3. **Value dissents.** These cover risk, measured, derived and estimated dissents, evidence levels,
   rates and scores. They are outside the oracle's scope (its section 11). Rule 4 for value dissents,
   RV5 and OD-11 rest on:
   - the first specification, written by the author;
   - hand-computed directed tests.

   For these areas the requirement of an independent oracle is **not met**.

4. **The classification of disagreements.** It is the author's. RW4 shows that A2 can hide a defect
   after a reversal, and that A9 can be broadened unnoticed.
5. **The trace shows what the model created, not what it changed.** A wrong association of an
   existing record is seen only through a later outcome (its section 12).

**Assessment:**

- **Independent enough to detect errors shared by the author and the model** for identity, canonical
  association, human authority, merge lineage and historical state of challenges, requests and holds.
  It did so: eleven times, twice against round 2's own corrections. The third reviewer verified its
  independence of code and state (`review/REVIEW-3.md`, section 2).
- **Not independent** for value dissents, evidence levels and scores. That is where RW1, RW2 and half
  of RW3 lie: the first specification, the author's, shares RW1 and RW2. **The requirement that the
  verification detect errors shared by author and implementation is not met there.**
- **Its comparison with the model is weakened** after a reversal of a merge, by the classification
  (RW4).
- **Within the shared vocabulary and statement of the inheritance rule** in every case.

The independent reviewer was asked to inspect the oracle's specification before accepting its results
(section 10).

## 4. F-02 and F-04

**F-02, deterministic objection semantics: REPRODUCED — CORRECTION INCOMPLETE.** What round 3 adds to round 2:

- **RV3:** an upheld challenge is excluded from rule 4 only when its substance is applied, and every
  resolution is audited.
- **RV5:** a dissent's change of kind is compared.
- **RV6:** a party's release of a hold is refused.
- **RV7:** a possible duplicate is upheld only by a merge.
- **RV11:** the specification has 9.3's disagreement rule.
- **MF-7, MF-9, MF-12, MF-15:** from the second oracle.

The second oracle agrees with the model on the standing and blocking of every challenge, request and
hold, at every step of every directed test and of 150 generated runs, apart from the classified
disagreements. For value dissents, the agreement is with the author's own specification only
(section 3).

The third review found defects of objection semantics that both the model and the first
specification pass, in exactly that region:

- **RW1 and RW2:** an upheld refutation undone by a later act;
- **RW3:** rule 2 not through lineage for confirmations and verifications;
- **RW8:** gaps of the audit.

F-02 is not resolved.

**F-04, canonical opportunity identity: REPRODUCED AND PREVENTED, in the configurations tested.** What round 3 adds:

- **RV4:** lineage over merged groups, and merge records of what each objection protected.
- **RV8:** T17 in the boundary.
- **RV9:** history read at commit.
- **MF-8:** intake within a category tree.
- **MF-10:** the reopening of a merged record is a reversal of its merge.
- **MF-11:** a reassignment moves something.
- **MF-14:** holds reach successors.

The second oracle holds its own canonical association (merge edges in force, placement history). It
agrees with the model on every record's canonical opportunity in every step compared. A disagreement
of canonical association is never classified, so none is explained away.

What rests on less:

- **Protection after a reversed merge** rests on the reading RD-A2, and on a classification that can
  hide a defect there (RW4).
- **In the boundary**, a hold on an agent who contributed only evidence does not reach the
  opportunity (RW6). That is a gap of dependency, not of identity.

## 5. Architecture A against B, privileges and isolation

`PRIVILEGE_BOUNDARY.md` sets out the boundary as tested, and its limits. **Architecture B is a
candidate, not adopted**: it needs the human supervisor's approval, as a change to 12.8 and 12.9.

**Privileges.** These were tested as real non-superuser roles in real sessions:

- an owning role that cannot log in;
- no table privilege for any other role;
- `SECURITY DEFINER` entry points with `search_path` pinned to `pg_catalog, gov, pg_temp` and every
  name qualified;
- `EXECUTE` per role from one table of entry points, and nothing to `PUBLIC`;
- attribution by `session_user`.

Under B, venture management cannot:

- change the authority's isolation level, the database's or every role's (42501);
- disable a check (no check is deferred; triggers and `session_replication_role` give 42501);
- write any table (42501);
- reserve funds or create a start (no privilege on `gov.pools` or `gov.starts`);
- reach any protected or internal function (42501).

Further results:

- A caller's temporary table cannot stand in for the service's. The same attack on an unpinned copy
  succeeds (the negative control).
- The catalog audit finds no grant to anyone else.

**Isolation (RV1).** PostgreSQL does not let a function change the isolation level of the transaction
it runs in (25001), so the boundary cannot choose READ COMMITTED. Instead, every entry point reads its
transaction's level first and refuses at any other.

Every entry point was tried, by a role granted it, from independent connections:

- at REPEATABLE READ, SERIALIZABLE and READ UNCOMMITTED: `refused: isolation`, with every table
  unchanged;
- with the level set by `BEGIN`, `SET TRANSACTION`, `SET SESSION CHARACTERISTICS`,
  `SET default_transaction_isolation`, and `ALTER ROLE` on itself: refused. PostgreSQL allows the
  `ALTER ROLE`; every later session is refused;
- changing the level after the first statement: 25001.

If the administrator gives the authority REPEATABLE READ as its default, the authority refuses before
reading the request, which stays pending. The authority therefore does not depend silently on its
session defaults.

At READ COMMITTED, these are seen after the lock and refused:

- an objection committed while the start waits;
- a hold on the opportunity, its submitter or a source of its evidence, committed meanwhile;
- a merge.

Without the check (a test-only install), `lock_version` turns the same attacks into 40001.

**A against B:**

|                                    | A: venture management calls the start                                                                                                                                                          | B: the execution authority processes a request                                                             |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Who decides, who commits           | venture management                                                                                                                                                                             | the execution authority                                                                                    |
| Shown                              | isolation, checks, reservation and attribution hold                                                                                                                                            | the same                                                                                                   |
| The decisive failure mode          | **the caller can delay the commit**: a start decided before the deadline became visible after it, and the caller held the opportunity's lock for a second, delaying objections and holds on it | requests wait while the authority is misconfigured, or after a statement timeout (57014, nothing recorded) |
| Residual risks                     | everything in the list below                                                                                                                                                                   | the same; and the authority's own code is trusted                                                          |
| Fit with the supervisor's decision | venture management controls the commit of the protected transaction, which the decision rules out                                                                                              | venture management controls nothing in the protected transaction                                           |

Under either architecture, **the database cannot enforce the commit**: the authority commits its own
transaction (shown under 750 ms in the test).

**What no database boundary gives:**

- **A superuser, or any principal able to act as the owning role, can do anything.** That is a
  separate infrastructure threat, outside this model.
- **Denial of service is not prevented.**
- **The boundary is narrower than the model.** It models only what the start needs: no dissents, no
  rule-4 comparison beyond a merge's conditions, no reversal of a merge, and no rule 2 for who may
  raise an objection.
- **The test setup is not production.** The roles are cluster roles with trust authentication, for
  the tests only.

**What the third review found in the boundary**, not corrected:

- **RW6:** a hold on an agent that contributed evidence but no submission does not suspend the start,
  under A or B, and neither history check reports it. `gov.suspended` takes agents from submissions
  only.
- **RW9:** under B, a refused request binds its idempotency key, against 12.9 point 1. Transient
  errors are recorded as final.
- **RW5:** the boundary's T10 over objections on merged-in records holds, but no test notices its
  removal.

The reviewer's isolation and privilege attacks did not break the boundary:

- wrappers in `pg_temp`, CTEs and cursors at READ COMMITTED;
- under B: `ALTER ROLE` and `ALTER DATABASE`, internal functions, shadow objects, advisory locks and
  `set_config`.

**Mutations of the boundary:** 43, including round 3's isolation, merge, history-check, request and
hold mutations. The final run at `dc054bb` caught all 43, and so did the boundary round's own run
(`results/boundary-mutations-round3.txt`). The third review's `my-pg-approve-canonical-only` survives
(RW5).

## 6. Historical lineage

**In the governance model:**

- Every merge records, for every objection that stood against either record or its lineage, the
  opportunities it protected before and after (`Merge.protection`).
- A human reversal reopens the merged record and returns its identifiers.
- Every resolution of a challenge is an audit entry with its outcome. A merge that upholds a possible
  duplicate writes none, and a confirmed proposal is attributed inconsistently (RW8).

The specification checks each merge (`INV-MERGE`). The second oracle keeps:

- merges as edges in force;
- each submission's placements;
- each objection's accumulated protection.

So the two reconstruct history independently.

**The one disagreement of substance is RD-A2**, a reading for the supervisor. Once the human
supervisor reverses a merge:

- the model follows the records as separated again (8.5);
- the oracle keeps every protection the objection ever had (its A2).

This accounts for every A2 disagreement, as section 3 narrows them.

**In the boundary (RV9):**

- Both history checks read merges, holds, releases and category events as they stood at each start's
  commit.
- They are tested as checks: each has a case that must be reported and one that must not, including
  the reviewer's false negative and false positive.
- Merge events name the objections the continuing record inherits and those it retains.
- Concurrent merges from two sessions leave one event per merged record and no cycle.

**Claimed:**

- historical reconstruction agrees between the model and the second oracle, and is correct in the
  boundary's history check, in every case tested. It is subject to two limits:
  - the classification can hide a defect after a reversal (RW4);
  - the history checks omit holds on agents who contributed only evidence (RW6).

**Not claimed:**

- that it is correct in every history;
- that protection after a reversal is settled, since that is RD-A2.

## 7. Directed and generated adversarial testing

**Directed scenarios.** `pnpm test` runs 418 tests in all, PostgreSQL included: 418 pass in a fresh
clone. They include:

- every RV and MF case;
- the OD-30 × objection × resolution matrix of RV2;
- RV4's merge and reopening sequences;
- RV10's N1 to N20;
- about 25 bad transitions that the specification must report (`round3-oracle.test.ts`).

Every one built on `Trace` follows the second oracle at every step. The scenario reproductions and
`approval.test.ts` do not (RW10).

**Generated runs.** 150 runs (seeds 1 to 150) of 120 acts, plus directed starting sequences, with every
policy field sampled.

The generator now reaches every path round 2's runs missed (`results/coverage.json`, events in runs):

| Path                                                     | Events | Runs |
| -------------------------------------------------------- | ------ | ---- |
| RV2 challenge raised on a closed record                  | 89     | 71   |
| RV2 agent act proposed for the human (approved state)    | 38     | 27   |
| RV2 agent confirmation refused (human only)              | 60     | 42   |
| RV3 agent upheld resolution with no substance (compared) | 48     | 41   |
| RV3 agent upheld resolution with substance, applied      | 4      | 4    |
| RV4 merge of a record that has a successor               | 31     | 30   |
| RV5 category correction proposed                         | 8      | 6    |
| RV6 release or confirmation refused to a party           | 13     | 12   |
| RV7 dismissal of a possible duplicate proposed           | 8      | 8    |
| RV7 resolution upheld refused (upheld by merging)        | 55     | 38   |
| RV7 merge that upheld a possible duplicate               | 2      | 2    |
| RV11 item whose verifiers disagree                       | 189    | 94   |
| RV12 start refused for a prohibited category             | 2      | 2    |
| N15 start refused after the period of validity           | 11     | 8    |

Three paths are reached only a few times: RV7's merge, RV12 and RV3's applied upheld. They rest on
their directed tests more than on the generator. Reaching a path is not checking it: the generator
never produces RW1's pattern (`review/probes-3/h7-generated-upheld-audit.ts`: 0 undone refutations
in 150 runs).

**The second oracle over the same 150 runs** (`results/oracle2-compare.json`) finds **0 unclassified
disagreements**:

| Class        | Disagreement (as the script names it)      | Events | Runs   | Cause                                                                                                         |
| ------------ | ------------------------------------------ | ------ | ------ | ------------------------------------------------------------------------------------------------------------- |
| A2           | protection differs                         | 2,749  | 32     | protection after a reversed merge (RD-A2); narrowed as in section 3, and RW4 shows it can still hide a defect |
| A2           | RULE-2, HOLD-SUSPENDS, SHOULD-REFUSE       | 3      | 3      | the same                                                                                                      |
| T7           | status differs                             | 2,021  | 40     | the model does not send a record back to review by itself (LIM-T7); every later gate re-checks                |
| C4           | over-refused                               | 429    | 140    | the reference refuses a challenge naming another opportunity's item                                           |
| SCOPE        | over-refused; over-proposed                | 89; 10 | 64; 9  | outside the oracle's scope (value dissents, evidence levels, existence of targets); the model is stricter     |
| M10          | over-refused                               | 27     | 22     | the reference merges only after triage                                                                        |
| RV7          | over-refused                               | 11     | 10     | the reference refuses "upheld" for a possible duplicate; upholding is by merging                              |
| STRICTER     | over-refused                               | 8; 1   | 8; 1   | the model refuses what the oracle allows, and no objection is lost                                            |
| A9           | RULE-4                                     | 6      | 5      | the hold-release option under OD-30 (RD-A9)                                                                   |
| A7, A11, A18 | RULE-2, HUMAN-AUTHORITY-WITHDRAWAL, RULE-4 | 1 each | 1 each | RD-A7, RD-A11, RD-A18                                                                                         |

Every class in which the model is _less_ strict than the oracle is a reading for the supervisor: A2,
A7, A9, A11 and A18.

**Seeds and schedules.**

- Generated runs: seeds 1 to 150, from `generatedRun(REFERENCE, seed, 120)`.
- PostgreSQL concurrent schedules: seeds 1 to 60 (`MODEL_PG_SEEDS=60`).
- Mutation runs: `MODEL_SEEDS=40`, `MODEL_PG_SEEDS=6`.

The interleavings of the concurrent schedules depend on the scheduler. The controlled interleavings
of the isolation, merge and request tests are fixed by the tests' own lock order.

## 8. Defects of the model found by the second oracle

Every one is REPRODUCED AND PREVENTED, with a directed test and a mutation:

| ID    | Defect                                                                                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MF-7  | Round 2's correction of MF-3 was itself a defect: an agent's challenge called a duplicate was a possible duplicate, of any severity, holding back triage. Only the service raises possible duplicates (8.3). MF-3 is reclassified NOT REPRODUCED. |
| MF-8  | Intake matched strong identifiers across category trees, and a correction into a clashing tree was accepted                                                                                                                                       |
| MF-9  | A verifier's blocking situation-gone challenge did not block a start under one reading of M2. The first specification shared it                                                                                                                   |
| MF-10 | A human reopening of a merged record reopened the record it was merged into                                                                                                                                                                       |
| MF-11 | A reassignment that moved nothing, or one made while an investigation was open or an approval stood, was allowed                                                                                                                                  |
| MF-12 | A confirmation of blocking of a closed or non-blocking challenge was allowed                                                                                                                                                                      |
| MF-13 | Evidence from a blocked source was accepted (9.5)                                                                                                                                                                                                 |
| MF-14 | Holds on a source or an agent did not reach the successors of what depends on them                                                                                                                                                                |
| MF-15 | Confirming a possible duplicate's dismissal asked for the verify permission, not triage                                                                                                                                                           |
| MF-16 | T12 was allowed from states other than approved for execution                                                                                                                                                                                     |
| MF-17 | A full submission attached to a lead did not submit it (T2)                                                                                                                                                                                       |

## 9. Readings for the supervisor, and limitations

**Readings of the second oracle** (UNRESOLVED — HUMAN POLICY DECISION). In each, the model follows its
reading and the oracle the alternative:

- **RD-A2:** whether protection shrinks when the human supervisor reverses a merge.
- **RD-A7:** whether an agent related to the subject of a hold may withdraw its own provisional hold.
- **RD-A9:** whether the hold-release option "person" applies under every option of OD-30.
- **RD-A11:** whether an author's own withdrawal of an objection that protects an approved
  opportunity needs the human supervisor. The documents (10.9: "the author alone") and the
  supervisor's requirement may conflict here.
- **RD-A18:** who OD-32's second party is under OD-30 (c).

**RD-R3: three readings round 3 adopted.** Each protects objections, is supported by the text, and is
reversible:

1. A situation that is gone is resolved only by the human supervisor, in any state (12.6, "as for a
   legal concern").
2. Rule 2 for a decision about an objection follows its lineage.
3. Another actor's proposed resolution counts as acting on a challenge (10.7).

**Technical limitations** (UNRESOLVED — TECHNICAL LIMITATION):

- **LIM-T7:** the model does not send a qualified record back to review by itself. Every later gate
  checks every condition again, so nothing passes on it.
- **LIM-57014:** a statement timeout cancels the authority's whole call, so it records no outcome. The
  request stays pending, with nothing reserved.
- **R4:** depends on architecture B.
- The limits of section 3 (the oracle) and section 5 (the database).

**Decisions that remain the supervisor's:**

- OD-05, OD-08, OD-11 (relation and counting), OD-12;
- OD-30 and its hold release, OD-31, OD-32, OD-33, OD-34;
- readings 1 to 5, and F9;
- F-13;
- R12's ceiling, R6's confirmed hold on a verifier;
- the universal lock order;
- architecture B;
- the readings above.

None is selected. Each is a policy variable or an install option, and every option is tested.

## 10. Independent review

One independent agent, which wrote neither the model nor either oracle, reviewed `dc054bb` in an
extracted copy and changed nothing (`review/REVIEW-3.md`, its report as delivered; its probes and
mutations in `review/probes-3/`). It was asked to:

- attack the ten areas of the authorisation;
- read the second oracle's specification before trusting its results;
- write new attacks.

It did all three. The author re-ran every finding: each probe gives the reviewer's output byte for
byte, and each of the reviewer's surviving mutations survives again. **None was corrected**; they are
returned for human assessment.

| ID   | Severity | Finding                                                                                                                                                                                                               | Defect of                                          |
| ---- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| RW1  | High     | One agent reverses the human supervisor's confirmed refutation on an approved opportunity by confirming the item again, and the venture starts; a settled conflict never returns                                      | reference mechanism; first specification shares it |
| RW2  | High     | A two-act no-op upheld: a verifier upholds against an item, then confirms the item; another agent's blocking challenge is gone                                                                                        | reference mechanism; first specification shares it |
| RW3  | Medium   | Rule 2 does not follow lineage for confirmations, or for verifications of evidence an inherited dissent rests on                                                                                                      | model, first specification, tests                  |
| RW4  | Medium   | The classification can file a real defect as A2 after an unrelated merge reversal; a broadening of A9 survives                                                                                                        | classification, results text                       |
| RW5  | Medium   | Seven safety rules whose removal no test notices (legal concern at once, the deadline, rule 2 through a hold's lineage, a move off an approved opportunity, an upheld against a refuted item ×2, T10 in the boundary) | tests                                              |
| RW6  | Medium   | A hold on an agent who contributed only evidence does not stop the boundary's start, and neither history check reports it                                                                                             | boundary, history check                            |
| RW7  | Low      | N5 is not equivalent, and survives                                                                                                                                                                                    | tests, results text                                |
| RW8  | Low      | Gaps of the resolution audit (a merge that upholds, attribution of a confirmed proposal, authority labels)                                                                                                            | model                                              |
| RW9  | Low      | Under B, a refused request binds its idempotency key                                                                                                                                                                  | boundary                                           |
| RW10 | Low      | Statements of this file's draft that the runs contradict                                                                                                                                                              | results text (corrected here)                      |

What the reviewer tried and could not break:

- **Round 2's probes:** every one is refused or compared at this commit.
- **The isolation enforcement:** wrappers, CTEs and cursors at READ COMMITTED.
- **Architecture B's privileges:** roles, database defaults, internal functions, shadow objects,
  advisory locks and `set_config`.
- **The history checks:** merges, holds and categories read at commit.
- **Human authority on direct resolutions:** through lineage, merges, reopening and reassignment.
- **Round 2's 16 survivors:** 15 are now caught by directed tests that assert the rule's own effect.

**On the methodology.** The second oracle did what an independent oracle should: it found eleven
defects that the author's model and specification shared. The third review shows where it stops.
Its scope leaves out evidence levels and value dissents, and there the author's two artefacts again
share a misreading:

- **RW1 and RW2:** the reference's C1 reading of disagreement, judged only at the resolving act.

The classification of the comparison, the author's, can explain a defect away (RW4). The author's
directed tests still miss rules whose removal changes safety (RW5, and N21 in the author's own
run).

## Final status

**BLOCKED — MODEL INTEGRITY INSUFFICIENT.**

| Completion criterion (round 3)                                                        | Met?                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Human authority across every record-lineage path                                      | **No.** RW1: one agent reverses the human supervisor's decision on an approved opportunity by a later act, and the venture starts. RW3: rule 2 does not follow lineage for confirmations                                                                                                                                                                 |
| A PostgreSQL boundary not bypassable by ordinary callers or transaction configuration | **Under architecture B, in every attack tried**, including the reviewer's. Isolation is enforced by refusal. The commit is not enforceable by the database. RW6 and RW9 are gaps of the boundary's rules, not bypasses                                                                                                                                   |
| A verification system that detects errors shared by author and implementation         | **Partly.** It does for identity, lineage, human authority on direct acts and holds, through the second oracle, which found eleven such errors. It does not for evidence levels and value dissents (RW1, RW2). The classification can hide a defect (RW4). Eleven mutations survive: three of the suite's 163 and eight of the reviewer's 23 (section 2) |
| RV1 to RV14 reproduced, corrected and independently regressed                         | RV1, RV4, RV5, RV7 to RV14: yes. RV2, RV3, RV6: correction incomplete (RW1 to RW3, RW5, RW8)                                                                                                                                                                                                                                                             |
| MF-6 and the mutations                                                                | MF-6 corrected. 15 of round 2's 16 survivors caught; N5 not equivalent. The suite: 160 of 163 caught (N5, N21 and one of the oracle's survive); the reviewer's own: 15 of 23 caught                                                                                                                                                                      |
| An oracle independent of the model                                                    | In code, state and authorship, verified by the reviewer. Not in scope for value dissents. The comparison is weakened by its classification                                                                                                                                                                                                               |
| Historical lineage                                                                    | Reconstructed independently and agreeing in every case tested. It is subject to RD-A2, RW4 and RW6                                                                                                                                                                                                                                                       |
| No open decision settled                                                              | Yes. OD-11 and OD-30 to OD-34 stay open, as policy variables or install options. Architecture B is not adopted                                                                                                                                                                                                                                           |
| One independent review, new findings returned uncorrected                             | Yes (section 10)                                                                                                                                                                                                                                                                                                                                         |
| No unresolved critical or high model-integrity defect                                 | **No.** RW1 and RW2 (high)                                                                                                                                                                                                                                                                                                                               |

**What round 3 shows:**

- RV1's critical defect of the boundary is prevented in every configuration tested, and the boundary
  is attacked by an independent reviewer without being bypassed.
- Most of round 2's model defects are corrected, each with an independent regression.
- An independent oracle exists, and it finds defects the author's own artefacts share.

**What it does not show:**

- that the human supervisor's authority over an approved opportunity holds against every sequence of
  acts;
- that the objection semantics are correct where evidence levels decide them;
- that the verifier catches what its author did not foresee: the third review's own mutations, and
  N21 and an oracle mutation in the author's run, survive.

The third review's findings are returned for human assessment, uncorrected. Whether a further
correction round is authorised is the supervisor's decision.

Passing its tests does not approve P0-013. P0-013 remains unapproved. No production implementation is
authorised. Phase 1 remains locked. The human reviewer retains final authority.
