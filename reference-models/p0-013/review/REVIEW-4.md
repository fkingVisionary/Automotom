# Fourth independent review (round 4), recorded uncorrected

One independent agent reviewed commit `e729b77`. It wrote neither the model nor either oracle nor the
boundary. It worked in an extracted copy and changed nothing in the repository. It was asked to:

- make the eight attacks of the round-4 authorisation (section 12), with new sequences of its own;
- read the second oracle's `SPECIFICATION.md` (its evidence-level sections in particular) and judge
  its independence before relying on any of its results;
- write mutations of its own;
- attack the draft of round 4's results.

Its probes, mutation runner and outputs are copied into `probes-4/`. They are unchanged except in
layout: the repository's Prettier, whose check covers this directory, reformatted the TypeScript
files. Every formatted governance probe gives output byte for byte identical to the reviewer's.

As the authorisation requires, **none of its findings was corrected**. They are returned for the
human supervisor's assessment. The author re-ran each one; the results are under "The author's
re-runs", after the report. In the registry (`src/findings.ts`, `TRACEABILITY.md`), its findings F1 to
F9 are RX1 to RX9.

The report follows as delivered. The three commits it mentions as made "by others" during the review
are the author's records of probe re-runs; they changed no code.

---

# Independent adversarial review, round 4, of `e729b77` (P0-013 reference model)

I found one High problem: one verifier can quietly end another agent's dissent by refuting evidence on a different record. I also found four Medium problems, three of which the second oracle or its comparison either shares or explains away. Nine of my 17 mutations were caught and eight survived.

**Where I worked.** I worked only in the extracted copy (`…/scratchpad/r4review/work/`) and the output directory. Nothing in `/home/user/Automotom` was edited, committed or pushed. `git status` is clean, and every temporary mutant copy was removed. `diff -rq` confirms the work copy is identical to `e729b77` apart from the added `review/probes-4/`.

**The branch moved during the review.** It is now at `8ac08e4`. The three new commits are by others and add only probe outputs and results; `src/`, `test/` and `scripts/` are unchanged. So every finding below also applies to the code at `8ac08e4`.

**Files.** Every probe, runner and output is in `/tmp/claude-0/-home-user-Automotom/b08e373a-71e4-5f6f-8b23-6df919d36ad0/scratchpad/r4review/probes-4/`. Each probe has a header, and each output sits next to its probe as `*.out.txt`.

**How to run.** Copy the folder to `reference-models/p0-013/review/probes-4/`. From `reference-models/p0-013`, run `node review/probes-4/<probe>.ts`. For PostgreSQL, run `env -u TMPDIR node --test --test-concurrency=1 review/probes-4/q5-pg-boundary.test.ts`.

**The shared runner.** `lib4.ts` runs, at every step, the model, the first specification (`checkStep`, `checkDifferential`) and the second oracle with the comparison's `classify`. It does exactly what the test helpers' `Trace` does, and imports only `../../src`.

**Baseline.** The governance test set the mutation runner uses passes 286 of 286 in 110 s, with `MODEL_SEEDS=40 MODEL_PG_SEEDS=6 MODEL_SHRINK=0 MODEL_FAIL_FAST=1` (`baseline-gov.out.txt`).

## 1. Findings, most severe first

### F1 — High. One verifier ends another agent's dissent, with nothing compared and nothing named, by refuting evidence on another record

The evidence is either the item a corroboration was made against or a computation's parent. This is C4 coming back through round 4's own rules.

**Rules broken.**

- 13.5 rule 4: "One agent cannot remove an objection that another raised."
- 13.5 rule 4: "Whether an act takes an objection away is decided by what it does, not by what it names … If one that stands now would stand no longer, the act takes an objection away, whatever it was aimed at".
- 10.9: "Any act that makes a record in the support of a standing objection stop counting takes that objection away".
- OD-30 (b) and (c).
- The model's own VSM row 18: a computation is "refuted while a parent is", with effect on objections "as the parent's".

**Corroboration case** (`q2-dissent-support-elsewhere.ts`):

1. K2 attaches E on X as a contributor's capture.
2. K3 attaches E_c on another record Y (platform capture, source S2).
3. V2 confirms E against E_c, so E is corroborated.
4. K2 records a blind measured revenue of 50 on X, citing E. The minimum is 105, so this is a dissent D.
5. V4 refutes E_c. Under MF-21 a corroboration counts only while its second item counts, so E drops to claimed and D stops standing.

**Parent case:**

1. K3 makes a platform capture P on Y.
2. K2 attaches C on X with `derivedFrom: [P]`.
3. K2's dissent D cites C.
4. V4 refutes P. C is refuted through its lineage and D ends.

Output under OD-30 (c); (b) is the same:

```
corroboration, refuter V4, OD-30 (c): D=value:V9 on O1 stands true (E5 corroborated); V4 refutes E6 on O3 -> applied removed []; E5 now claimed; D stands false
  first spec: ["verify: INV-O single agent removes an objection: verify by agent:V4 ended value:V9 (protecting O1)"]
  oracle2 unclassified: ["verify: ORACLE2 RULE-4 (…): verify took effect at once, but it may only be proposed: verify would end value:V9, raised by agent K2; under OD-30 (c) it needs the human supervisor"]
parent, refuter V4, OD-30 (c): D=value:V8 on O1 stands true (E6 captured); V4 refutes E5 on O3 -> applied removed []; E6 now refuted; D stands false
```

**Consequence and control** (`q2b-downstream-and-controls.ts`, using a measured risk dissent so the service raises no conflict):

```
elsewhere, OD-30 (c): X blocks ["dissent:risk"]; qualify X before -> refused (gate); V4 refutes E14 (on O11) -> applied removed []; E13 claimed; D value:V17 stands false; qualify X -> applied; X qualified
same-record, OD-30 (c): … V4 refutes E14 (on O1) -> proposed removes ["value:V17"] … qualify X -> refused (gate)
```

**Nothing records the removal** (`q2e-log.ts`):

```
{"seq":10,"act":"verify","actor":"agent:V4","outcome":"applied","removed":[],"note":""}; audit entries added 0; proposals 0
```

**Rule 2.** Make the refuter P1, X's own submitter and the beneficiary. P1's refutation is accepted under every option. Under (a) it is applied and no check reports anything:

```
corroboration, refuter P1 (submitter of X), OD-30 (a): … P1 refutes E6 on O3 -> applied removed []; E5 now claimed; D stands false
  first spec: []  oracle2 unclassified: []  oracle2 classified: []
```

The parent case is the same. RW3's correction claims to reach "whatever a standing objection resting on the item protects". It misses these cases for three reasons:

- In the model, `valueSupportKeys` lists only the items a value cites.
- In the second oracle, the party check for a verification covers only the item's own record: `judge.ts` has `noParty(s, j, actor, [placed ?? it.opportunity], "verify its evidence")`.
- Yet the parent is part of a dissent's support by the model's VSM row 18 and by the oracle's A33.

Whether the item a corroboration was made against is "in the support" is something the documents do not decide. I read it as yes, because under MF-21 the dissent's standing turns on it.

**The comparison can hide this** (`q2c-a32-hides-lineage-removal.ts`). Add one non-dissenting value on Y that cites P. Every resulting difference is then classified A32, and the second oracle reports nothing unclassified:

```
value on Y true, OD-30 (c): … V4 refutes E5 on O3 -> applied removed []; E6 refuted; D stands false
  first spec: ["verify: INV-O single agent removes an objection: …"]
  oracle2 unclassified: []
  oracle2 classified: ["verify [A32]: DIFF2 refutation: E5 …", "… E6 …", "… value standing: V8 …", "… V10 …", "verify [A32]: DIFF2 the oracle finds a dissent the model does not: value:V10 (fact-dissent) protecting O1"]
```

A32 is meant for a refutation "applied when the model judged it (no objection rested on the item then)". But the rule only checks that some value citing the item stands in the oracle's view. Here an objection did rest on the item when the model judged it.

**Where the fault lies.**

- **The model.** `touched()` and `comparison()` compare an objection only if its subjects are touched or its support list names a written record. Meanwhile `attachEvidence` accepts parents on any record, and `verify` accepts a corroborating item on any record.
- **The registry's C4.** C4 ("an act on X ends a dissent on Y without touching Y") is rated Critical and marked REPRODUCED AND PREVENTED. Its fix closed cross-record citations, not the cross-record lineage and corroboration paths that round 4 added.
- **The document.** The documented mechanism does the same thing (`q2d-documented.ts`: `V4 refutes E6 on O3 -> applied removed []; E5 claimed; D stands false`). Its 10.9 step 1 limits the comparison to "the canonical opportunity of every record it writes".
- **The comparison.** A32 hides one variant, as shown above.

**What reports it.** The first specification reports it under (b) and (c). The second oracle reports it unless A32 explains it. No test reaches it. The generator can produce cross-record parents and corroborations, but `q9-generated-seeds.ts` shows the committed 150 seeds contain no instance.

### F2 — Medium. A provisional hold that should suspend a record does not, and the venture starts

The hold is on the source or contributor of an item that a corroboration on X was made against, where that item sits on another record. Confirming the hold afterwards fails X's execution gate. The model, both specifications and the boundary all share this gap.

**Rules broken.**

- 12.5, provisional hold on a source or an agent: "Every open opportunity that depends on the subject is suspended in the same way. Nothing is recomputed, so nothing can pass because of it."
- T11: "no hold suspends it".

**Sequence** (`q3-hold-on-corroborator.ts`):

1. X's figures cite E_good, corroborated by V2 against E_c. E_c is on Y, from source S2, contributed by K3.
2. The execution level is `corroborated`.
3. X qualifies, and the human supervisor approves it.
4. V1 places a provisional hold on S2, or on K3.
5. The service starts X.
6. The human supervisor confirms the hold.

```
elsewhere, hold on source S2: qualify applied, approve applied; V1's provisional hold -> applied; dependents ["O3"]; X suspended false; start -> applied; X active-venture; human confirms the hold -> applied; E5 now captured; X's execution gate now ["unsupported:revenue","unsupported:profit","unsupported:demand"]
  first spec: []  oracle2 unclassified: []
elsewhere, hold on agent K3: … X suspended false; start -> applied; … gate now ["unsupported:revenue","unsupported:profit","unsupported:demand"]
same-record, hold on source S2: … X suspended true; start -> refused (blocked:hold)        [control]
```

**Where the fault lies.**

- The model: `dependents()` never follows the item a corroboration was made against.
- The first specification: it reports nothing.
- The second oracle: its A25 rule and `state.ts` `dependents()` look only at a source's items and an agent's own contributions.
- The boundary: it has no verification records, and its contribution graph has no corroboration edge.

No check reports it.

### F3 — Medium. The comparison calls the model "stricter" on A39 when it is the less strict, and a venture starts on support the human supervisor never confirmed

The model's A39 rule is narrower than the second oracle's:

- The model's A39 fires only when the agent's act itself makes the approval actionable.
- The second oracle's A39 fires when the act turns the execution gate's scored conditions from failing to passing.

**Rules as the model states them.**

- VSM §5: "12.8 makes the approval actionable again once the gate passes on it; where an agent's act is what makes it pass, the act waits for the human supervisor (A39, section 4)".
- RD-R4 (2): A39 is "adopted from the supervisor's round-4 requirement and the second oracle's reading".
- 12.8 as written says "No new decision is needed". A39 is the round-4 reading of that.

**Sequence** (`q1-a39-split.ts`), with W already approved:

1. The human supervisor refutes E3.
2. V1 places a provisional hold on S2, which W depends on.
3. K3 attaches E13.
4. V4 corroborates E13 against K2's E14.
5. K3 assesses W, citing E13.
6. The human supervisor releases (or confirms) V1's hold, for reasons of their own.
7. The service starts W.

```
OD-30 (c), human-releases-hold: human refutes E3 -> W blocks ["unsupported:revenue","unsupported:profit","unsupported:demand"]; V4 corroborates E13 -> applied; K3 assesses -> applied; W blocks ["hold"]; human-releases-hold -> applied; W actionable true; start -> applied; W active-venture; E3 refuted
  first spec: []  oracle2 unclassified: []
  oracle2 classified: ["assess [STRICTER]: ORACLE2 EXECUTION-RESTORED (…): assess took effect at once, but it may only be proposed: assess would make O1, approved for execution, actionable again where the execution gate failed: …"]
OD-30 (c), author-withdraws-hold: … -> proposed ["execution:O1","hold:H12"]; … start -> refused (blocked:hold)        [control]
```

The same happens under (a) and (b), and when the hold is confirmed rather than released. No proposal naming `execution:W` is ever put to the human supervisor.

**Where the fault lies.**

- **The comparison.** The last rule of `classifyRound4` says "the model's approval is still not actionable after it, so the model is the stricter". That is false here: the model applied an act the oracle would have held back.
- **The comparison's own test.** The narrowness test "STRICTER for a restored execution only while the model's approval is still blocked" asserts this exact label.
- **The model.** Its rule is narrower than its own VSM §5 and than the reading RD-R4 says it adopted. Neither RD-O4 nor the draft's table of readings lists A39.
- **The first specification.** It has no A39 check at all.

**The committed runs.** The three `STRICTER ORACLE2 EXECUTION-RESTORED` events in the committed runs (seeds 28 and 70; `q9-generated-seeds.ts`) are A29 cases in which the model really is stricter, and no start follows.

### F4 — Medium. Agents settle a finding that contradicts the human supervisor's decision

This happens under OD-30 (a) and (b), when a contradiction between two agents' records already stands about the item.

**Rules broken.**

- VSM row 13: "at most one stands per item".
- VSM rows 15 and 16: "the human supervisor only" wherever a person's record is involved.
- The second oracle's §14.9: "New evidence that contradicts it opens a contradiction that only they resolve".

**Sequence** (`q4-contradiction-absorbs-human-dispute.ts`):

1. V1 refutes E.
2. V2 confirms E. This raises contradiction C1 between the two records.
3. The human supervisor refutes E.
4. V4 confirms E against a new capture. No contradiction is raised, because C1 still stands.
5. V3 dismisses or upholds C1.

```
dismissed, OD-30 (a): C1=C13 sides ["verification:R11","verification:R12"]; V4's confirmation -> applied, contradictions raised 0; V3 dismissed C1 -> applied removed ["challenge:C13"]; contradictions standing []; E3 refuted
  first spec: []
  oracle2 unclassified: ["resolveChallenge: ORACLE2 HUMAN-ONLY-RESOLUTION (…): … the contradiction C13 disputes the human supervisor's decision on item E3: only they resolve it"]
dismissed, OD-30 (b): … V3 dismissed C1 -> proposed ["challenge:C13"] ; V4 confirms -> applied; contradictions standing []
  oracle2 unclassified: ["confirmProposal: ORACLE2 HUMAN-AUTHORITY (…): … only the human supervisor confirms it: the contradiction C13 disputes the human supervisor's decision on item E3 …"]
```

The same happens with "upheld". Under (c) the act is proposed and refused to agents. The human supervisor's refutation stays in effect, but their review of evidence that contradicts it is skipped. Under (b), the second party who confirms is V4, the author of the disputed finding.

**Where the fault lies.** The model: `raiseContradiction` keeps at most one contradiction per item, and `contradictionInvolvesPerson` reads only that contradiction's two sides. The first specification reports nothing. The second oracle reports it, but no test reaches it.

### F5 — Medium. Several of the comparison's explanation classes are broader than the readings they stand for

F1 and F3 already showed A32 and STRICTER explaining real defects away. Two more classes are too broad:

- **A33** is returned for any difference on a computation that a person decided.
  - My mutation `my4-human-refutation-of-computation-ignored` makes the model ignore the human supervisor's refutation of a computation. It survived (178 s).
  - `q12-a33-hides-ignored-human-refutation.ts`, run on a mutant copy, shows every difference classified A33 until a gate transition happens. The first specification reports nothing at all:
    ```
    mutant: … model level captured; qualify X -> applied
      verify [A33]: DIFF2 refutation: E4: model captured, oracle refuted   (and value standing V6, V8, V9)
      qualify [unclassified]: ORACLE2 SCORED-T6 … ; ORACLE2 HUMAN-DECISION-UNDONE … item E4 is refuted by the human supervisor's decision …
    first spec over the run: []
    model: … level refuted; qualify X -> refused (gate)
    ```
- **The execution SCOPE rule.** `my4-bridge-execution-scope-any-outside` survived; nothing tests how narrow this rule is.

The draft claims "Every rule checks its reading's circumstances in the model, so that it cannot explain a difference it did not cause". Probes q2c, q1 and q12 contradict that.

### F6 — Low. An "upheld" against an item the human supervisor verified opens no contradiction

The agent's refutation it writes changes nothing. The same finding made by a plain `verify` would open a contradiction that only the human supervisor settles.

**Rule:** VSM row 7.

**Output** (`q6-upheld-against-person-verified.ts`):

```
upheld, OD-30 (a): V4 upholds C12 -> applied removed ["challenge:C12"]; …; contradictions []; E3 verified
upheld, OD-30 (b): … proposed …; V2 confirms -> applied; contradictions []
direct-refutation (control): V4 refutes E3 -> applied; contradictions ["C13(standing)"]
```

No check reports this. The second oracle's A51 says such a refutation opens no contradiction at all.

### F7 — Low. Round-4 rules that no test watches

- `my4-contradiction-raised-once-per-item` survived. If a later contradicting finding never raised a new contradiction once one had been resolved, no test would notice.
- `my4-verify-party-objection-support-off` survived. It removes RW3's branch "whatever a standing objection resting on the item protects".
  - `q11-rw3-after-reassignment.ts` shows that branch matters. A submission carrying a dissent's evidence is reassigned, and then X's submitter refutes the evidence.
  - The model answers `refused (separation-of-duties)`.
  - With the branch removed, under (a): `applied removed ["value:V8"]; D stands false; first spec []; oracle2 unclassified []; oracle2 classified []`. Neither checker watches it.
- `my4-pg-approve-no-share-lock` and `my4-pg-reassign-no-share-lock` both survived. No test notices if T10 or a reassignment stops taking the shared locks on the category chain and contribution graph. The proposal's 12.9 table requires those locks for both T10 and "T17, reassignment".

### F8 — Low. Boundary: how requests are identified and how replays are handled (`q5-pg-boundary.test.ts`)

**P4A: a duplicate filing during the decision becomes a new ask.** The duplicate arrives while the execution authority is deciding the pending ask, so it waits on the request row. After the refusal it is recorded as a second ask, and it starts once the objection is resolved:

```
during the decision first decision: refused: objection duplicate returned request 1 asks now: 2 … status read by venture management: pending … authority processes the request again: started … decisions ["1:refused: objection","2:started"]
before the decision (control) … asks now: 1 … status: refused: objection … processes again: refused: objection … starts 0
```

PRIVILEGE_BOUNDARY.md says "A pending ask absorbs replays. Filing the key again while an ask awaits its decision returns the same request and writes nothing". Here a replay at the transport level becomes the deliberate retry that the proposal's choice D reserves to venture management. There is still no second start, and every T11 condition is rechecked.

**P4C: a request filed before any approval starts the record it was merged into.** The proposal's 12.9 point 2 says "An execution request names the approval and the version of the proposal". In the boundary a request names only an opportunity. A request filed and refused for O5 before any approval, asked again after O5 is merged into O4 and O4 is approved, starts O4:

```
first decision (O5 not approved): refused: status … supervisor merges O4 and O5: merged … supervisor approves O4: ok … processed: started … decision: started named O5 canonical O4
```

### F9 — Low. Statements in the draft results that the runs contradict

- Part 2 §4, "cannot explain a difference it did not cause": contradicted by F1, F3 and F5.
- Part 2 §4, "In every reading but A32 and A45 … the model's is the stricter": A39 is not listed, and there the model is the less strict (F3).
- Part 1 §3, RW3's claimed reach: not true for parents or corroborations (F1), and its last branch is unwatched (F7).
- Registry C4 "REPRODUCED AND PREVENTED": contradicted by F1.
- RW6's list of what dependence covers in the model omits corroborating items (F2).

## 2. Verdict on the second oracle's evidence-level specification: a shared reading

On the points RW1 and RW2 turn on, it repeats the model's reading. Having separate files, and passing the import check, does not change that.

**Its vocabulary is the model's round-4 design.** Its §1 says it was written "from the documents, src/governance/types.ts, …". The types it relies on were added by the model side's commit `cabd8c8` ("round 4 groundwork: vocabulary and the oracle's evidence view"), which came before the oracle's expansion in `08f8782`:

- `Verification.by`: "Who decided it: … or for a confirmed proposal the confirmer".
- `result`: "'reinstated' is written only by a decision about an item: it ends the refutations of the item recorded before it".
- `adjudication`.
- The `contradiction` objection.

**Its central rules come from the same source as the model's.**

- A28 is read off that type comment, not off the documents: "A confirmed proposal is the confirmer's decision … (`types.ts`: 'for a confirmed proposal the confirmer')".
- A29 departs from 9.3 where the model does, for the same reason. §13 says: "§9.3 rule 2 … lets one verifier undo an upheld challenge's refutation (RW2); the supervisor's round-4 requirement forbids it (A29)". The documents themselves say "the four rules decide what an upheld challenge does".
- A31 adopts the model author's C1 correction ("the concern behind C1").
- A34 and A35 turn the requirement's words into the model's contradiction and reinstatement records.
- A39 went the other way: the model adopted it, but implemented a narrower version (F3).

**Where it is independent, the differences get explained away.** Its independent choices are A29 for a verifier's own refutation (it keeps 9.3's "claimed"), A32, A34 (contradictions only when new corroborating evidence is cited), A51 and A33. These produce most of the classified differences. The comparison files them as readings, and two of those classifications hide real defects (q2c and q12).

**It shares the model's blind spots.** Its party scope for a verification and its hold dependence (A25) miss F1's rule-2 part and F2.

**Verdict.** Its agreement with the model on RW1 and RW2 is weak evidence: it is the same requirement read through the same vocabulary. Its value is as a second implementation (it found MF-21 to MF-26), not as an independent reading of 9.3.

## 3. What I tried and could not break

- **Attack 1 — reversing the human supervisor's refutation** (`q7-reverse-human-refutation.ts`). I ran 24 sequences under (a), (b) and (c), on an approved W, against a refutation the human supervisor made or confirmed:
  - agent confirmations, with or without new evidence;
  - agent resolutions of the resulting contradiction (`refused (human-only)`);
  - dismissing a fresh challenge (proposed);
  - placing and withdrawing holds.

  In every case E stays refuted, W is not actionable, the start is refused, and no check reports anything.

- **Attack 4 — lineage** (`q8-lineage-approved.ts`). I raised an objection on the approved record's closed predecessor, after approval.
  - Dismissal, the author's own withdrawal, and an "upheld" that applies nothing are each `proposed ["challenge:C13","execution:O3"]`.
  - An agent confirming them is `refused (human-only)`.
  - Reopening the predecessor is `refused (strong-identifier-held)`.
- **Attack 3 — staleness and verifier holds** (`q10-stale-and-verifier-hold.ts`).
  - A dissent whose evidence has gone stale still stands.
  - Refuting the stale item is compared: proposed under (b) and (c), named under (a).
  - A hold on the corroborating verifier V2 refuses the start.
- **Controls inside the finding probes.** Same-record support is compared (q2b). A same-record corroborator's hold suspends the record (q3). A39 catches the agent's own last act (q1). RW3 refuses the beneficiary after a reassignment (q11).
- **PostgreSQL P4B — holds through a derived value's input on another record.** I placed holds on the input's assessor RS, on the contributor V1 of the evidence the input cites, and on its source S2. O1's graph is `["agent:K1","agent:RM","agent:RS","agent:V1","opportunity:O1","source:S1","source:S2"]`, every start is `refused: hold`, and the history check returns `[]`.
- **The committed runs** (`q9-generated-seeds.ts`). The A32 and STRICTER events at seeds 5, 28 and 70 are genuine reading differences, not instances of F1 or F3.

## 4. My mutations

Each fault was applied alone, in a copy, with `MODEL_SEEDS=40 MODEL_PG_SEEDS=6 MODEL_SHRINK=0 MODEL_FAIL_FAST=1`. The runner is `my-mutations-r4.ts`; outputs are in `my-mutations-r4.gov.out.txt`, `.gov2.out.txt` and `.pg.out.txt`. The PostgreSQL runs had TMPDIR unset. Nine were caught and eight survived.

| Mutation                                       | Target     | Result       | Noticed by                                                         |
| ---------------------------------------------- | ---------- | ------------ | ------------------------------------------------------------------ |
| my4-contradiction-person-any-agent             | model      | caught       | RW1, RW2 directed tests                                            |
| my4-contradiction-raised-once-per-item         | model      | **survived** | —                                                                  |
| my4-verifier-refutation-undone-by-confirmation | model      | caught       | generated runs; RV11                                               |
| my4-undone-upholds-off                         | model      | caught       | RW2                                                                |
| my4-touched-support-off                        | model      | caught       | reproductions of the review findings                               |
| my4-confirm-agent-approved-recheck-off         | model      | caught       | R2                                                                 |
| my4-approved-nonobjection-challenge-agent      | model      | caught       | RV2 lineage tests                                                  |
| my4-verify-party-objection-support-off         | model      | **survived** | q11: neither checker notices                                       |
| my4-hold-agent-citers-off                      | model      | caught       | MF-21 to MF-27 tests                                               |
| my4-withdraw-despite-others-proposal           | model      | caught       | generated runs; round-3 oracle tests                               |
| my4-human-refutation-of-computation-ignored    | model      | **survived** | q12: hidden as A33                                                 |
| my4-bridge-execution-scope-any-outside         | comparison | **survived** | —                                                                  |
| my4-bridge-a32-without-standing-value          | comparison | caught       | A29 narrowness test (incidentally)                                 |
| my4-pg-graph-no-citations-of-inputs            | boundary   | caught       | RW6 graph tests                                                    |
| my4-pg-approve-no-share-lock                   | boundary   | **survived** | —                                                                  |
| my4-pg-reassign-no-share-lock                  | boundary   | **survived** | —                                                                  |
| my4-pg-replay-not-absorbed                     | boundary   | caught       | RW9 (the same fault as the suite's `key-pending-not-deduplicated`) |

The table shows seven of the eight survivors. The eighth is my probe-only mutant in q11 and q12, which uses the same find/replace on a temporary copy that has since been removed.

---

## The author's re-runs

The author copied the probes into `probes-4/` of a clean extraction of `e729b77` and ran each one
from `reference-models/p0-013`, then ran the formatted copies committed here, from the repository at
`8ac08e4` (whose model code is `e729b77`'s). Outputs were compared with the reviewer's.

| Finding | Re-run                                                                                                      | Result                                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| F1      | `node review/probes-4/q2-dissent-support-elsewhere.ts`; `q2b-…`, `q2c-…`, `q2d-…`, `q2e-…`; `q9-…`          | every output identical; **reproduced** under OD-30 (a), (b), (c), with the A32 variant (q2c) and the documented mechanism (q2d) |
| F2      | `q3-hold-on-corroborator.ts`                                                                                | identical; **reproduced**                                                                                                       |
| F3      | `q1-a39-split.ts`                                                                                           | identical; **reproduced** under (a), (b), (c), released and confirmed                                                           |
| F4      | `q4-contradiction-absorbs-human-dispute.ts`                                                                 | identical; **reproduced** under (a) and (b); refused under (c)                                                                  |
| F5      | `q12-a33-hides-ignored-human-refutation.ts` on the model and on a copy with the reviewer's mutation applied | both identical; **reproduced**; the two mutations: below                                                                        |
| F6      | `q6-upheld-against-person-verified.ts`                                                                      | identical; **reproduced**                                                                                                       |
| F7      | `q11-rw3-after-reassignment.ts` on the model and on the mutant; the reviewer's mutations                    | both identical; **reproduced**; the four mutations: below                                                                       |
| F8      | `env -u TMPDIR node --test --test-concurrency=1 review/probes-4/q5-pg-boundary.test.ts`                     | 6 of 6 pass, the same printed results (apart from timings, process ids and paths); **reproduced**                               |
| F9      | inspection of the draft (not committed)                                                                     | **confirmed**                                                                                                                   |
| —       | `q7-…`, `q8-…`, `q10-…` (what the reviewer could not break)                                                 | identical                                                                                                                       |

**The reviewer's mutations, re-run by the author** with its own runner on the clean extraction of
`e729b77` (`node review/probes-4/my-mutations-r4.ts <ids>`, a scratch TMPDIR for the governance and
comparison ones, TMPDIR unset for the boundary's; `--check`: 17 of 17 apply):

Each of the 17 gives the reviewer's result.

- **Survive (6):**
  - `my4-contradiction-raised-once-per-item`;
  - `my4-verify-party-objection-support-off`;
  - `my4-bridge-execution-scope-any-outside`;
  - `my4-human-refutation-of-computation-ignored`;
  - `my4-pg-approve-no-share-lock`;
  - `my4-pg-reassign-no-share-lock`.
- **Caught (11):**
  - `my4-contradiction-person-any-agent`;
  - `my4-verifier-refutation-undone-by-confirmation`;
  - `my4-undone-upholds-off`;
  - `my4-touched-support-off`;
  - `my4-confirm-agent-approved-recheck-off`;
  - `my4-approved-nonobjection-challenge-agent`;
  - `my4-hold-agent-citers-off`;
  - `my4-withdraw-despite-others-proposal`;
  - `my4-bridge-a32-without-standing-value`;
  - `my4-pg-graph-no-citations-of-inputs`;
  - `my4-pg-replay-not-absorbed`.

The report's own summary says that nine were caught and eight survived, "seven listed" and an eighth
"probe-only mutant in q11 and q12". Its table, and this re-run, give 11 caught and 6 survived. The
mutants of q11 and q12 are the table's `my4-verify-party-objection-support-off` and
`my4-human-refutation-of-computation-ignored`, not further faults. The report is recorded as delivered.

**Classification** (`src/findings.ts`, series `model-review-4`). Every finding is **REPRODUCED —
CORRECTION INCOMPLETE**: reproduced by the author, and not corrected, as the authorisation requires.
They reopen four findings that round 4 had classified as prevented. Each is now REPRODUCED —
CORRECTION INCOMPLETE:

- C4, through F1;
- RW3, through F1 and F7;
- RW4, through F1, F3 and F5;
- RW6, through F2.

RW1, RW2 and RW9 stay prevented: their failures were not reproduced in the reviewer's new sequences.
F4 is recorded against RW1, F1 and F6 against RW2, and F8 against RW9.

**The second oracle's independence.** The author accepts the reviewer's verdict as stated. The oracle's
evidence-level rules were read through the vocabulary the model's author added in `cabd8c8`, and on
RW1 and RW2 its agreement is the same requirement read through the same words. It is evidence of a
second implementation, not of an independent reading of 9.3.
