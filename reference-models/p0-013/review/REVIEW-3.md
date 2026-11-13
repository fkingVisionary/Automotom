# Third independent review (round 3), recorded uncorrected

One independent agent, which wrote neither the model nor either oracle, reviewed commit `dc054bb`. It
worked in an extracted copy and changed nothing in the repository. It was asked to:

- attack the ten areas of the round-3 authorisation;
- read the second oracle's `SPECIFICATION.md` before trusting any result that relies on it;
- write new probes and mutations of its own.

Its probes and outputs are copied into `probes-3/`, and its re-runs of the second review's probes
into `probes-3/rv-rerun/`. They are unchanged except in layout. The repository's Prettier, whose
check covers this directory, reformatted them. Formatting a copy of the originals the same way gives
identical files.

As the authorisation requires, **none of its findings was corrected**. They are returned for the human
supervisor's assessment. The author re-ran each one; the results are under "The author's re-runs",
after the report.

The report follows as delivered.

---

# Independent adversarial review, round 3, of `dc054bb` (P0-013 reference model)

I worked only in the extracted copy (`…/scratchpad/r3review/work/`) and in the output directory. I changed nothing in `/home/user/Automotom`, committed nothing and pushed nothing.

- **Probes and outputs:** every probe, mutation runner and output is in `/tmp/claude-0/-home-user-Automotom/b08e373a-71e4-5f6f-8b23-6df919d36ad0/scratchpad/r3review/probes-3/`. Each file has a header saying what it attacks and how to run it.
- **Where they run from:** the probes are written for `reference-models/p0-013/review/probes-3/`, with `../../src/...` imports. Run them from `reference-models/p0-013`.
- **Round-2 reruns:** the outputs of the round-2 probes rerun against this commit are in `probes-3/rv-rerun/`.

**Baseline in my copy:**

- `node --test test/governance/round3.test.ts test/oracle2/oracle2.test.ts test/oracle2/independence.test.ts`: 114/114 pass.
- `node scripts/oracle2-compare.ts 40`: 0 unclassified disagreements (`rv-rerun/oracle2-compare-40.out.txt`).

**Running note: TMPDIR and PostgreSQL.** The PostgreSQL helper creates its server under `os.tmpdir()`, and that directory must be readable by the `postgres` user.

- With TMPDIR under the scratchpad (mode 0700), `initdb` fails. A PostgreSQL mutation run that way would be reported "caught" falsely.
- So every PostgreSQL test, probe and mutation ran with TMPDIR unset (`/tmp`). Governance mutations ran with TMPDIR under my output directory.
- The container restart interrupted the round-2 survivor run. I removed the one mutant copy it left behind (`r3review/tmp/verifier-mutant-fNInLV`) and reran only the six unfinished mutations (`round2-survivors-gov.part1/part2.out.txt`).

## 1. Findings, most severe first

### S1 — High. One agent reverses the human supervisor's decision on a challenge against an approved opportunity, and the venture starts. A conflict the supervisor settled never returns.

**Rules broken:**

- 10.7, Resolution: "While an opportunity is approved for execution, every challenge against it is resolved by the human supervisor only".
- 12.8 and T12: only the human supervisor withdraws an approval.
- 9.3 rule 1: "A person's record outranks every agent's".
- 9.3: an upheld challenge is a refutation "by whoever upheld the challenge".
- 10.6 point 4.
- 13.5 rule 4.

**What breaks (`h1b`):**

1. W is approved for execution. V1 raises a blocking challenge against the evidence W's figures cite.
2. V4's "upheld" is proposed (approved state), and the human supervisor confirms it. The item is refuted and W is blocked ("unsupported").
3. V2, one non-party verifier, confirms the item again. The item returns to `captured`, nothing is "removed", W becomes actionable and the venture starts. This happens under OD-30 (a), (b) and (c).

When the human supervisor upholds directly, the refutation is a person's record and the reversal fails (control case in the same probe).

**Reproduction 1:** `node review/probes-3/h1b-human-confirmed-upheld-undone-on-approved.ts`

```
OD-30 (c) human-confirms-agent-proposal: V4 upholds -> proposed; human confirms -> applied; refutation recorded by ["V4"]; item captured after V2; W actionable after the decision false ["unsupported:revenue","unsupported:profit","unsupported:demand"]; V2 confirms the item -> applied removed []; W actionable true; start -> applied; W active-venture
  first spec / oracle2 unclassified: []
OD-30 (c) human-resolves-directly: ... refutation recorded by ["human"]; item refuted after V2; ... start -> refused (blocked:unsupported:...)
```

**Precondition for the start:** the start needs the profile's execution level to be `captured`. The probe sets this with a `publishProfile` by the human supervisor. With the world's default level (`corroborated`) the start stays blocked by "unsupported", because agents who disagree cap the item at its base level. The human supervisor's finding is still reversed.

**Reproduction 2: the conflict variant (`h1c`).** `node review/probes-3/h1c-conflict-never-raised-again.ts`

1. Two favourable measured revenues (120 and 200) disagree beyond the tolerance, and the service raises a blocking conflict.
2. V4's "upheld" refuting the 200's evidence is confirmed by the human supervisor (OD-30 (b) and (c)).
3. V2 confirms the evidence again.
4. Both values count and still disagree, but no conflict stands and `qualify` applies. Under 10.6 the dimension is conflicted again.

```
OD-30 (c): conflict C14 sides ["value:V7","value:V13"]; gate before ["challenge:C14"]; V4 upholds refuting E11 -> proposed; human confirms -> applied; item refuted; V2 confirms E11 -> applied; item captured; standing challenges []; gate after []; qualify -> applied
  checks: []
```

**Location: the model, reference mechanism.** Three defects combine:

- `confirmProposal` applies `effect(state, cfg, p.act)` with the proposer as actor. The upheld refutation the human supervisor confirmed is therefore written `by: V4`, an agent's record that does not outrank agents (`model.ts`, effect `resolveChallenge`, ~l.2031; `confirmProposal` l.2955).
- `itemLevel` under C1 (`disagreementDropsToClaimed: false`) returns the base level when agents disagree, so a single later confirmation outweighs the refutation (l.391–395).
- `raiseConflicts` treats an earlier conflict between the same sides as existing whether or not it was resolved (l.2402–2409), so the conflict is never raised again.

**Location: the first specification.** It judges the substance only at the resolving step (`substanceApplied`). It shares the C1 reading, because RV11 was corrected "as each mechanism reads it" (round3 RV11 test: "reference: … leaves the item at captured").

**Location: the second oracle.** Evidence levels are outside its scope (its §11).

**Location: the tests.** Generated runs never produce this pattern: `node review/probes-3/h7-generated-upheld-audit.ts 150` gives "upheld refutations later undone: 0".

**Location: the results text.** RV2 and RV3 are given as "REPRODUCED AND PREVENTED".

**Status:** new; adjacent to RV2, RV3 and RV11. Under the documented mechanism the item drops to `claimed`, so the decision holds (h1, documented rows). The reference's C1 correction introduced the hole.

### S2 — High. A two-step no-op "upheld": one verifier ends another agent's blocking challenge under OD-30 (c) and (b), with no person.

**Rules broken:** 10.9 ("`upheld` ends it and applies its substance", the step 5 exclusion); 13.5 rule 4 ("One agent cannot remove an objection that another raised"); OD-30 (c).

**What breaks:**

1. V1 raises a blocking challenge against the evidence a qualified record rests on.
2. V4 upholds it. The refutation is the substance, so the challenge is excluded from the comparison and the resolution applies at once.
3. V4 (or any non-party verifier, here V2) then confirms the item. It is `captured` again.

The net effect is that V1's objection is gone, nothing it disputed changed, and the gate passes. V3 (V1's child) is refused.

**Reproduction:** `node review/probes-3/h1-upheld-then-reconfirmed.ts`

```
reference OD-30 (c) reconfirm by V4: gate before ["challenge:C11"]; item corroborated; V4 upholds -> applied removed []; item refuted; V4 confirms -> applied; item captured; challenge stands: false; qualification gate blocks after []
  audit substance ["item:E3"] excluded ["challenge:C11"] authority verify-not-party
  first spec/oracle2: []
documented OD-30 (c) reconfirm by V4: ... item claimed; ... qualification gate blocks after ["unsupported:revenue",...]
```

**Location:** the same as S1 (model C1 plus the step 5 exclusion; the first specification shares it; the second oracle is out of scope; no tests).

**Status:** a reappearance of RV3 in a two-act form. The audit records substance that no longer exists.

### S3 — Medium. Rule 2 is not applied through lineage to confirmations, or to verifications of evidence that an inherited objection rests on.

**Rules broken:** 13.5 rules 2 and 4, under the model's own inheritance rule. The direct resolution follows lineage: "Rule 2 over everything the challenge stands against, through lineage (round 3, A12)".

**Reproduction 1 (`h2`):** `node review/probes-3/h2-confirmer-party-through-lineage.ts`. Under OD-30 (b), P1 submitted successor W. P1 confirms V4's dismissal of a blocking challenge on W's closed predecessor Z, which protects W.

```
dismissed: ... challenge C5 protects ["O1","O3"]; V4 dismisses -> proposed; P1 (party to W) confirms -> applied; challenge stands after: false
  ["confirmProposal: INV-O3 a party decides: ...", "...ORACLE2-UNCLASSIFIED ORACLE2 RULE-2 ..."]
direct: P1 resolves directly -> refused (separation-of-duties)
```

Both oracles detect this, but no test reaches it, since the suite passes.

**Reproduction 2 (`h2b`):** `node review/probes-3/h2b-party-refutes-inherited-support.ts`. A measured dissent on Z protects W.

- Under OD-30 (a), P1 (W's submitter, the beneficiary) refutes the dissent's evidence alone and the act is applied.
- Under (b), P1 proposes and P2, also a party to W, confirms.

Neither oracle objects: the first specification labels it a `POLICY:OD-30` consequence, and the second oracle is out of scope.

```
OD-30 (a): ... dissent value:V5 (fact-dissent) protects ["O1","O6"]; P1 (party to W) refutes E3 -> applied; dissent stands after: false
OD-30 (b): ... P1 ... -> proposed; P2 (also a party to W) confirms -> applied
```

**Location:**

- The model: `isPartyToAct` uses `c.opportunity` for resolutions and the item's canonical record for `verify` (l.1765–1788). `authorise('verify')` checks only the item's canonical record (l.1279).
- The first specification: `verify` is party-checked against the item's opportunity only.
- The second oracle (for h2b) and the tests.

**Status:** new; adjacent to RV6 and A12.

### S4 — Medium. The classification files real model defects as the known cause A2 after any merge reversal.

**What breaks:** `classify` attributes a RULE-2, HOLD-SUSPENDS, SHOULD-REFUSE or OVER-REFUSED finding to A2 when any objection that the act names, or whose extra records the act names, has A2 extras (`bridge/oracle2.ts` `a2ExplainsJudgement`, l.252). It never checks that the finding is caused by those records.

**Reproduction:** `node review/probes-3/h3-classification-hides-defect.ts`. It builds mutants in copies and runs each trace with and without an earlier human merge and reversal of X and Y.

```
mutant M-rule2 (a party's resolution recorded as a proposal), after a reversal: oracle2 unclassified: []; classified as known: [["A2",3]]; first specification: []    <- fully hidden
  (without the reversal: unclassified "ORACLE2 SHOULD-REFUSE ... RULE-2")
mutant M-hold (a held record merged), after a reversal: oracle2 unclassified: []; [["A2",6]]; first specification: ["merge: INV-T17 merge while suspended by a hold: O3"]
```

In M-hold the hold behind the finding has no A2 difference; an unrelated challenge does. This contradicts RESULTS §3: "for a judgement of an act, the objection concerned differs in that way".

**A further survivor:** my mutation `my-bridge-rule4-a9-any-option`, which files every RULE-4 "it needs the human supervisor" finding as A9 under any OD-30 option, survives the classification tests.

**Location:** the classification and the results text.

**Status:** new; residual of the round-3 narrowing.

### S5 — Medium. Safety rules whose removal no test notices (coverage gaps behind "REPRODUCED AND PREVENTED").

These mutations survive (table in section 3):

| Mutation                              | Rule it removes                                                |
| ------------------------------------- | -------------------------------------------------------------- |
| `my-legal-concern-needs-confirmation` | 10.7: a contributor's legal concern blocks T10 and T11 at once |
| `my-deadline-not-checked`             | T11: the deadline                                              |
| `my-hold-party-no-lineage`            | RV6: rule 2 through a hold's lineage                           |
| `my-approved-lineage-move-ignored`    | RV2: an objection _moved_ away from an approved opportunity    |
| `my-upheld-substance-already-refuted` | RV3: a no-op upheld against an item already refuted            |
| `my-spec-substance-any-level`         | the same rule, in the first specification                      |
| `my-pg-approve-canonical-only`        | boundary T10 over objections on merged-in records              |

**Reproduction:** `node review/probes-3/h6-survivor-scenarios.ts` runs each governance mutant on a trace that reaches its rule.

- For five of them both oracles detect the fault when reached. For example, with the legal-concern mutant the start applies, with `INV-GATE T11 …` and `ORACLE2 T11 …`.
- For the no-op-upheld mutant only the first specification reports it (INV-O, INV-AUDIT); the second oracle cannot.

Separately, `pg-r3-attacks.test.ts` (PE) shows the boundary does refuse the T10 in that case today (`P0010 refused: objection`), so the T10 rule holds but no test checks it.

**Location:** tests, and the results text's "removing the correction is caught".

**Status:** new.

### S6 — Medium. Boundary: a hold on an agent that contributed evidence but no submission does not suspend the start, and the history check does not report it.

**Rule broken:** 12.5 ("every open opportunity that depends on the subject"). The model's `dependents` includes items by the agent, and the second oracle's A25 includes evidence.

**Reproduction:** `node --test --test-concurrency=1 review/probes-3/pg-r3-attacks.test.ts` (PA). Evidence `e9` on O1 is contributed by V1; `agent_v1` places a provisional hold on agent V1.

```
A start of O1: ok starts: 1 history check: []        B start of O1: started starts: 1 history check: []
control, hold on submitter K1 -> start of O2: P0010 refused: hold
```

**Location:**

- The boundary: `gov.suspended` (l.222) and `share_lock_dependencies` take agents from submissions only.
- The history check: `boundary-harness.ts` l.152 shares the omission.

The schema already records `contributed_by`, and `is_party` reads it. No function adds evidence at run time, so the gap appears when evidence exists.

**Status:** new; adjacent to RV9.

### S7 — Low. N5 is not equivalent, and it survives.

**What is wrong:** RESULTS §2 says "the two choices never differ". Under the documented mechanism, `standingIgnoresAggregationConditions` lets one assessor's superseded estimate still count. The mutant then changes the gate.

**Reproduction:** `node review/probes-3/h4-n5-not-equivalent.ts`

```
model:  documented, K2 estimates demand 80 then 40 (minimum 50): demand blocks ["threshold:demand"]
N5 mutant: documented ... demand blocks []        (reference: identical under both)
```

`round3.test.ts`'s "N5 is an equivalent mutation" checks only REFERENCE. `node scripts/mutate-verifier.ts N5-estimator-most-favourable-value` gives SURVIVED (`round2-survivors-gov.part1.out.txt`).

**Location:** the results text and the tests.

### S8 — Low. Audit gaps in `state.audit` (RV3).

**Reproduction:** `node review/probes-3/h5-audit-gaps.ts`

1. A merge upholds a possible duplicate and writes no audit entry ("audit entries before 0, after 0"). This contradicts RESULTS §6, "Every resolution is an audit entry".
2. A confirmation by the human supervisor is audited as actor and authority `human`, while the verification record that carries the substance is `agent:V4`. This is the attribution mismatch behind S1.
3. An agent's confirmation under OD-30 (b) is audited only as `verify-not-party`.
4. A verifier's dismissal of an agent-raised `duplicate` challenge, which is not a possible duplicate, is audited with authority `triage`. The cause is `auditEntry` testing `c.objection === "duplicate"` instead of `possibleDuplicate(c)` (l.2853).

**Location:** the model and the results text.

### S9 — Low. Boundary architecture B: a refused request binds its idempotency key.

**Rule broken:** 12.9 point 1 ("A refusal at T8 or T11 does not bind the idempotency key").

**Reproduction:** `pg-r3-attacks.test.ts` (PC).

```
first processing: refused: objection; supervisor resolves the objection: ok; the same request processed again: refused: objection;
venture management files the same key again: 23505 ... start_requests_idempotency_key_key; a new key: started
```

Transient errors such as 55P03 are likewise recorded as final (the author's own `requests.test.ts`).

**Location:** the boundary (`start_requests.idempotency_key unique`, `process_start_request` returns the stored outcome).

### S10 — Low. Results text.

- "Every directed test follows the oracle at every step": `src/governance/scenarios.ts`, which holds the scenario reproductions, and `approval.test.ts` use `Run` with neither oracle.
- "31: N1 to N22 and P1 to P9": no P9 exists (P1–P8 and P8b).
- The ⟨final⟩ counts are unfilled.
- RV2, RV3, RV6 and RV11 "REPRODUCED AND PREVENTED", and the §3 and §6 claims, are contradicted by S1–S5 and S8.

## 2. The second oracle and the classification

**Independence (verified):**

- It imports only types; `independence.test.ts` passes.
- Its state really differs from the model's: sets of statuses, merge edges, placements, and protection as an accumulated closure.
- It found real defects in the model (H2 as RULE-2; the RV2, RV6 and legal-concern mutants when reached).

**Shared with the model (verified):**

- The `types.ts` vocabulary. Acts the types lack (execution proposals, recommendation, requesting an investigation) are unchecked by both.
- The author's statement of the inheritance rule. Its SPECIFICATION uses the author's names ("C7's correction", "the inheritance correction").
- It adopts the content of service-raised challenges from the model's created records. Only possible duplicates and situation-gone are checked against its own rules.
- After a departure it follows the model's world.
- Its rule-4 code exempts any act by the objection's own author (`sameActor(author, actor)` in `compareInto`), as the first specification does.

**Correctness against the documents:**

- Its "upheld applies substance" rule for items assumes the refutation takes effect. It cannot see levels, so the no-op upheld (h6) and the undo (S1, S2) are invisible to it.
- A2, A6, A7, A9 and A11 are stricter readings and are declared. A11 contradicts the wording of 10.9 and 12.8, which it states in its §13.
- The decisive gap is scope: rule 4 for value dissents, evidence levels and scores rests only on the first specification, which is the model author's. That is exactly where S1, S2 and h2b are.

**Classification:**

- A2 is attributed by co-occurrence, not cause (S4).
- A9, A11 and T7 are substring classes. The unit tests guard A11 and T7 (my mutations caught) but not the A9 broadening (survived).

## 3. Mutations

**My mutations** (`review/probes-3/my-mutations-r3.ts`; outputs `my-mutations-r3.gov.out.txt` and `my-mutations-r3.pg.out.txt`):

| Mutation                                | Target              | Result       | Caught by / note                                                            |
| --------------------------------------- | ------------------- | ------------ | --------------------------------------------------------------------------- |
| my-confirm-blocking-not-acted-on        | model               | caught       | round3 "RV10: N1 …"                                                         |
| my-upheld-substance-already-refuted     | model               | **survived** | h6: the first specification detects it if reached; the second oracle cannot |
| my-approved-lineage-move-ignored        | model               | **survived** | h6: both oracles detect it if reached                                       |
| my-audit-authority-constant             | model               | caught       | round3 RV3 "upheld by one agent without substance"                          |
| my-audit-removes-empty                  | model               | caught       | the same                                                                    |
| my-audit-excluded-empty                 | model               | caught       | round3 "an upheld challenge against an item applies its substance…"         |
| my-hold-release-person-ignored          | model               | caught       | scenarios F-06                                                              |
| my-od32-split-never-past-triage         | model               | caught       | generated runs only                                                         |
| my-situation-gone-upheld-keeps-approval | model               | caught       | scenarios F-07                                                              |
| my-hold-party-no-lineage                | model               | **survived** | h6: both oracles detect it if reached                                       |
| my-resolve-party-canonical-only         | model               | caught       | round3 lineage rule-2 tests                                                 |
| my-deadline-not-checked                 | model               | **survived** | h6: INV-A5 if reached                                                       |
| my-legal-concern-needs-confirmation     | model               | **survived** | h6: both oracles detect it if reached                                       |
| my-spec-substance-any-level             | first specification | **survived** |                                                                             |
| my-o2-resolve-party-origin-only         | second oracle       | caught       | round3 "dismissal of a challenge on the predecessor…"                       |
| my-o2-confirm-blocking-not-acted-on     | second oracle       | caught       | oracle2 "the author may withdraw only while…"                               |
| my-bridge-a11-any-human-authority       | classification      | caught       | oracle2-compare unit test                                                   |
| my-bridge-t7-any-status                 | classification      | caught       | the same                                                                    |
| my-bridge-rule4-a9-any-option           | classification      | **survived** |                                                                             |
| my-pg-iso-reads-default                 | boundary            | caught       | isolation.test RV1                                                          |
| my-pg-no-agent-share-lock               | boundary            | caught       | isolation.test (wait detection, 40001)                                      |
| my-pg-approve-canonical-only            | boundary            | **survived** | PE: the behaviour holds today but is untested                               |
| my-pg-lock-pair-no-recheck              | boundary            | caught       | merge.test concurrent merges                                                |

**Round-2 survivors** (`node scripts/mutate-verifier.ts …`; outputs `round2-survivors-gov.part1/part2.out.txt` and `round2-survivors-pg.out.txt`):

- N1, N2, N6, N7, N8, N9, N10, N11, N15, N17, N20: all caught by `round3.test.ts` "RV10: rules that no test observed in round 2". Some are also caught by generated runs.
- P1 and P8: caught by `privilege.test.ts` directed P1/P8 cases.
- P6 and P7: caught by `history-check.test.ts` (P6, P7).
- **N5: survived.**

**Verdict:** 15 of the 16 are now caught by directed tests that assert the rule's own effect: a refusal with the expected reason, unchanged state for N15, and the history check's report for P6/P7. They are not caught incidentally. N5 is not equivalent: it is equivalent only under REFERENCE, and it survives (S7).

## 4. What I tried that did not break

**Round-2 probes, rerun (`rv-rerun/`):**

- g1 (RV3) gives proposed. g1b (RV2) is proposed or refused under all three options.
- g2: G2 is proposed; G3's start is refused.
- g4 (RV4): the challenge stands and the start is refused. g5 (RV6): all four refused. g6 (RV7): refused. g8 (RV11): the model and the specification agree.
- pg-isolation (RV1): A at RR and SERIALIZABLE gives P0010. B at RR and SERIALIZABLE: the authority now refuses at once, so the probe's own wait step times out ("never waited for a lock"). That is the fix working, not a defect.
- pg-boundary-attacks and s8 (RV8, RV9, RV13): the merges are refused, the history survives a merge attempt, and T8 is unreachable.

**Isolation:** at READ COMMITTED (PB), calling the start through a caller's STABLE, IMMUTABLE or SQL-STABLE `pg_temp` wrapper, inside a CTE, or through a cursor still sees an objection committed during the wait (`P0010 refused: objection`).

**Architecture B privileges (PD):**

- venture management can execute only `gov.request_start`.
- `ALTER ROLE exec_authority` and `ALTER DATABASE` give 42501.
- Internal functions give 42501.
- Temporary shadow objects, advisory locks and `set_config` change nothing that reaches the authority.

**History checks:** they read merges, holds and category events at each start's commit for the reduced schema. P1, P6 and P7 are caught.

**Human authority:**

- Direct resolutions on an approved opportunity, through lineage, repeated merges and reopening, reassignment of a confirmed submission hold from a predecessor, and other agents' confirmations after an approval are all routed to the human supervisor.
- `approvedProtectionLost` compares globally, not per touched record.
- A predecessor cannot be reopened while its successor holds the identifier.

---

## The author's re-runs

The author copied the probes into `probes-3/` and re-ran each one from `reference-models/p0-013` at
`9e4a41a`. The model code there is that of `dc054bb`. Outputs were compared with the reviewer's.

| Finding | Re-run                                                                                 | Result                                                                                     |
| ------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| S1      | `node review/probes-3/h1b-…ts`, `node review/probes-3/h1c-…ts`                         | identical to the reviewer's output; **reproduced** under OD-30 (a), (b) and (c)            |
| S2      | `node review/probes-3/h1-upheld-then-reconfirmed.ts`                                   | identical; **reproduced**                                                                  |
| S3      | `h2-…ts`, `h2b-…ts`                                                                    | identical; **reproduced**                                                                  |
| S4      | `h3-classification-hides-defect.ts`                                                    | identical; **reproduced**: after a reversal, the M-rule2 mutant is fully hidden            |
| S5      | `h6-survivor-scenarios.ts`; `my-mutations-r3.ts` for the survivors                     | h6 identical; mutations: see below                                                         |
| S6, S9  | `node --test --test-concurrency=1 review/probes-3/pg-r3-attacks.test.ts`, TMPDIR unset | 10 of 10 pass, as for the reviewer; PA and PC print what the report quotes; **reproduced** |
| S7      | `h4-n5-not-equivalent.ts`                                                              | identical; **reproduced**: N5 changes the gate under the documented mechanism              |
| S8      | `h5-audit-gaps.ts`                                                                     | identical; **reproduced**                                                                  |
| S10     | inspection: `scripts/mutations/postgres.ts`; `src/governance/scenarios.ts`             | **confirmed**: no P9 (P1 to P8 and P8b); the scenarios use `Run`, with neither oracle      |
| —       | `h7-generated-upheld-audit.ts 150`                                                     | identical                                                                                  |

**The reviewer's surviving mutations, re-run by the author:**

- **Governance.** `TMPDIR=<scratch> node review/probes-3/my-mutations-r3.ts` was run with the seven
  survivors named. All seven survive again: `my-upheld-substance-already-refuted`,
  `my-approved-lineage-move-ignored`, `my-hold-party-no-lineage`, `my-deadline-not-checked`,
  `my-legal-concern-needs-confirmation`, `my-spec-substance-any-level` and
  `my-bridge-rule4-a9-any-option`.
- **Boundary.** `my-pg-approve-canonical-only`, with TMPDIR unset: survives again.

The author's final run of the suite's own 163 mutations at `dc054bb` (RESULTS.md, section 2) agrees
on the round-2 survivors:

- N5 survives;
- N1, N2, N6 to N11, N15, N17 and N20 are caught by directed tests.

It also found two survivors the review did not report:

- **N21:** a confirmer needs no permission. Round 2's run caught it only through generated runs, and
  no directed test asserts the rule.
- **`o2-agent-challenge-always-in-effect`:** the comparison checks a challenge's standing and
  protection, not its blocking effect.
