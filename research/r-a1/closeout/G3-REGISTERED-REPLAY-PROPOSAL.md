# G3: authorizing the replay of registered records (proposal, revision 2)

Revision 2, prepared on 2026-11-25 after the supervisor's rulings on revision 1 (`ba2a33c`). **It is a proposal only, for separate authorization.** The supervisor's approval of individual design decisions is not implementation authorization, and writing something down here authorises nothing.

- **Nothing executed.** No replay or recomputation of a registered record, no `pnpm test:research`, no Python tool, no frozen code, no HSD-4 content, no cohort procedure, no decision registration, no Level 2 step. The findings come from reading the code at `ba2a33c`, with `grep`, `sed`, `git` and `sha256sum`.
- **What changes in the repository.** This file is rewritten, and `docs/STATUS.md` gains session 16's entry, with one sentence of its summary updated. The reference-model branch is untouched (`ea890c6`).
- **Reviewed twice** (§11), each finding verified by a separate agent:
  - **The draft of this revision:** 61 findings, of which 60 were upheld and 1 refuted.
  - **The corrected mechanisms:** 21 findings, of which 20 were upheld and 1 refuted.

  Every upheld finding is applied. The text as it now stands has not been reviewed again.

## 1. The rulings, and the six decisions resolved

**The supervisor's rulings on revision 1** (2026-11-25):

1. **Completed registrations are never recomputed.** Completed records are verified exclusively by their ledger hash. No CLI, API, library or Python entry point may recompute a completed registration. No exception for flagged re-verification.
2. **Close the pre-ledger execution window** (decision 3(b)).
   - A registered record cannot be replayed until its result is entered into the completed-registration ledger.
   - The restriction extends to `run-agent`: a second execution of the same registered workload must not be possible while waiting for ledger completion.
   - Every other execution entry point is reviewed for the same window.
   - When execution becomes complete is defined precisely, and so is the handling of interrupted or failed executions, with directed tests and mutation checks.
3. **Close the API's unlabelled registered-seed limitation.** The API refuses any record matching a registered seed or label unless it is a verified, ledgered result, labelled or not, comparing seeds by FNV-1a stream identity, collisions included. The API never recomputes an incomplete registered workload.

**And for every surface:**

- missing, malformed, altered or incomplete registration data fails closed;
- refusals come before any random draw;
- indirect library consumers, CLI routes, API routes and Python tools are covered;
- historical records, registered hashes, the frozen bundle and the reference-model branch are preserved;
- Part E's protections are not weakened.

**The policy** (CLAUDE.md, Safety constraints): "A registered research workload runs only when explicitly requested with its registration hash. A completed registration never runs again, and a missing or altered registered result fails explicitly, never by running the workload."

**The six decisions of revision 1:**

| #   | Decision                                      | Resolution                                                                                                                                                                                                                                                                                                                                  | From                                      |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | Authorize the implementation                  | **Outstanding** (§10, O1)                                                                                                                                                                                                                                                                                                                   | the supervisor's boundary                 |
| 2   | Completed records                             | **Never recomputed, with no exception, by every surface this proposal can change.** A completed record is verified by its ledger hash alone. The three paths it cannot change, or that an earlier decision keeps (two registered tools; one research-tier test file), are listed for the supervisor in §10, O7                              | ruling 1                                  |
| 3   | The window between a run and its ledger entry | **(b), extended.** No registered record is ever recomputed, before or after its ledger entry. Once a registered workload has started, an execution claim stands until the owner enters the run in the ledger, and no command starts it again (§4.1). The residual case of a separate, unsynchronised clone goes to the supervisor (§10, O8) | ruling 2                                  |
| 4   | The API and registrations not completed       | **Refuse every record matching a registered seed (by stream) or a label, unless it is a verified ledgered result.** Fail-closed addition: the API replays only unlabelled records on `r-a1/test/` seeds (§4.5; §10, O6)                                                                                                                     | ruling 3                                  |
| 5   | The two Python tools                          | **Enforced in the tools.** `crosscheck_agent.py` refuses every registered or labelled record. `check_vectors_per_agent.py` refuses unconditionally: it would run frozen code over registered material of the completed validation registration (§4.6)                                                                                       | rulings 1 and 3, and "cover Python tools" |
| 6   | python3 as a prerequisite                     | **Proposed: the README only.** A CLAUDE.md change needs the supervisor, and no ruling asks for one (§10, O4)                                                                                                                                                                                                                                | no ruling; flagged                        |

## 2. When a registered workload is complete

### 2.1 Definitions

**A registration** is a file the registry (`research/r-a1/preregistration/PREREGISTRATION.sha256`) lists at the registration commit. It is identified by its file and its sha256 together, counted once across every source that names it: the constants, an injection, the working directory's registry, a claim. Each has a kind:

| Kind       | What it is                                                     | Its workload seeds | Its known-answer seeds                | Today                                                                                                                                                 |
| ---------- | -------------------------------------------------------------- | ------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| agent      | a specification whose own `seed` is drawn                      | that seed          | none                                  | `demo-agent.json` (`r-a1/agent/1`)                                                                                                                    |
| validation | a configuration whose rows are drawn                           | its row seeds      | the seeds of its known-answer vectors | `validation-config.json` (10 row seeds; known-answer `r-a1/validation/v1/B10/SR1.5` and `r-a1/agent/1`)                                               |
| material   | an input that another registration's exact check names by hash | none               | none                                  | `reference/reference-vectors.json` (it holds numeric xorshift32 seeds for `seededInputs`, `engine/reference.ts:11-19, 25`, but no rng-v1 seed string) |
| text       | a document                                                     | none               | none                                  | `PREREGISTRATION.md`                                                                                                                                  |

**Its workload.** For an agent or a validation:

- every draw of its workload seeds, compared by stream identity (§2.4);
- every exact check its registration defines. For the validation: the `rng-vectors` check (`checkGenerator`), the `frozen-vectors` check over the registered material, and its rows.

**Known-answer seeds are registered seeds.**

- **The bounded known-answer draws** are CLAUDE.md's exception, and are not another registration's workload. They are at most the vectors' own counts, at most 5 per stream (`checkGenerator`, `random.test.ts`).
- **Any other draw of a known-answer seed is refused:**
  - every surface refuses a record on it;
  - `run-agent` refuses it whatever the flag, unless an agent registration names it as its own seed;
  - `validate-a3` refuses rows on it.

**Material of a completed registration.** A file a completed registration's exact checks name by hash is treated as completed on every surface. Today that is `reference/reference-vectors.json`, named by the validation's `frozen-vectors` check (`validation-config.json:775-776`). Its workload is any computation over it, by frozen code or by the engine (`checkReferenceVectors`, `runReferenceAgent`).

**A superseded registration** is one that no longer appears in the registry at the registration commit but remains in the append-only registered set (§4.0). It can never be executed, and records on its seeds stay refused.

**Execution starts at the claim.**

- **When.** A command creates the registration's execution claim (§4.1) after every refusal check of its own and before its first draw.
- **What counts.** Anything that fails before the claim is not an execution. Anything after it is, even when the process dies before its first draw.
- **`validate-a3`'s generator check** is part of the validation's own workload, and it draws, so it comes after the claim (§4.2). A generator mismatch is therefore a final outcome. That follows from refusals coming before any draw.

**Completion.** A registration is complete when the ledger (`research/r-a1/ledger/completed-runs.sha256`) lists it with its seeds and every file its run made. The owner makes it complete with one commit that does three things (§10, O2):

- adds the entry to the ledger file;
- adds it to `COMPLETED_REGISTRATIONS`;
- updates `crosscheck_agent.py`'s embedded copy, whose new hash is recorded in STATUS.

Between those edits the gate fails (guard S5), so all three land together.

- **The commands** treat a registration as complete as soon as the ledger file lists it: the existing rule, since the ledger may hold more than the constant.
- **The library, the API and `crosscheck_agent.py`** recognise completion only from the constant (or the embedded copy). Until then they refuse its records as registered, so nothing recomputes it in between.

### 2.2 The states, and how each surface treats them

| State                                   | How it is known                                                               | Execution                                                                                                                                               | `replay`                                                            | The library                                            | The API                                                                | `crosscheck_agent.py`           |
| --------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------- |
| **Registered, not executed**            | in the registry at the registration commit; no claim; not in the ledger       | once, by its own command (`run-agent` for an agent, `validate-a3` for the validation), with its hash, in the registration's repository; the claim first | refused                                                             | refused                                                | refused                                                                | refused                         |
| **Executed, awaiting its ledger entry** | a claim exists: either copy, or any commit of any ref (§4.1)                  | refused, before any draw                                                                                                                                | refused                                                             | refused                                                | refused                                                                | refused                         |
| **Completed** (with its material)       | the ledger lists it (the commands), and the constant too (the other surfaces) | refused, before any draw (Part E)                                                                                                                       | its ledgered result verified by hash, exit 0; anything else refused | refused                                                | its ledgered result served from its stored days; anything else refused | refused                         |
| **Superseded**                          | in the registered set, no longer in the registry at the registration commit   | refused, whatever the flag                                                                                                                              | refused                                                             | refused                                                | refused                                                                | refused                         |
| **Unregistered**                        | none of the above, by label or by seed stream                                 | as today, with no flag and no claim                                                                                                                     | an unlabelled record replays; a labelled one is refused             | as today for unlabelled records; labelled ones refused | replays only unlabelled `r-a1/test/` records                           | passes its checks if unlabelled |

`PREREGISTRATION.md` has no workload.

### 2.3 Interrupted and failed executions

| Case                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | What exists afterwards                                                                                                                                                                  | State                                                           | What any command does next             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------- |
| Refused before the claim. The causes: no flag; a wrong flag; an existing output; an output outside `research/r-a1/runs/`; a changed, missing or stale registration; no registration repository, or a working directory that is not its top level; an unclean tree; a seed of two agent registrations; a validation's, known-answer-only, material or superseded seed asked of `run-agent`; another registration's seed or file in a configuration; an unreadable or unknown claim anywhere; the first claim location uncreatable | nothing new                                                                                                                                                                             | unchanged                                                       | the request may be repeated correctly  |
| The first claim copy written, the second refused or unwritable                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | the first copy                                                                                                                                                                          | executed, awaiting its ledger entry (it failed after the claim) | refused, before any draw               |
| Interrupted after the claim (killed, crashed, power lost), before or during the draws                                                                                                                                                                                                                                                                                                                                                                                                                                            | both claim copies; for a paced `run-agent`, a partial record written every 5 days and perhaps a `.writing` temporary; for `validate-a3` or an unpaced `run-agent`, perhaps nothing else | executed, awaiting its ledger entry                             | refused, before any draw               |
| Failed after the claim (a write error, an exception, a generator mismatch)                                                                                                                                                                                                                                                                                                                                                                                                                                                       | the claims, and whatever was written                                                                                                                                                    | executed, awaiting its ledger entry                             | the same                               |
| Finished                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | the claims and every output                                                                                                                                                             | executed, awaiting its ledger entry                             | the same, until the owner completes it |

**What the owner does with an execution.**

- **No command resumes, retries or clears it.**
- **Its outcome is recorded in the ledger, whatever it was** (finished, interrupted or failed after the claim). The ledger entry lists every file the run made under `research/r-a1`: its record or records, any temporaries, and the working-tree claim.
- **That outcome is final.** A new attempt is a new registration, with a new file, a new hash and new seeds.
- **Old seeds cannot be reused.** A registration naming one would draw the same research path, and every surface refuses it by stream.
- **A new validation needs a code change.** `validate-a3` reads one fixed configuration path (`commands.ts:759`) and writes fixed result paths, so the change is outside this proposal.

### 2.4 Seeds are matched by stream identity

- **Why the hash.** The engine draws a seed's stream from the 64-bit FNV-1a hash of the seed string, and from nothing else (`engine/random.ts:1-5, 35-42, 68-81`; the Python `rng_v1` alike). FNV-1a is not collision resistant.
- **The consequence.** Every check in this proposal compares seeds by `fnv1a64`, so a different string with the same hash is treated as the registered seed.
- **Part E's string comparisons change to `fnv1a64` too:** `commands.ts:545, 556, 780-787`, and `testing/seed-cap.ts:40-42`.

## 3. Every execution path, and the gap at `ba2a33c`

| #   | Entry point                                                                                                                                                                                                                                                                        | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | What it executes                                                                             | The gap today                                                                                                                                                                                                                                                                                                                                               | Closed by                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| P1  | The CLI `replay`: `pnpm research:replay` (`package.json:28`, builds first); the module's `research` script (`modules/research/package.json:21`, which does not build); `node modules/research/dist/bin/research.js replay`; the source entry `src/bin/research.ts:5-9` through tsx | `commands.ts:625-677`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `replay(record)` at line 638                                                                 | No ledger, flag or registry check before the recomputation. `pnpm research:replay research/r-a1/runs/RA1-0001.json` recomputes 756 days of `r-a1/agent/1`. The unbuilt routes run whatever `dist/` holds                                                                                                                                                    | §4.3; the module script builds first (commit 6); §9 |
| P2  | `run-agent`, by the same routes                                                                                                                                                                                                                                                    | `commands.ts:528-623`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `simulateAgent(spec)` at line 586                                                            | **The pre-ledger window.** A registered agent not yet ledgered can run again with its hash, to a new `--out`, and nothing records that it ran. A validation's row seed runs with the validation's hash. Seeds are compared as strings (545, 556). A scratch directory with no registry skips the registration check                                         | §4.1                                                |
| P3  | `validate-a3`, by the same routes                                                                                                                                                                                                                                                  | `commands.ts:758-919`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `checkGenerator` (830), `checkReferenceVectors` (839), `runValidationRow` (848)              | **The pre-ledger window.** Only existing results stop a second run (798-800), and they are written at the end (890, 915). An interrupted run leaves none, and deleting them reopens the window. Row seeds are compared as strings, against completed registrations only (780-787). A new configuration may name the completed validation's material by hash | §4.2                                                |
| P4  | The API's research dashboard (`RESEARCH_RUN_FILE`)                                                                                                                                                                                                                                 | `apps/api/src/main.ts:36-39` → `runs/file-read-model.ts:32-50`                                                                                                                                                                                                                                                                                                                                                                                                                                               | `replay` at line 46, on every `GET` of the five research routes (`routes/research.ts:44-96`) | The documented example is RA1-0001 (`.env.example:47`; `env.ts:95`), so every request recomputes it, and any registered record, labelled or not. An API started from an old `dist/` runs old code                                                                                                                                                           | §4.5; §9                                            |
| P5  | The research library, in process                                                                                                                                                                                                                                                   | `index.ts:5-12` exports `replay` and `simulateRun` (`runs/record.ts:239, 184`). The engine's primitives: `simulateAgent`, `runAgent` (`engine/run.ts:78, 108`), `runValidationRow` (`engine/validation.ts:31`), `createRandom` (`engine/random.ts:80`), `step` (`engine/agent.ts:170`), and over HSD-4 `seededInputs`, `a3PathObservations`, `r1AgentDraws`, `runReferenceAgent`, `checkReferenceVectors` (`engine/reference.ts:25, 116, 125, 139, 162`) and `firstPassageRunning` (`engine/eprocess.ts:34`) | any caller's recomputation                                                                   | Any workspace consumer can recompute a registered record. The cap stops this only in the ordinary tier, in process, per stream, by seed string, and only for ledgered seeds                                                                                                                                                                                 | §4.4, §4.7 (S1), §4.8                               |
| P6  | `tools/crosscheck_agent.py <record>`                                                                                                                                                                                                                                               | `main()` at line 89: numpy (90), the exporter (91), `rng_v1` (92), the seed's stream (97-101), the frozen `r1_run.py` (103)                                                                                                                                                                                                                                                                                                                                                                                  | the registered seed's path, by frozen code                                                   | Given as a routine check of RA1-0001 (docstring lines 21-22; `research/README.md:55`)                                                                                                                                                                                                                                                                       | §4.6                                                |
| P7  | `tools/check_vectors_per_agent.py`                                                                                                                                                                                                                                                 | `main()` at line 26: numpy (27), the exporter (28-30), the vectors (31), the frozen `r1_run.py` (34)                                                                                                                                                                                                                                                                                                                                                                                                         | the frozen `run_batch` over the registered HSD-4 vectors                                     | Given as routine (`research/README.md:56`)                                                                                                                                                                                                                                                                                                                  | §4.6                                                |
| P8  | The registered tools `export_reference_vectors.py` (`b379dee5…`) and `rng_v1.py` (`d0c4714f…`)                                                                                                                                                                                     | hashes recorded in `reference-vectors.json` and `validation-config.json` (lines 107, 778); `rng_v1.py`'s own command line (lines 4, 105-107)                                                                                                                                                                                                                                                                                                                                                                 | HSD-4 regeneration; any seed's stream, `r-a1/agent/1` included                               | They recompute completed material, and cannot change without changing registered hashes                                                                                                                                                                                                                                                                     | §10, O7                                             |
| P9  | The frozen bundle: its scripts, and the archive holding a second copy                                                                                                                                                                                                              | `research/frozen/recalibration-r1-r2/` (80 files and `MANIFEST.sha256`; its README lists the scripts at lines 45-51, 67-72) and `research/frozen/recalibration-r1-r2.tar.gz`                                                                                                                                                                                                                                                                                                                                 | R1/R2 itself, not an R-A1 registration                                                       | Frozen byte for byte                                                                                                                                                                                                                                                                                                                                        | policy (§9)                                         |
| P10 | The research tier: `pnpm test:research` (`package.json:32`), or vitest run directly with `vitest.research.config.ts`                                                                                                                                                               | `engine/reference.research.test.ts:141-143` and the tests after it (the engine over the HSD-4 vectors, i.e. the completed validation's exact check); `commands.research.test.ts:131-219` (the harness on copies of the real `preregistration/` and `reference/`, with row seeds replaced: its `frozen-vectors` check reruns the completed validation's check over the real vectors); `commands.research.test.ts:34-42, 44-84, 211-215`                                                                       | registered workloads, under the owner's authorization                                        | The first two recompute completed material; the others change expectations                                                                                                                                                                                                                                                                                  | §10, O7 (the first); §4.2 and §4.10 (the harness)   |
| P11 | Documentation                                                                                                                                                                                                                                                                      | `research/README.md:43, 44, 46, 48, 50, 54-56`; `modules/research/README.md:30, 31, 33, 48`; `apps/api/README.md:52`; `apps/command-centre/README.md:82`; `packages/contracts/src/research.ts:32`; comments in `commands.ts:44-56`, `runs/record.ts:22-25, 231-238`, `runs/file-read-model.ts:10-17`, `testing/seed-cap.ts:16-17`, `tests/architecture/research-tiers.test.ts:17`; the tools' docstrings                                                                                                     | none                                                                                         | Routine instructions are unrequested registered workloads; the descriptions become false or incomplete                                                                                                                                                                                                                                                      | §4.9                                                |

**The pre-ledger window, entry point by entry point:**

- **`run-agent` and `validate-a3`** are the only commands that start a registered workload. Each runs only its own kind of registration, and both get the claim (§4.1, §4.2).
- **`replay`, the library, the API and `crosscheck_agent.py`** refuse every registered record in every state but one: a completed registration's ledgered result. That one the CLI and the API verify, never recompute. So none of them has a window.
- **`check_vectors_per_agent.py`** refuses unconditionally.
- **P8 and the HSD-4 research-tier test** remain only by the owner's explicit authorization, and are §10, O7. The research-tier harness is rewritten so that it no longer touches registered material (§4.10).
- **The ordinary tier** uses `r-a1/test/` seeds, except the registered known-answer draws `random.test.ts` makes through its accessor (CLAUDE.md's known-answer exception, guard 1). The end-to-end test's paced `run-agent` runs on the unregistered `r-a1/test/e2e-live`.
- **Code built or checked out before the implementation** enforces nothing of this (§9).

**Already covered by Part E, kept unchanged or strengthened:**

- the ledger read first, and refused when missing, malformed or incomplete (`readLedger`, lines 248-265);
- the completed refusals, with every result checked (`refuseCompleted`, 298-313);
- the request flag (`requireRequest`, 316-320), still checked first, so Part E's test (h) is unchanged;
- `validate-a3`'s refusal of `--out`;
- `requireRegisteredFile`'s explicit failures;
- guards 1 to 5 and the root rule;
- the cap, which is strengthened (§4.8);
- `io()`'s refusal of the repository as a working directory.

## 4. Proposed enforcement

### 4.0 The registered set: `registration-data.ts` and `registrations.ts`

**`modules/research/src/registration-data.ts`** imports nothing, so that the test instrument (§4.8) can read it without the module-mock cycle `seed-cap.ts:15-17` describes. It holds:

- **`COMPLETED_REGISTRATIONS`** and its type, moved from `commands.ts`. The ledger file does not change.
- **`REGISTERED_REGISTRATIONS`,** new. Every registered file, with:
  - its hash;
  - its kind;
  - its workload seeds and known-answer seeds;
  - for material, the registration whose exact check names it.

  Today, as §2.1's table gives them:
  - `preregistration/validation-config.json` `875bd807…`;
  - `preregistration/demo-agent.json` `15cf322b…`;
  - `preregistration/PREREGISTRATION.md` `620dee7c…`;
  - `reference/reference-vectors.json` `4f4800a1…`.

  The list is append-only: an entry is never removed, even when its file leaves the registry. Guard S6 holds it against every version of the registry in history.

**`modules/research/src/registrations.ts`** holds `LEDGER`, `formatLedger` and `parseLedger` (moved from `commands.ts`) and these helpers. It imports `registration-data.ts` and `fnv1a64` from `engine/random.js` (no cycle: `random.ts` imports nothing).

- **`sameSeed(a, b)`:** `fnv1a64(a) === fnv1a64(b)`, the only seed comparison.
- **`effectiveRegistrations(injected)`:** the registered and completed sets followed by `injected`, deduplicated by (file, sha256). Tests can only add.
- **`recordNaming({ seed, label }, registrations)`:** every registration that has a seed of either kind `sameSeed` as `seed`, or whose file is `label`. Used to refuse records.
- **`executionNaming(seed, registrations)`:** the registrations whose workload seeds include one `sameSeed` as `seed`, and those naming it only as a known-answer seed, kept apart. Used to authorise execution.
- **`ledgeredResultOf(fileSha256, completed)`.**
- **`claimPathsOf(registration)`.**

**Around them:**

- `commands.ts` re-exports the moved names, and exports `seedsNamedBy` for guard S6.
- **`CommandIo` gains an additive, test-only field, `registrations?`.** It is routed through `effectiveRegistrations` into every check and every library call (`replay(record, { registrations })`). The scratch `io()` in `src/testing/commands.ts` passes the scratch registration. `src/bin/research.ts` passes neither this field nor `registrationCommit` (guard S4).

### 4.1 Execution claims, and `run-agent`

**The claim.** Two copies of one JSON file. It holds:

- the registration's file, hash and kind;
- its workload seeds and known-answer seeds;
- the command and the output paths;
- the commit and the start time.

| Copy   | Where                                                                                                                                   | Why                                                                                          |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| First  | `<common git directory>/ecosystem/research-claims/<registration sha256>.json` (`git rev-parse --path-format=absolute --git-common-dir`) | shared by every worktree of the repository, and untouched by checkout, stash, clean or reset |
| Second | `research/r-a1/claims/<registration sha256>.json`                                                                                       | committed and pushed straight away, and ledgered at completion                               |

- **How each copy is created.** Exclusively, with the existing link-based `writeNew`, in that order. An existing copy is refused with its own fixed text: "An execution claim for this registration already exists: nothing is run."
- **Partial creation.** A failure after the first copy is a failure after the claim (§2.3).
- **Each execution claims exactly one registration.**

**When a registration counts as claimed.** Any of these:

- either copy exists, whatever its content;
- `git log --all --full-history -1 --format=%H -- research/r-a1/claims/<sha256>.json` prints a commit. That covers any branch, any remote-tracking ref, and a claim merged away;
- git cannot answer, which fails closed.

Reflogs are not read: they expire. The claimed refusal is: "This registration has already been executed and awaits its ledger entry: it never runs again, and its records are never replayed." Exit 1, before any draw.

**Every claim is read, from three places,** before any classification:

- the common directory;
- the working tree;
- history, through `git log --all --full-history --diff-filter=A --name-only --format= -- research/r-a1/claims/`, then `git show <commit>:<path>`.

**What the claims do:**

- **Their seeds count as registered.** Each claim adds its registration's seeds, both kinds, to the registered set the commands use.
- **A bad claim refuses everything.** A claim that cannot be parsed, a claim not named `<64 hex>.json`, or a claim naming a registration that is in neither the effective set nor the ledger refuses every `run-agent`, `validate-a3` and `replay` of a record, whatever their classification, before any draw.

**The registration's repository.**

- **When it is required.** Whenever any source classifies a workload as registered: the effective set, the working directory's registry, or a claim.
- **What it requires:**
  - the working directory is the top level of a git repository (`realpath` of `git rev-parse --show-toplevel` equals `realpath` of the working directory);
  - the registry exists there;
  - `git rev-parse --verify --quiet <REGISTRATION_COMMIT>^{commit}` exits 0. The `^{commit}` peel is what checks existence: it exits 1 when the commit is absent and 128 on other failures;
  - `registeredHashes` passes;
  - every file the registry lists at that commit is in the effective set.
- **Otherwise the command refuses, before any claim.** Exit 1 and any other git failure both refuse. So a scratch directory with a copied ledger, or a subdirectory holding an ignored copy of `research/r-a1`, can never run a registered workload.
- **Unregistered workloads** need none of this, as today.

**`run-agent`'s order** (lines 528-623). Every step before step 6 refuses with no draw:

1. **Usage, and the specification read and parsed** (today).
2. **The ledger:** `readLedger`. A completed registration, or its material, is refused through `refuseCompleted`. It is matched by a `sameSeed` seed of either kind (Part E's seed rule, now by stream), and also, new, by the specification's path as a label and by its hash.
3. **The claims read; the registration verified.**
   - **The claims** are read (above).
   - **If any source classifies the workload as registered,** the registration's repository is required.
   - **Otherwise,** if the working directory has a registry or the registration commit (`git rev-parse --verify --quiet <REGISTRATION_COMMIT>^{commit}`), `registeredHashes` still runs. A registered file edited to drop its seed, or a deleted registry, is refused before classification.
4. **Classified registered** if its specification is in the registration directory, or its seed is `sameSeed` as any registered seed of either kind: the effective set, the working directory's registry (`registeredSeeds`, which now keeps every naming registration), or any claim.
5. **For a registered workload:**
   1. `--authorised-registration` must equal a naming registration's hash. This is Part E's check, first, so the refusal without a flag is unchanged.
   2. `run-agent` runs only an agent registration that the registry at the registration commit lists. Everything else is refused whatever the flag: "This seed belongs to a registration that run-agent does not run: nothing is run." That covers:
      - a seed that a validation, a material or a superseded registration names;
      - a seed named only as a known-answer seed;
      - a seed named by two agent registrations.
   3. That registration has no claim.
   4. A pre-registered specification equals its registered file (today's `preregistrationOf`).
   5. The output's real path is under `research/r-a1/runs/`, so the ledger can list it.
   6. The output does not exist (today).
   7. The provenance is readable (today).
6. **The claim:** both copies, in order. Only then does `simulateAgent` run.
7. **An unregistered workload** (test seeds) runs as today, with no flag and no claim.

### 4.2 `validate-a3` (`commands.ts:758-919`)

Every existing refusal stays in its place. These are added or changed:

- **The claims are read** first, and the registration's repository is required (§4.1).
- **`validate-a3` runs only its own validation registration,** listed in the registry at the registration commit. A superseded one is refused.
- **The configuration's other contents.** All are refused before any draw:
  - rows on a seed of another registration, of either kind, compared by `sameSeed` (lines 780-787 widened);
  - exact checks that name another registration's file by hash (§2.1, material).
- **Known-answer seeds of another registration** are outstanding decision O3.
- **The claimed check** comes right after the flag check (line 791).
- **The claim** is created after the clean-tree check (824-829) and before `checkGenerator` (830), the first draw. A run interrupted at any later point leaves its claim. A deleted result file no longer reopens the window.
- **No interrupted-run test.** Guard 3 allows ordinary tests to run `validate-a3` only through `refuseValidateA3`, and killing a run in progress would mean running the harness. The claim is written synchronously before the first draw, so a failure after the claim (T33) and a kill after it leave the same state. M50 proves the order.

### 4.3 The CLI `replay` command

Nothing in this order recomputes a registered record:

1. **Usage:** exactly `replay <record>`. Any other argument is refused, the old flag included: no hash authorizes the replay of a registered record.
2. **The ledger:** `readLedger`.
3. **The claims read; the registration verified.**
   - **The claims** are read (§4.1). An unreadable or unknown claim refuses.
   - **The registration.** If the working directory has a registry, or `git rev-parse --verify --quiet <REGISTRATION_COMMIT>^{commit}` exits 0, `registeredHashes` runs. A changed or deleted registry, a registered file edited to drop its seed, or a registered file the effective set does not know is refused before classification.
4. **One read.** The record's bytes are read once. Every later step hashes and parses those same bytes.
5. **A ledgered result's own path.**
   - **How paths are compared.** The record's path and each ledger result's path are compared in one form: the file's real path if it exists; otherwise its directory's real path joined with its name; otherwise the `resolve` form.
   - **On a match,** the bytes' hash must equal the result's. A missing or altered result fails explicitly, naming the file (`requireRegisteredFile`'s texts).
6. **The record** is parsed from those bytes.
7. **A record that names a completed registration,** by a `sameSeed` seed of either kind or by label:
   - every result of every naming registration is checked first (`refuseCompleted`'s rule);
   - a ledgered result is verified, not recomputed: "Verified by its ledger hash: the ledgered result of <file> (sha256 <hash>). A completed registration is never recomputed." Exit 0;
   - anything else is refused: "This record names a completed registration but is not its ledgered result: it is never recomputed."
8. **A record that names any other registration,** by a `sameSeed` seed of either kind (claims' seeds included) or by label, in any state, is refused: "A registered record is never replayed before its result is in the ledger, and never recomputed after."
9. **A labelled record whose label names no registered file** is refused (today's text: "The record's pre-registration is not the registered file.").
10. **Anything else,** an unlabelled record on an unregistered seed, replays as today. `replay` passes `io.registrations` to the library.

### 4.4 The library refuses every registered or labelled record (`runs/record.ts`)

- **`replay(record, options?)`** refuses, unconditionally:
  - any record `recordNaming` matches in `effectiveRegistrations(options.registrations)`, completed or not, by a seed of either kind or by label. A ledgered result is included: the library never verifies, and the CLI and the read model serve ledgered results without calling it;
  - any record carrying a pre-registration label.
- **`simulateRun(spec, onProgress?, every?, options?)`** refuses any seed `sameSeed` as a registered seed of either kind.
- **The error.** `RegisteredWorkloadRefusedError`: fixed text, declared safe with `setLogPolicy`, carrying no values. No caller handles it specifically: the dispatcher reports it as exit 1, the API as its fixed 500, and nothing turns it into success.
- **The engine** does not change. Guard S1 confines its primitives.
- **The comments** at `runs/record.ts:22-25` and `:231-238` say so.

### 4.5 The API serves only ledgered results and test-seed records (`runs/file-read-model.ts`)

`createRunFileReadModel(path, options?)` takes additive `options.registrations` for tests. The production call passes the path alone (guard S4). `load()` reads the file's bytes once, and works only on them:

1. **The file itself.**
   - **The path is normalised** as in §4.3, step 5.
   - **A ledger path must hold its result.** If the normalised path ends with `/research/r-a1/<file>` for a completed registration's result, the bytes' hash must equal that result's. Otherwise `RunRecordUnavailableError`, before parsing.
2. **The record** is parsed from those bytes.
3. **Registered or labelled records must be ledgered results.** This covers a record matching any registration of the effective set (a `sameSeed` seed of either kind, or its label), and any record carrying a label: labelled and unlabelled alike (ruling 3).
   - **If it is a result of a completed registration naming it,** it is served from its stored days (`answersFor`), with no replay.
   - **If not,** `RunRecordUnavailableError`.
4. **An unlabelled record matching no registration** is replayed only if its seed begins `r-a1/test/`. Anything else gets `RunRecordUnavailableError`.
   - **Why.** This fail-closed addition goes beyond ruling 3 (§10, O6): a registration the code does not yet know is still never recomputed.
   - **Its safeguard.** Guard S6 holds that no registered seed begins `r-a1/test/`.

**The error's text** stays fixed, and gains a clause: "…or is a registered record that is not its ledgered result."

**Unchanged:**

- **`apps/api`'s production code.** With `RESEARCH_RUN_FILE` set to RA1-0001.json, the record is served after its hash check, without recomputation.
- **The dashboard's live view** of a paced run, for test-seed runs only.

### 4.6 The Python tools

**Their hashes change.** Neither unregistered tool is recorded by hash anywhere: `crosscheck_agent.py` is `b038c271…` and `check_vectors_per_agent.py` is `53aac18b…`. Both change, and their new hashes are recorded in STATUS.

**How each refuses.** Each finds the repository root from its own location, and refuses with fixed text, exit 1. The refusal comes before any import of numpy, `rng_v1`, the exporter or a frozen file. No such import or loader call exists at module level (guard S3).

**`crosscheck_agent.py` refuses every registered or labelled record.**

- **Arguments.** It takes exactly `RECORD.json`.
- **Embedded, in one marked block** (guard S5 holds them equal to the code's):
  - `REGISTERED_REGISTRATIONS`, with kinds and both seed kinds;
  - `COMPLETED_REGISTRATIONS`;
  - the registry's sha256.
- **What it reads.** It never parses a registered file. Seeds come from the embedded block, and registered files are checked by hash only.
- **Its checks,** as `main()`'s first statements:

| Check                                   | Refused when                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| The record                              | not readable JSON                                                                                                                          |
| The ledger                              | missing, malformed, or lacking any embedded completed registration unchanged                                                               |
| The registry                            | missing, malformed, or its hash differs from the embedded one                                                                              |
| The registered files                    | any listed file missing, or its hash differs from its registry line                                                                        |
| A completed registration                | the record names one (FNV-1a 64 seed of either kind, or label): "A completed registration is never recomputed."                            |
| Any other registered or labelled record | the record names another embedded registration, by seed hash or label, or carries any label: "A registered record is never cross-checked." |

An unlabelled record on an unregistered seed passes the checks. Its later run of frozen code stays under the owner's frozen-code policy, as in session 9 (§10, O5).

**`check_vectors_per_agent.py` refuses unconditionally.**

- **The refusal.** The first statement of `main()` refuses, whatever the arguments.
- **Why.** The tool would run the frozen `r1_run.py` over `reference/reference-vectors.json`, which is material of the completed validation registration (§2.1). Ruling 1 forbids any Python entry point to recompute a completed registration, so the flag of revision 1 is withdrawn.
- **Its docstring** says that any future use needs a separate authorization and a change to the tool.

### 4.7 Static guards (`tests/architecture/research-tiers.test.ts`)

| Guard                          | What it holds                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1, imports that can recompute | Reads every import, re-export, dynamic `import()` and `require`, by the imported binding, so an alias is caught. Rules below                                                                                                                                                                                              |
| S2, living documents           | No command line runs `crosscheck_agent.py` on a registered record, or `check_vectors_per_agent.py` at all, the tools' own docstrings included; `research/README.md` keeps its four authorization statements; `.env.example` keeps its fixed phrase for `RESEARCH_RUN_FILE`                                                |
| S3, the Python tools           | No numpy import, `module(`, `spec_from_file_location`, `exec_module` or `open(` at module level. In `crosscheck_agent.py`, the checks come before `import numpy`, `module("export_reference_vectors")` and `module("rng_v1")` inside `main()`. In `check_vectors_per_agent.py`, the refusal is `main()`'s first statement |
| S4, entry points               | `apps/api/src/main.ts` calls `createRunFileReadModel` with the path alone; `src/bin/research.ts` passes neither `registrationCommit` nor `registrations`                                                                                                                                                                  |
| S5, the tool's embedded values | `crosscheck_agent.py`'s embedded `REGISTERED_REGISTRATIONS`, `COMPLETED_REGISTRATIONS` and registry hash equal the code's constants and the working tree's `PREREGISTRATION.sha256`, read at run time, never as literals                                                                                                  |
| S6, the registered set         | A pure function, `registeredSetProblems`, tested on scratch registry histories (T46), applied to the real repository. Rules below                                                                                                                                                                                         |
| S7, Python invocations         | Every `python3` call in an ordinary test names a script that the tools test's helper copied into its own scratch tree; no script path under the repository                                                                                                                                                                |

**S6's rules:**

- **Every listed file is in the list.** Every version of `PREREGISTRATION.sha256` in history (`git log --all --full-history --format=%H -- <registry>`, each read with `git show`, hashes only), and the working tree's, lists only (file, sha256) pairs of `REGISTERED_REGISTRATIONS`. That makes the list append-only.
- **Each registered JSON file's seeds match, per kind and as a set,** read where it is listed:
  - workload seeds: the agent's `seed`, or the rows (`rowSeedsOf`);
  - known-answer seeds: the known-answer vectors.

  `seedsNamedBy` merges the kinds, so each kind is compared separately.

- **Material is checked by hash only.** `reference/reference-vectors.json` is never parsed.
- **No registered seed begins `r-a1/test/`.**

**S1's rules, for production files.**

- **Engine imports.**
  - **Inside `engine/`:** outside these rules (`engine/run.ts:12, 126` imports and re-exports `RNG_ID`).
  - **`runs/record.ts` and `commands.ts`:** may import anything from `engine/`, but re-export no engine value.
  - **`registrations.ts`:** `fnv1a64` only.
  - **`registration-data.ts`:** imports nothing.
  - **Every other file:** types, plus the constants used today (`RISK_UNIT` and `SQ` from `engine/constants.js`, `ENGINE_VERSION` and `METHODOLOGY` from `engine/run.js`).
  - **Refused outside `engine/`, `runs/record.ts` and `commands.ts`:** a namespace import, an `export *` or `export * as`, a dynamic `import()` or a `require` of `engine/`.
- **`replay` and `simulateRun`.**
  - **Who may import them** from `runs/record.js`: only `commands.ts` and `runs/file-read-model.ts`, the latter `replay` alone. `index.ts` re-exports them.
  - **Refused outside `commands.ts`:** a namespace import, an `export *`, a dynamic `import()` or a `require` of `runs/record.js`.
  - **Through `index.ts`:** no file imports them from it.
- **The public surface.** `index.ts`'s value exports are an allowlist of today's names: `createMockResearchReadModel`, `createRunFileReadModel`, `RunRecordUnavailableError`, `buildRecord`, `replay`, `runRecordSchema` and `simulateRun`.
- **Other packages and apps** neither import nor re-export `replay` or `simulateRun` from `@ecosystem/research`, nor reach the package by a namespace import, an `export *`, a dynamic `import()` or a `require`.
- **Outside the rule:** `mock/random.ts`'s own `createRandom`, local identifiers such as `step`, and test code.

**S2's scope.**

- **Covered:** the repository's README files (except `research/frozen/**` and `docs/decision-support/**`), `.env.example`, and the tools' docstrings.
- **Historical records** keep their text: STATUS's session log, `NOTES.md` and `closeout/`.
- **The fixed phrase:** "a completed registration's record is served by its ledger hash, never recomputed; any other registered or labelled record is refused".

**Existing guards change:**

- **Guard 2** restricts `REGISTERED_REGISTRATIONS` as it restricts `COMPLETED_REGISTRATIONS`: the same allowed files, plus `seed-cap.ts`, which reads `REGISTERED_REGISTRATIONS` and the ledger, never `COMPLETED_REGISTRATIONS`. It gains no exception: the tools test needs no registered path.
- **The root rule** is unchanged; S7 covers the Python tools.

### 4.8 Proving that no refusal draws

**The instrument** (test-only, `src/testing/seed-cap.ts`):

- **Keyed by stream.** The cap and a new forbidden set compare seeds by `fnv1a64`, which the setup file takes from the original module and passes to the wrapper. A colliding seed is therefore capped and forbidden like its twin.
- **The cap's seeds** come from a pure, exported `cappedSeedsFrom(ledgerText, registrations)`: the ledger's seed lines and every seed, of both kinds, of `REGISTERED_REGISTRATIONS`. A registered seed not yet completed is therefore capped too. The set is built once and never cleared.
- **`forbidSeed(seed)`.** In the wrapper, `createRandom` on a forbidden seed is checked before the real `create(seed)` and before the cap's count, so no draw is made. The request is recorded, and a `ForbiddenSeedError` is thrown: its own class, whose text matches no refusal.
- **`takeForbiddenRequests()`** returns the recorded requests and clears them. **`clearForbiddenSeeds()`** lifts the forbidden set.
- **The `afterEach` hook** of the setup file runs both in a `finally`, leaves the cap's set alone, and fails the test if any request was taken. A draw swallowed by a catch-all, such as `runResearchCommand`'s turning of any error into exit 1, still fails the test.
- **Its own test** (T41) uses a spy `create`, and `cappedSeedsFrom` with a scratch registration not yet completed.

**The collision pair.** Two distinct `r-a1/test/` seeds with the same `fnv1a64`.

- **How it is found.** Once, during implementation, with a short C program in the scratchpad: Pollard's rho over `r-a1/test/fnv/<16 hex digits>`, about 2³² hash evaluations, with no engine and no stream.
- **Where it lives.** It is written into commit 1's tests as literals, with the program's description in commit 1's message and commit 7's STATUS entry.
- **How tests use it.** Each test first asserts that the two seeds differ and their hashes are equal.

**The proof strategy, refusal path by refusal path:**

| Refusal                                                          | Where                                                                                  | How "no draw" is proven                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replay`'s refusals (§4.3)                                       | in process                                                                             | The case's seed and twin are forbidden after setup, and the request record must be empty; the refusal is asserted by text. The library's guard is a second barrier: a mutated `replay` command that recomputes fails on its output, since the library refuses first. Ordering: M4, M17, M18 |
| `run-agent`'s refusals before the claim, and the claimed refusal | in process                                                                             | The same; ordering: M37a, M37b, M38                                                                                                                                                                                                                                                         |
| A second `run-agent` after an interrupted run                    | in process (T29: a paced run whose output stream fails after the first partial record) | The second run's seed is forbidden; M37b shows that a claim created only after the run's draws would let it draw                                                                                                                                                                            |
| `validate-a3`'s refusals and the claimed refusal                 | in process, through `refuseValidateA3`                                                 | The configuration's seeds are forbidden; ordering: M49, M50                                                                                                                                                                                                                                 |
| The library                                                      | in process                                                                             | The seeds, twins and constant seeds are forbidden (T18); refusals are asserted by class, so a `ForbiddenSeedError` cannot pass for one; M22, M25                                                                                                                                            |
| The read model                                                   | in process                                                                             | The same, at module level. The API test shows the answers only, since an app's test cannot import the module's helpers                                                                                                                                                                      |
| The Python tools                                                 | a child process (`python3 -I -B`)                                                      | The refusal text before any import is asserted. The executed script is a copy the helper made in a fresh scratch tree with no other `.py` file and no frozen bundle, so no draw is possible (S7, T45). S3 holds the order                                                                   |

**The read model's double read** (§4.5) cannot be raced deterministically in a test. It has no mutation, and review checks it.

### 4.9 Documentation

**`research/README.md`:**

- **line 43:** the tools;
- **line 44:** the constants, now in `registration-data.ts`;
- **lines 46 and 48:** replay verifies a completed record by its ledger hash and refuses every other registered record;
- **line 50:** the Prettier exemption list gains `claims/`;
- **lines 54-56, the verification block:** it keeps the replay of RA1-0001, adds the registry, ledger, manifest and archive hash checks, and drops both Python lines;
- **a short section** on claims and completion (§2);
- **four authorization statements S2 holds:** the registered exporter, `rng_v1.py` on a registered seed, the frozen bundle's scripts (including those its own README lists), and `pnpm test:research` each run only under the owner's explicit authorization.

**Also updated:**

- `modules/research/README.md:30, 31, 33, 48`, and file-list entries for the two new modules and the claims;
- `apps/api/README.md:52`;
- `apps/command-centre/README.md:82`: a record being written advances live only on a test seed;
- the comment at `packages/contracts/src/research.ts:32`;
- the code comments listed in P11;
- `.env.example`'s comment for `RESEARCH_RUN_FILE`;
- the root README's prerequisites: python3, with no numpy needed;
- `.prettierignore`, which gains `research/r-a1/claims/` (commit 3), so that `pnpm format` never rewrites a claim's ledgered bytes.

**Unchanged:**

- **The command centre's code.** "Replayable from its run record" (`labels.ts:110`) states that the run is determined by its record.
- **CLAUDE.md.**

### 4.10 The research tier (updated, never run)

These edits are checked by typecheck, lint and review only: `pnpm test:research` never runs under this proposal.

**In `commands.research.test.ts`:**

- **lines 34-42,** the replay of RA1-0001, now expect the ledger-hash verification;
- **lines 44-84,** a forged-hash copy of RA1-0001 and a test record with demo-agent's label, now expect §4.3's step 7 refusal;
- **lines 131-219, the harness,** are rewritten so that they copy no registered file. They use a scratch configuration with test-seed rows and test-seed known answers (`knownAnswersOf`) and the dummy vectors file, and pass the scratch registration through `io()`. §4.2 would refuse its current form, which names the completed validation's material and its known-answer seeds;
- **lines 211-215,** the second run, now expect the claimed refusal instead of "runs once".

The rewrite takes the harness out of §10's O7.

## 5. Tests (ordinary tier)

**The setup:**

- **Test seeds only.** Every case runs on scratch registrations with `r-a1/test/` seeds, injected through `io()` or `options.registrations`. A case that tests a missing or changed registration runs without injecting the affected one.
- **"No draw"** means the case's seed and its twin are forbidden after setup, and no request is recorded.
- **A completed scratch registration** is made by running a scratch registered agent once, then writing its record (and from commit 3 its claim) into a scratch ledger.
- **The shared-seed shape** copies RA1-0001's: two registrations name one seed, and the record is the second's result.
- **The twin** is the collision pair's other seed.
- **`validate-a3` runs only through `refuseValidateA3`.**

| #                                         | Case                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Expected                                                                                                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`replay`** (commit 2)                   |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T1                                        | An unlabelled record on an unregistered test seed, in a scratch repository without the registration commit                                                                                                                                                                                                                                                                                                                                                | replays, exit 0                                                                                                                                                                                        |
| T2                                        | A completed scratch registration's ledgered record                                                                                                                                                                                                                                                                                                                                                                                                        | "Verified by its ledger hash …", exit 0; no draw                                                                                                                                                       |
| T3                                        | A second argument: the old flag with the right hash, or any word; for a ledgered, a registered and an unregistered record                                                                                                                                                                                                                                                                                                                                 | the usage refusal; no draw                                                                                                                                                                             |
| T4                                        | The shared-seed shape                                                                                                                                                                                                                                                                                                                                                                                                                                     | verified as the second registration's result; no draw                                                                                                                                                  |
| T5                                        | A byte-identical copy of the ledgered record elsewhere; then the ledger-path file missing, and altered                                                                                                                                                                                                                                                                                                                                                    | verified; then the explicit failure naming the ledger-path file; no draw                                                                                                                               |
| T6                                        | The ledger-path file truncated, or replaced by a valid unlabelled record on another forbidden test seed; each given as relative, `./`, absolute, a link outside `research/r-a1`, and a link in `runs/` under another name                                                                                                                                                                                                                                 | "required reference file differs: research/r-a1/<file> …"; no draw                                                                                                                                     |
| T7                                        | The ledgered record missing; the working directory the real directory with the record given through a link to it, and the reverse                                                                                                                                                                                                                                                                                                                         | "required reference file missing: …"; no draw                                                                                                                                                          |
| T8                                        | Records naming a completed registration but not its ledgered result: partial copy, forged label, changed days, unlabelled on the completed seed, on its twin, and one on the shared seed that is neither registration's result. A variant with another naming registration's result missing                                                                                                                                                               | "… not its ledgered result …", exit 1, stdout empty; no draw. The variant names the missing result                                                                                                     |
| T9                                        | The ledger missing, malformed, altered or incomplete                                                                                                                                                                                                                                                                                                                                                                                                      | the ledger refusal; no draw                                                                                                                                                                            |
| T10                                       | **Pre-ledger refusal:** a registered scratch agent, not executed: its labelled record; an unlabelled record on its seed; on its twin; on a validation's known-answer-only seed                                                                                                                                                                                                                                                                            | "A registered record is never replayed before its result is in the ledger …"; no draw                                                                                                                  |
| T11                                       | Without injecting the registration: the registry changed (committed or not), deleted (uncommitted, and committed), or a registered file edited to drop its seed                                                                                                                                                                                                                                                                                           | the registration-changed refusal, before classification; no draw                                                                                                                                       |
| T12                                       | The registry at the registration commit lists a file the effective set does not know                                                                                                                                                                                                                                                                                                                                                                      | the stale refusal; no draw                                                                                                                                                                             |
| T13                                       | A labelled record whose label names no registered file                                                                                                                                                                                                                                                                                                                                                                                                    | "The record's pre-registration is not the registered file."; no draw                                                                                                                                   |
|                                           | **The existing tests that change:** `commands.test.ts:195-197` (now T10's refusal); `:237-240` (keeps the registration-changed refusal, from step 3); `:243-293` (now T10's text)                                                                                                                                                                                                                                                                         |                                                                                                                                                                                                        |
| **The library** (commit 2)                |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T15                                       | `replay` of a record naming an injected registration, completed or not, by workload seed, twin, known-answer seed or label; a ledgered result included                                                                                                                                                                                                                                                                                                    | `RegisteredWorkloadRefusedError`, by class and text; no draw                                                                                                                                           |
| T16                                       | `replay` of a record whose label names no registered file                                                                                                                                                                                                                                                                                                                                                                                                 | refused; no draw                                                                                                                                                                                       |
| T17                                       | `simulateRun` with an injected registered seed of each kind, and with a twin                                                                                                                                                                                                                                                                                                                                                                              | refused, by class; no draw                                                                                                                                                                             |
| T18                                       | **Additivity.** Every constant seed is forbidden (read from the constants at run time), with `registrations: []`, for: `replay` by each constant label and seed, and `simulateRun` by each seed. From commit 4, also the read model, and a ledger-path case: a scratch file at `<scratch>/research/r-a1/<result file>` for each constant result, built at run time, holding an unlabelled record on a forbidden unregistered test seed                    | refused; no request recorded                                                                                                                                                                           |
| T19                                       | Test-seed records and specifications                                                                                                                                                                                                                                                                                                                                                                                                                      | replay and simulate as today                                                                                                                                                                           |
| **`replay` and `run-agent`** (commit 3)   |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T14                                       | **Claims.** An executed (claimed) registration's labelled record and an unlabelled record on its seed. A superseded registration's claim, recording its seeds, and a record on those seeds. A claim only in history (both copies absent). A malformed claim, one misnamed, and one naming an unknown registration, each with `replay` of an unregistered test-seed record, an unregistered `run-agent` and a refused `validate-a3`                        | T10's refusal, or the bad-claim refusal for every command; no draw                                                                                                                                     |
| T20                                       | A registered scratch agent's first run with its hash, the registration present in every source (constant by injection, registry, then its own claim)                                                                                                                                                                                                                                                                                                      | runs once; exactly one claim, with both copies, naming the registration, its kind, its seeds, the command and the output; the registration counted once                                                |
| T21                                       | A second execution, with the hash: the same specification to a new `--out` under `runs/`; an unregistered specification on its seed; one on its twin                                                                                                                                                                                                                                                                                                      | the claimed refusal; no draw                                                                                                                                                                           |
| T22                                       | **Claim anchors.** Each case removes every other anchor and asserts it is absent: the working-tree claim committed then deleted (no common-directory copy); the claim only in another worktree's common directory, uncommitted; the claim committed only on another branch (no copies); the claim merged away with `-s ours` and its side branch deleted (no copies); a malformed claim; a ref to a missing object, so that only the history lookup fails | the claimed refusal, or the claims-history refusal; no draw                                                                                                                                            |
| T23                                       | **Refusals before the claim leave no claim.** Each, through the route of a specification outside `preregistration/` on the registered seed:                                                                                                                                                                                                                                                                                                               | each refused, with no claim and no draw; then the correct request runs                                                                                                                                 |
|                                           | - **the request:** no flag; a wrong flag; the twin without a flag;                                                                                                                                                                                                                                                                                                                                                                                        |                                                                                                                                                                                                        |
|                                           | - **the output:** already there; outside `research/r-a1/runs/`;                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
|                                           | - **the registration:** the specification differing from it; the registry changed, deleted (uncommitted and committed), a registered file edited to drop its seed, or the registry listing an unknown file;                                                                                                                                                                                                                                               |                                                                                                                                                                                                        |
|                                           | - **the seed:** a superseded registration's, with its hash; a validation's row seed, and a seed named only as a known-answer seed, each with the validation's hash;                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                                        |
|                                           | - **the claim:** the common-directory claim location occupied by a file                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                                        |
| T24                                       | **No registration repository:** a scratch directory with a copied ledger and MANIFEST and no registry, a registered seed injected, flagged; and a subdirectory of the repository holding a copy of `research/r-a1`                                                                                                                                                                                                                                        | refused, no claim, no draw                                                                                                                                                                             |
| T25                                       | A seed named by two agent registrations that are not completed                                                                                                                                                                                                                                                                                                                                                                                            | refused before any claim; no draw                                                                                                                                                                      |
| T26                                       | A seed that a validation names only as a known-answer seed and an agent registration names as its own; and a known-answer-only seed with no agent registration                                                                                                                                                                                                                                                                                            | the agent runs and claims only its own registration; the second is refused whatever the flag; no draw                                                                                                  |
| T27                                       | A completed scratch registration: by specification, seed, twin, label and hash                                                                                                                                                                                                                                                                                                                                                                            | the completed refusal; no draw                                                                                                                                                                         |
| T28                                       | **Failed after the claim:** an output that cannot be written, found at the final write after the draws                                                                                                                                                                                                                                                                                                                                                    | exit 1; the claim present; a retry gets the claimed refusal, with no draw                                                                                                                              |
| T29                                       | **Interrupted:** a paced registered run, in process, whose output stream fails at the first write after its first partial record                                                                                                                                                                                                                                                                                                                          | the claim and the partial record present; a second `run-agent` gets the claimed refusal, with no draw; `replay` of the partial record gets T10's refusal. From commit 4, the read model refuses it too |
| T30                                       | An unregistered test-seed specification, run twice                                                                                                                                                                                                                                                                                                                                                                                                        | both run; no claim                                                                                                                                                                                     |
| T31                                       | The claim helper: an existing copy in either place; the working-tree copy failing after the common-directory copy                                                                                                                                                                                                                                                                                                                                         | the existing-claim refusal, with its own text, nothing drawn; or the first copy kept, so the registration counts as executed and a retry gets the claimed refusal                                      |
|                                           | **The existing tests that change:** `commands.test.ts:183-189` and `:248-254` (their registered runs now write under the scratch repository's `research/r-a1/runs/`); `:350-367` (now the registration-changed refusal; `REGISTRY_UNREADABLE` keeps a test with an unreadable registered file committed at the scratch registration commit). Test (h), `:369-379`, is unchanged                                                                           |                                                                                                                                                                                                        |
| **`validate-a3`** (commit 3)              |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T32                                       | A claim exists for the scratch configuration's registration (the working-tree copy committed then deleted, or only the common-directory copy)                                                                                                                                                                                                                                                                                                             | the claimed refusal with the flag; no draw                                                                                                                                                             |
| T33                                       | **Failed after the claim:** a scratch configuration with wrong known answers on its own test seed, with its hash                                                                                                                                                                                                                                                                                                                                          | the generator refusal after at most 5 draws per known-answer stream (its rows never run); the claim present; a retry gets the claimed refusal, with no draw                                            |
| T34                                       | A configuration whose rows name another registration's seed of either kind (by string or twin), or whose exact checks name another registration's file by hash; and a superseded configuration with its hash                                                                                                                                                                                                                                              | refused before any draw                                                                                                                                                                                |
| T35                                       | Across commands: `run-agent` on a validation's row seed and on its twin, with the validation's hash, before and after a claim for it                                                                                                                                                                                                                                                                                                                      | refused whatever the flag; no claim; no draw                                                                                                                                                           |
| T36                                       | Part E's `validate-a3` refusals (ledger, completed, `--out`, flag, results present, hashes)                                                                                                                                                                                                                                                                                                                                                               | unchanged                                                                                                                                                                                              |
| **The read model and the API** (commit 4) |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T37                                       | An unlabelled record on an unregistered `r-a1/test/` seed                                                                                                                                                                                                                                                                                                                                                                                                 | served after replay                                                                                                                                                                                    |
| T38                                       | A completed registration's ledgered record, also in the shared-seed shape                                                                                                                                                                                                                                                                                                                                                                                 | served from its stored days; no draw                                                                                                                                                                   |
| T39                                       | Each refused, by class, with no draw:                                                                                                                                                                                                                                                                                                                                                                                                                     | `RunRecordUnavailableError`                                                                                                                                                                            |
|                                           | - **at its ledger path:** the ledgered record altered; the ledger-path file replaced by a valid unlabelled record on another forbidden test seed, by its plain path, through a linked file, through a linked directory, and through a `.` or `..` component;                                                                                                                                                                                              |                                                                                                                                                                                                        |
|                                           | - **at another path:** a record naming a completed registration that is not its ledgered result;                                                                                                                                                                                                                                                                                                                                                          |                                                                                                                                                                                                        |
|                                           | - **a completed registration's seed:** an unlabelled record on it, and on its twin;                                                                                                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                                        |
|                                           | - **a registration not completed (ruling 3):** a labelled record; an unlabelled record on its seed, on its twin, and on a known-answer seed;                                                                                                                                                                                                                                                                                                              |                                                                                                                                                                                                        |
|                                           | - **other records:** labelled with an unknown file; an unlabelled record on an unregistered seed outside `r-a1/test/`                                                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                                                        |
| T40                                       | The API (`research.integration.test.ts`): the five routes for T38's record; one route for an unlabelled record of a registration not completed                                                                                                                                                                                                                                                                                                            | answered from the stored days; the existing unavailable response                                                                                                                                       |
| **The instrument** (commit 1)             |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T41                                       | `forbidSeed` with a spy `create`: a forbidden seed and its twin; the cap on a twin; `cappedSeedsFrom` with a scratch registration not yet completed; in a later test, every constant seed and a seed `capSeed` capped earlier                                                                                                                                                                                                                             | `ForbiddenSeedError` without calling `create`, the request recorded then taken; capped as stated, still capped later                                                                                   |
| **The Python tools** (commit 5)           |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T42                                       | `crosscheck_agent.py`'s refusals, each its own fixed text, exit 1, before any import:                                                                                                                                                                                                                                                                                                                                                                     | refused                                                                                                                                                                                                |
|                                           | - **completed records,** by seed of either kind, label or twin;                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
|                                           | - **other registered records,** by label, seed or twin;                                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                                        |
|                                           | - **any labelled record;**                                                                                                                                                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                                        |
|                                           | - **the ledger** missing, malformed, header-only or incomplete, and a ledger with an extra entry for an embedded registration that is not completed, with a record naming it (it gets the registered-record text);                                                                                                                                                                                                                                        |                                                                                                                                                                                                        |
|                                           | - **the registry** missing, malformed or changed;                                                                                                                                                                                                                                                                                                                                                                                                         |                                                                                                                                                                                                        |
|                                           | - **a registered file** missing or altered;                                                                                                                                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                                        |
|                                           | - **a second argument**                                                                                                                                                                                                                                                                                                                                                                                                                                   |                                                                                                                                                                                                        |
| T43                                       | `crosscheck_agent.py` on an unlabelled test-seed record                                                                                                                                                                                                                                                                                                                                                                                                   | the checks pass: exit 1, no refusal text, the traceback ending at a missing module (numpy where absent, else the scratch copy's missing exporter)                                                      |
| T44                                       | `check_vectors_per_agent.py` with no argument, the old flag with the vectors' hash, and any argument                                                                                                                                                                                                                                                                                                                                                      | the unconditional refusal, exit 1, before any import                                                                                                                                                   |
| T45                                       | The tools helper given a script path under the repository                                                                                                                                                                                                                                                                                                                                                                                                 | refused at run time, before any process starts                                                                                                                                                         |
| **The static guards** (commits 1, 5, 6)   |                                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                                                        |
| T46                                       | S1 to S7 and the root rule on the tree, with `mock/`, `runs/answers.ts` and `engine/run.ts` unchanged; `registeredSetProblems` on scratch registry histories, including a superseded entry dropped from the list and a kind's seeds changed                                                                                                                                                                                                               | pass on the tree; each scratch defect reported                                                                                                                                                         |

**The Python cases.** In T42 to T45 the helper copies only the tool into a fresh scratch tree, and the test asserts that only the tool's marked block differs from the real one. The scratch tree holds:

- the tool, its marked block rewritten to scratch registrations on the collision pair and to the scratch registry's hash;
- a dummy registry and dummy registered files;
- no other `.py` file, and no real registered file.

Each runs as `python3 -I -B`.

## 6. Mutation checks

**The workspace.** Each check runs in a scratch git worktree or clone at its commit, with dependencies installed: S6 reads git history. Only the named test runs, and it must pass unmutated first.

- **A mutation that would recompute** reaches `createRandom` on a forbidden seed, or is refused by the library first and fails on its output.
- **The Python mutations** run on the helper's scratch copies.

None can execute a registered workload or frozen code.

| #                              | Mutation                                                                               | Must fail                                                  | Commit |
| ------------------------------ | -------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------ |
| **`replay`**                   |                                                                                        |                                                            |        |
| M1                             | Remove the ledger read                                                                 | T9                                                         | 2      |
| M2                             | Recompute a completed ledgered record                                                  | T2 (the library's refusal instead of the verification)     | 2      |
| M3                             | Accept a second argument                                                               | T3                                                         | 2      |
| M4                             | Check the ledgered path after parsing                                                  | T6                                                         | 2      |
| M5                             | Compare the ledgered path as given                                                     | T6, `./` and absolute                                      | 2      |
| M6                             | Compare the `resolve` forms without `realpath`                                         | T6 links; T7 links                                         | 2      |
| M7                             | Compare the directory's real path, not the file's                                      | T6 links                                                   | 2      |
| M8                             | Skip the check of every naming registration's results                                  | T5 variants; T8 missing result                             | 2      |
| M9                             | Drop the "not its ledgered result" refusal                                             | T8                                                         | 2      |
| M10                            | Detect a completed registration by label only                                          | T8, unlabelled                                             | 2      |
| M11                            | Use the first naming registration                                                      | T4                                                         | 2      |
| M12                            | `find(hash) ?? naming[0]`                                                              | T8, the shared seed                                        | 2      |
| M13                            | Seeds compared as strings                                                              | T8, twin                                                   | 2      |
| M14                            | Replay a registered record that is not completed                                       | T10 (the library's refusal instead of T10's)               | 2      |
| M15                            | The pre-ledger refusal by label only                                                   | T10, unlabelled                                            | 2      |
| M16                            | Registered seeds matched by string                                                     | T10, twin                                                  | 2      |
| M17                            | `registeredHashes` only for a record already classified as registered                  | T11, edited file                                           | 2      |
| M18                            | `registeredHashes` only when a registry exists                                         | T11, deleted registry                                      | 2      |
| M19                            | Drop the unknown-registered-file refusal                                               | T12                                                        | 2      |
| M20                            | Replay a labelled record whose label names no registered file                          | T13                                                        | 2      |
| M21                            | Ignore claims' seeds                                                                   | T14                                                        | 3      |
| **The library**                |                                                                                        |                                                            |        |
| M22                            | Remove `replay`'s guard                                                                | T15                                                        | 2      |
| M23                            | `replay`'s guard lets a ledgered result through                                        | T15, ledgered                                              | 2      |
| M24                            | `replay` accepts a label naming no registered file                                     | T16                                                        | 2      |
| M25                            | Remove `simulateRun`'s guard                                                           | T17 (a `ForbiddenSeedError`, not the refusal)              | 2      |
| M26                            | `simulateRun`'s guard compares strings                                                 | T17, twin                                                  | 2      |
| M27                            | `effectiveRegistrations` returns the injected list alone                               | T18                                                        | 2      |
| M28                            | `replay` bypasses `effectiveRegistrations`                                             | T18                                                        | 2      |
| M29                            | `simulateRun` bypasses it                                                              | T18                                                        | 2      |
| M30                            | The read model bypasses it                                                             | T18, the ledger-path case                                  | 4      |
| **`run-agent` and claims**     |                                                                                        |                                                            |        |
| M31                            | Drop the claimed check                                                                 | T22, committed then deleted (and T21, by its text)         | 3      |
| M32                            | Claims looked up on HEAD only (no `--all`)                                             | T22, another branch                                        | 3      |
| M33                            | No `--full-history`                                                                    | T22, merged away                                           | 3      |
| M34                            | No common-directory copy                                                               | T22, another worktree                                      | 3      |
| M35                            | A malformed claim read as absent                                                       | T22                                                        | 3      |
| M36                            | A failed history lookup read as "no claim"                                             | T22, the ref to a missing object                           | 3      |
| M37a                           | Create the claim after the final write                                                 | T28                                                        | 3      |
| M37b                           | Create the claim after the run's draws, before its final write                         | T29                                                        | 3      |
| M38                            | Create the claim before the refusal checks                                             | T23 (a claim left behind)                                  | 3      |
| M39                            | Create a claim copy non-exclusively                                                    | T31                                                        | 3      |
| M40                            | Key the claim on the specification's path                                              | T21, unregistered-specification route                      | 3      |
| M41                            | The claim lookup compares seed strings                                                 | T21, twin                                                  | 3      |
| M42                            | The completed check compares strings                                                   | T27, twin                                                  | 3      |
| M43                            | The registered-seed check compares strings                                             | T23, twin without a flag                                   | 3      |
| M44                            | `registeredHashes` only for pre-registered specifications (today's placement)          | T23, edited file                                           | 3      |
| M45                            | Skip the registration-repository requirement without a registry                        | T24, scratch directory                                     | 3      |
| M46                            | Allow a seed named by two agent registrations                                          | T25                                                        | 3      |
| M47                            | Claim registrations naming the seed only as a known-answer seed                        | T26                                                        | 3      |
| M48                            | Allow a registered output outside `research/r-a1/runs/`                                | T23                                                        | 3      |
| **`validate-a3`**              |                                                                                        |                                                            |        |
| M49                            | Drop the claimed check                                                                 | T32                                                        | 3      |
| M50                            | Create the claim after `checkGenerator`                                                | T33                                                        | 3      |
| M51                            | Drop the other-registration row-seed refusal                                           | T34                                                        | 3      |
| M52                            | The row-seed refusal compares strings                                                  | T34, twin                                                  | 3      |
| M53                            | `run-agent` authorises a validation's seed with its hash                               | T35                                                        | 3      |
| **The read model**             |                                                                                        |                                                            |        |
| M54                            | Replays a completed record                                                             | T38                                                        | 4      |
| M55                            | Skips a completed record's hash check                                                  | T39, the non-ledger-path case                              | 4      |
| M56                            | Drops the ledger-path check                                                            | T39, replaced, plain path                                  | 4      |
| M57                            | Does not normalise the path                                                            | T39, linked and `.`/`..`                                   | 4      |
| M58                            | Accepts a labelled record not completed                                                | T39                                                        | 4      |
| M59                            | Replays an unlabelled record on a registered seed not completed                        | T39, unlabelled seed                                       | 4      |
| M60                            | The registered check compares strings                                                  | T39, twin                                                  | 4      |
| M61                            | Detects a completed registration by label only                                         | T39, unlabelled completed                                  | 4      |
| M62                            | Uses the first naming registration                                                     | T38, shared seed                                           | 4      |
| M63                            | Drops the `r-a1/test/` rule                                                            | T39, non-test seed                                         | 4      |
| M64                            | Accepts a label naming no registered file                                              | T39                                                        | 4      |
| **The instrument**             |                                                                                        |                                                            |        |
| M65                            | `forbidSeed`'s check after `create(seed)`                                              | T41                                                        | 1      |
| M66                            | The cap or the forbidden set compares strings                                          | T41, twin                                                  | 1      |
| M67                            | The hook also clears the cap's set                                                     | T41, later test                                            | 1      |
| M68                            | `cappedSeedsFrom` reads the ledger only                                                | T41, the registration not yet completed                    | 1      |
| **Static guards**              |                                                                                        |                                                            |        |
| M69                            | `REGISTERED_REGISTRATIONS` drops a file, a hash or a seed                              | S6                                                         | 1      |
| M70                            | A registered seed begins `r-a1/test/`                                                  | S6                                                         | 1      |
| M71                            | An ordinary test names `REGISTERED_REGISTRATIONS`                                      | guard 2                                                    | 1      |
| M72                            | `main.ts` passes `{ registrations: [] }`                                               | S4                                                         | 6      |
| M73                            | `bin/research.ts` passes `registrationCommit` or `registrations`                       | S4                                                         | 6      |
| M74                            | `runs/answers.ts` imports `createRandom`                                               | S1                                                         | 6      |
| M75                            | The same, aliased                                                                      | S1                                                         | 6      |
| M76                            | `runs/answers.ts` imports `replay` by name                                             | S1                                                         | 6      |
| M77                            | `runs/answers.ts` imports `./record.js` as a namespace                                 | S1                                                         | 6      |
| M78                            | `runs/answers.ts` adds `await import("./record.js")`                                   | S1                                                         | 6      |
| M79                            | A module imports `simulateAgent` from `index.ts`, which re-exports it                  | S1                                                         | 6      |
| M80                            | `commands.ts` re-exports an engine value                                               | S1                                                         | 6      |
| M81                            | `index.ts` adds `export * from "./engine/run.js"`                                      | S1                                                         | 6      |
| M82                            | `runs/answers.ts` requires `engine/`                                                   | S1                                                         | 6      |
| M83                            | `registration-data.ts` imports anything                                                | S1                                                         | 6      |
| M84                            | `apps/api` imports `simulateRun`                                                       | S1                                                         | 6      |
| M85                            | Another module adds `export * from "@ecosystem/research"`                              | S1                                                         | 6      |
| M86                            | `research/README.md` runs crosscheck on RA1-0001 again                                 | S2                                                         | 6      |
| M87                            | crosscheck's docstring gives RA1-0001 again                                            | S2                                                         | 6      |
| M88                            | A README or check_vectors' docstring gives a `check_vectors_per_agent.py` command line | S2                                                         | 6      |
| M89                            | `research/README.md` drops the frozen scripts' statement                               | S2                                                         | 6      |
| M90                            | `research/README.md` drops the `rng_v1.py` statement                                   | S2                                                         | 6      |
| M91                            | `.env.example` loses its fixed phrase                                                  | S2                                                         | 6      |
| **The Python tools**           |                                                                                        |                                                            |        |
| M92                            | Remove crosscheck's completed-registration refusal                                     | T42 (the registered-record text instead)                   | 5      |
| M93                            | crosscheck refuses every record                                                        | T43                                                        | 5      |
| M94                            | crosscheck takes the completed set from the ledger, not the embedded block             | T42, the extra-entry ledger                                | 5      |
| M95                            | Remove the ledger refusal                                                              | T42                                                        | 5      |
| M96                            | Remove the registry refusal                                                            | T42                                                        | 5      |
| M97                            | Skip the registered files' hash check                                                  | T42, altered file                                          | 5      |
| M98                            | Remove the registered-record refusal                                                   | T42                                                        | 5      |
| M99                            | Accept a labelled record whose label names no registered file                          | T42, labelled                                              | 5      |
| M100                           | The completed check compares strings                                                   | T42, completed twin                                        | 5      |
| M101                           | The registered check compares strings                                                  | T42, registered twin                                       | 5      |
| M102                           | crosscheck's checks after `import numpy`                                               | S3                                                         | 5      |
| M103                           | A module-level `import numpy`                                                          | S3                                                         | 5      |
| M104                           | check_vectors' refusal removed                                                         | T44 (the copy fails at its missing imports instead)        | 5      |
| M105                           | check_vectors' refusal after `import numpy`                                            | S3                                                         | 5      |
| M106                           | crosscheck's embedded set loses the demo agent                                         | S5                                                         | 5      |
| M107                           | crosscheck's embedded registry hash changed                                            | S5                                                         | 5      |
| M108                           | The tools test runs the repository's tool                                              | S7; T45                                                    | 5      |
| **Added by the second review** |                                                                                        |                                                            |        |
| M109                           | Read claims from the two directories only, not history                                 | T14, history-only claim                                    | 3      |
| M110                           | A bad claim refuses only registered runs                                               | T14, the unregistered commands                             | 3      |
| M111                           | Drop the top-level check of the working directory                                      | T24, the subdirectory                                      | 3      |
| M112                           | Test the registration commit without `^{commit}`                                       | T1 (`registeredHashes` then fails in a scratch repository) | 2      |
| M113                           | Authorise a superseded registration                                                    | T23, superseded                                            | 3      |
| M114                           | Classify a known-answer-only seed as unregistered                                      | T26, the second case                                       | 3      |
| M115                           | Allow exact checks that name another registration's file                               | T34                                                        | 3      |
| M116                           | Count a registration once per source                                                   | T20                                                        | 3      |
| M117                           | `registeredSetProblems` reads only the registry at `REGISTRATION_COMMIT`               | T46, the superseded entry                                  | 1      |
| M118                           | `registeredSetProblems` merges the two seed kinds                                      | T46, a kind's seeds changed                                | 1      |

## 7. Implementation scope and gates, if authorised

| Commit | What                                                                                                                       | Files                                                                                                                                                                                                                                                                                                                                                        | Tests                                                    |
| ------ | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| 1      | The registered set and helpers; `CommandIo.registrations` (unused until commit 2); the instrument; S6; guard 2's extension | `modules/research/src/registration-data.ts` (new); `registrations.ts` (new); `commands.ts` (moved names re-exported, `seedsNamedBy` exported, `CommandIo`); `src/testing/commands.ts` (`io()` passes registrations); `src/testing/seed-cap.ts`; `src/testing/seed-cap-setup.ts`; `src/testing/seed-cap.test.ts`; `tests/architecture/research-tiers.test.ts` | T41; T46's S6 parts; guard 2                             |
| 2      | The library guard and the `replay` command, together                                                                       | `runs/record.ts`; `runs/record.test.ts`; `commands.ts`; `commands.test.ts`; `src/testing/commands.ts`; `commands.research.test.ts` (lines 34-84)                                                                                                                                                                                                             | T1 to T13, T15 to T19 (T18 without its read-model cases) |
| 3      | Claims; `run-agent` and `validate-a3`; Part E's seed checks by stream                                                      | `commands.ts`; `commands.test.ts`; `src/testing/commands.ts` (scratch claims, worktrees, branches and merges; shared-seed, superseded and known-answer registrations; an unwritable output; a wrong-known-answers configuration; a failing output stream); `commands.research.test.ts` (lines 131-219); `.prettierignore`                                    | T14, T20 to T36                                          |
| 4      | The read model and the API                                                                                                 | `runs/file-read-model.ts`; `runs/file-read-model.test.ts`; `commands.test.ts` (T18's read-model cases, T29's read-model assertion); `apps/api/src/research.integration.test.ts`                                                                                                                                                                              | T37 to T40                                               |
| 5      | The two Python tools; S3, S5, S7                                                                                           | `research/r-a1/tools/crosscheck_agent.py`; `research/r-a1/tools/check_vectors_per_agent.py`; `modules/research/src/tools.test.ts` (new); `modules/research/src/testing/tools.ts` (the helper, new); `tests/architecture/research-tiers.test.ts`                                                                                                              | T42 to T45                                               |
| 6      | S1, S2, S4; the documentation; the module's `research` script builds first                                                 | `tests/architecture/research-tiers.test.ts`; `research/README.md`; `modules/research/README.md`; `modules/research/package.json`; `apps/api/README.md`; `apps/command-centre/README.md`; `README.md`; `.env.example`; `packages/contracts/src/research.ts` (a comment); the comments of P11                                                                  | T46                                                      |
| 7      | STATUS: the commits, the gates, the mutation results, the collision pair's provenance, the tools' new hashes               | `docs/STATUS.md`                                                                                                                                                                                                                                                                                                                                             | none                                                     |

**The gate for each commit**, on its exact tree, in this order:

```sh
pnpm exec vitest run --project unit tests/architecture
pnpm exec vitest run --project unit <the commit's unit test files, below>
pnpm exec vitest run --project integration apps/api/src/research.integration.test.ts   # commit 4 only
pnpm check                                                                              # the ordinary tier only
# then §8's checks, and `git status --short`: only the commit's own files
```

**The commit's own test files:**

- **Commit 1:** `modules/research/src/testing/seed-cap.test.ts`.
- **Commit 2:** `modules/research/src/runs/record.test.ts`, `modules/research/src/commands.test.ts`.
- **Commit 3:** `modules/research/src/commands.test.ts`.
- **Commit 4:** `modules/research/src/runs/file-read-model.test.ts`, `modules/research/src/commands.test.ts`.
- **Commit 5:** `modules/research/src/tools.test.ts`.
- **Commit 6:** `tests/architecture` only.

**After each commit's gate,** that commit's mutation checks (§6) run, each with only its named test, in a scratch git worktree or clone with dependencies installed.

**After commit 7:**

- the push to `ccr-65bf8c16-hm49n3`;
- the fresh-clone gate: a GitHub clone, an empty pnpm store, `pnpm install --frozen-lockfile`, `pnpm check`, and §8's checks;
- an independent read-only review, whose fixes are further commits, each with this gate.

**Never run:**

- `pnpm test:research`;
- a replay, crosscheck or vector check of a registered record;
- the registered Python tools;
- frozen code;
- the validation harness.

## 8. Historical records and registered hashes: nothing needs to change

**Nothing below changes:**

- **The registered evidence:**
  - `research/r-a1/preregistration/` (4 files);
  - `reference/`;
  - `results/` (`validation-a3.json`, `validation-a3.md`);
  - `runs/RA1-0001.json`;
  - the ledger file, byte for byte. No registration is completed by this work.
- **The frozen bundle:** 80 files, `MANIFEST.sha256` (`4a61bb89…`) and the archive `recalibration-r1-r2.tar.gz` (`3cfcc857…`).
- **The registered tools** `export_reference_vectors.py` and `rng_v1.py`.
- **The historical records:**
  - `research/r-a1/NOTES.md`;
  - `research/r-a1/closeout/`, this proposal included, after `BASE`;
  - every line of `docs/STATUS.md` except its summary lines 3-5, which each session updates.
- **Also:**
  - `docs/decision-support/`;
  - the engine's non-test files;
  - CLAUDE.md;
  - the reference-model branch.

**Why no change is needed:**

- **RA1-0001 and the validation are completed.** They keep their files, hashes (`573372e6…`, `849ca979…`, `37130481…`) and provenance. The only change for RA1-0001 is that replay verifies it by its ledger hash instead of recomputing it.
- **No claim is needed for a completed registration.** The completed state is checked first.
- **No claim is created by the implementation.** The claims directory, and the common-directory copies, are created only by a future registered execution. The tests use scratch repositories with their own git directories.
- **What does change is not registered:**
  - `REGISTERED_REGISTRATIONS` is new code that mirrors the registry, which does not change;
  - the two unregistered tools change, and their hashes are recorded nowhere;
  - the research-tier tests are test code.

**`BASE`** is the commit that adds this revision and session 16's entry, the parent of implementation commit 1, recorded in STATUS. These checks run after every gate run and in the fresh clone:

```sh
(cd research/r-a1 && sha256sum -c preregistration/PREREGISTRATION.sha256)          # 4 lines, each "OK"
(cd research/r-a1 && grep -E '^(registration|result) ' ledger/completed-runs.sha256 \
  | awk '{print $2"  "$3}' | sha256sum -c)                                          # 5 lines, each "OK"
(cd research/frozen/recalibration-r1-r2 && sha256sum -c MANIFEST.sha256)            # 80 lines, each "OK"
sha256sum research/frozen/recalibration-r1-r2/MANIFEST.sha256 research/frozen/recalibration-r1-r2.tar.gz
  # 4a61bb89f688… and 3cfcc85712fe…, as research/README.md records them
sha256sum research/r-a1/tools/export_reference_vectors.py research/r-a1/tools/rng_v1.py
  # b379dee57b88… and d0c4714fd47c…, as the registered files record them
git diff --stat "$BASE" -- research/r-a1/preregistration research/r-a1/reference \
  research/r-a1/results research/r-a1/runs research/r-a1/ledger research/frozen research/r-a1/NOTES.md \
  research/r-a1/closeout docs/decision-support CLAUDE.md \
  'modules/research/src/engine/*.ts' ':!*.test.ts'                                  # empty
git status --porcelain --untracked-files=all -- research/r-a1/preregistration research/r-a1/reference \
  research/r-a1/results research/r-a1/runs research/r-a1/ledger research/r-a1/claims research/frozen   # empty
git diff -U0 "$BASE" -- docs/STATUS.md | awk '/^@@/ { split(substr($2, 2), a, ","); \
  n = (a[2] == "" ? 1 : a[2]); if (n > 0 && (a[1] < 3 || a[1] + n - 1 > 5)) bad = 1 } \
  END { print bad ? "REMOVED" : "ok" }'                                             # ok: only lines 3-5 replaced
git ls-remote origin refs/heads/ccr-65bf8c16-hm49n3-reference-model                  # ea890c6…
```

## 9. Scope boundaries and known limitations

**Policy only, or the supervisor's to decide:**

- **The registered tools** (P8) and **the HSD-4 research-tier test** (P10) are §10, O7.
- **The frozen bundle's scripts** (P9) are frozen.

`research/README.md` carries a fixed authorization statement for each, and S2 keeps those statements.

**Known limitations:**

- **Separate clones.**
  - **The gap.** Claims are anchored in one repository's git directory and history. A separate clone that has not fetched a claim can start the same registered workload again, which ruling 2 says must not be possible.
  - **What narrows it.** The operating rule: the claim is committed and pushed as soon as it exists, and registered executions run only from the main clone.
  - **What closes it.** Only a lock outside the repository, which is outside this proposal (§10, O8).
- **Deliberate deletion.** Inside one repository, a second execution needs someone to delete by hand both the common-directory copy and the working-tree copy, before the claim is committed and pushed. No checkout, stash, clean, reset or worktree operation touches the common-directory copy. The operating rule: never delete or prune `<common git directory>/ecosystem/research-claims/`.
- **Old code.** Code built or checked out before the implementation enforces nothing of this:
  - an old `dist/`, run by `node …/dist/bin/research.js` or by the API's production start;
  - an older worktree or checkout.

  Claims stop current code only. The root `pnpm research:*` scripts build first, and so will the module's `research` script (commit 6).

- **A new registration changes the code,** in two commits, because a commit cannot name its own hash:
  - **Commit R** adds the registered file, its registry line, its `REGISTERED_REGISTRATIONS` entry and crosscheck's embedded copy.
  - **Commit R+1** sets `REGISTRATION_COMMIT` to R.
  - **In between,** the commands refuse every registered workload (the registration has changed since `REGISTRATION_COMMIT`), and S6 and S5 hold the lists.
- **A new validation** also needs `validate-a3` to read its configuration path from the registration (§2.3).
- **Git is required** for every registered workload, which fails closed without it.
- **Bypasses at run time.** A test or tool that builds a path or seed at run time can evade the static guards. The backstops:
  - the library guard, which in a child process covers `replay` only, while `run-agent` and `validate-a3` rely on their own checks;
  - the instrument, which works in process only.
- **The engine's primitives** are not guarded in the library. S1 confines where they can be imported.
- **The Python tools** cannot verify a registration against its commit. They anchor on embedded values, held equal by S5, and do not verify the hashes of the code they run.
- **What the tools still run, and what they lose.** `crosscheck_agent.py` still runs frozen code for unlabelled test-seed records (O5). `check_vectors_per_agent.py` loses its diagnostic use until separately authorised.
- **The dashboard** shows a registered run only once its result is ledgered, and replays only `r-a1/test/` seeds.
- **The double read.** The read model's single read is checked by review, not by a mutation (§4.8).
- **A new prerequisite.** The ordinary tier gains python3; numpy is not needed.

**Unchanged:**

- the command centre's code;
- `apps/api`'s production code;
- the engine;
- the ledger file;
- CLAUDE.md.

**Not authorised by this proposal, and not executed under it:**

- implementation;
- any replay or recomputation of a registered record, RA1-0001 included;
- `pnpm test:research`;
- frozen code;
- HSD-4;
- cohort procedures;
- decision registration;
- Level 2 and the 400-run experiment;
- the reference-model branch.

## 10. Outstanding decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Proposed                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | **Authorization to implement** §7, or a change of scope                                                                                                                                                                                                                                                                                                                                                                                                                                                | none: the supervisor's to give                                                                                                                                    |
| O2  | **Completing a registration.** The owner completes a run with one commit. It adds the run to the ledger file, to `COMPLETED_REGISTRATIONS` and to crosscheck's embedded copy, listing every file the run made under `research/r-a1` (records, temporaries, the claim), whatever its outcome. That outcome is final, and a new attempt is a new registration with new seeds. The claim is committed and pushed as soon as it exists, and the common-directory claims are never deleted                  | as stated                                                                                                                                                         |
| O3  | **Known-answer seeds of a future validation.** Either keep the bounded known-answer draws (at most 5 per stream) when a known-answer seed is another registration's seed, as `r-a1/agent/1` is in today's configuration; or refuse a validation whose known-answer seeds name another registration, by stream, before any draw                                                                                                                                                                         | refuse, for a future validation. Today's completed validation never runs again either way, and the research-tier harness moves to test-seed known answers (§4.10) |
| O4  | **python3** in CLAUDE.md's Commands (the supervisor's to approve), or the README only                                                                                                                                                                                                                                                                                                                                                                                                                  | the README only                                                                                                                                                   |
| O5  | **`crosscheck_agent.py` on unlabelled test-seed records.** Keep running frozen code there, as in session 9, under the owner's frozen-code policy; or refuse every record                                                                                                                                                                                                                                                                                                                               | keep, under that policy                                                                                                                                           |
| O6  | **The API's `r-a1/test/` rule,** a fail-closed addition beyond ruling 3: confirm it, or let the API replay any unregistered unlabelled seed                                                                                                                                                                                                                                                                                                                                                            | confirm                                                                                                                                                           |
| O7  | **Recomputation this proposal does not remove,** in conflict with ruling 1's "no exception":                                                                                                                                                                                                                                                                                                                                                                                                           | (a) for the two registered tools, the only option; (b) for the HSD-4 research-tier test                                                                           |
|     | - `rng_v1.py`'s command line, which can draw `r-a1/agent/1`;                                                                                                                                                                                                                                                                                                                                                                                                                                           |                                                                                                                                                                   |
|     | - `export_reference_vectors.py`, which regenerates the HSD-4 vectors;                                                                                                                                                                                                                                                                                                                                                                                                                                  |                                                                                                                                                                   |
|     | - `engine/reference.research.test.ts:141-143` and the tests after it, which run the engine over the HSD-4 vectors.                                                                                                                                                                                                                                                                                                                                                                                     |                                                                                                                                                                   |
|     | The two tools are registered, so they cannot change without changing registered hashes. The test is unregistered test code that an earlier owner decision kept in the research tier for diagnostics. **The options:** (a) a recorded supervisor exception: they run only under the owner's explicit authorization (policy); (b) for the test, removal, or a rewrite onto dummy vectors, so that the research tier no longer recomputes completed material. The vectors stay as files, verified by hash |                                                                                                                                                                   |
| O8  | **Separate clones** (§9). Either accept the residual with the operating rule (claims committed and pushed at once; registered executions only from the main clone); or require a lock outside the repository, which needs its own design and authorization                                                                                                                                                                                                                                             | accept, with the operating rule                                                                                                                                   |

## 11. Independent adversarial reviews

### 11.1 The review of the draft of this revision

**The review.** Three independent agents read the draft and the code at `ba2a33c`, read-only, each with its own lens. None ran a test, a research command, Python or frozen code.

| Reviewer's lens                                           | Findings | Major |
| --------------------------------------------------------- | -------- | ----- |
| A, compliance with the rulings and the design's soundness | 17       | 6     |
| B, the tests, the mutations and the no-draw proof         | 22       | 12    |
| C, facts, inventory, scope and the history checks         | 22       | 3     |

**The verification.** Three further agents, one per set, tried to refute each finding against the files.

| Set | Confirmed | Partly confirmed           | Refuted  |
| --- | --------- | -------------------------- | -------- |
| A   | 15        | 2 (A-5, A-7)               | 0        |
| B   | 20        | 1 (B-20)                   | 1 (B-11) |
| C   | 18        | 4 (C-11, C-13, C-16, C-17) | 0        |

In all, 60 of the 61 findings were upheld, 7 of them only in part. B-11 was refuted: a claim created before `validate-a3`'s clean-tree check would itself make the tree unclean, so T33 already catches that mutation.

**The largest upheld findings, and what this text does:**

| Finding                     | What it found                                                                                              | Now                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| A-1                         | Claims were visible to one checkout only: another worktree, a branch, a merge or a checkout could hide one | two copies, one in the shared git directory; history searched with `--all --full-history`; the separate-clone residual is O8 (§4.1, T22) |
| A-2                         | A scratch directory with a copied ledger skipped the registration check                                    | every registered workload needs its registration's repository (§4.1, T24)                                                                |
| A-3                         | The registered set was not append-only, so a superseded registration's seeds could become unregistered     | an append-only list, checked against the registry's whole history; claims record seeds (§4.0, §4.7, T14)                                 |
| A-4                         | Some paths that recompute completed material were left as "policy only"                                    | listed for the supervisor (O7); the harness is rewritten (§4.10)                                                                         |
| A-5, B-06, B-12             | Nothing guaranteed that the Python tests ran an isolated, substituted copy                                 | a helper, guard S7 and T45                                                                                                               |
| A-6                         | One hash could authorize several registrations' workloads                                                  | `run-agent` runs only one agent registration; two naming a seed are refused (T25)                                                        |
| A-7                         | Known-answer draws contradicted the workload definition                                                    | two seed kinds, defined in §2.1 (T26)                                                                                                    |
| B-01, C-07                  | The commands had no way to receive scratch registrations                                                   | `CommandIo.registrations`, guarded in the binary                                                                                         |
| B-02, B-03, C-02            | The interrupted-run test could not run                                                                     | in process, split across commits (T29)                                                                                                   |
| B-04, C-01                  | Commit 1 would have broken existing tests                                                                  | the library guard and `replay` land together (commit 2)                                                                                  |
| A-16, C-03                  | A committed claim would be rewritten by Prettier                                                           | `.prettierignore`                                                                                                                        |
| B-07, B-08, B-09, B-10, A-8 | Several mutations would have survived, and several bypasses were untested                                  | new tests and mutations                                                                                                                  |
| C-04                        | The STATUS check could not pass, since each session replaces summary lines                                 | it allows only lines 3-5 to change                                                                                                       |
| C-08                        | "The vectors name no seed" was false                                                                       | the vectors are material, with no rng-v1 seed string (§2.1)                                                                              |

**Corrections to the reviewers' own fixes,** made by the verifiers:

- **A-2:** `git cat-file -e <commit>^{commit}`, revision 1's form, exits 128 for a missing commit, like any other git failure. The check therefore uses `git rev-parse --verify --quiet <commit>^{commit}`, which exits 1 when the commit is absent and 128 on other failures.
- **A-11:** a commit cannot name its own hash, so a new registration takes two commits.
- **A-12:** the registration data goes into a module that imports nothing.
- **B-02:** T29 runs in process, so no child process or package change is needed.
- **C-04:** the summary lines, not the session log, are what change.
- **C-13:** the manifest and the archive were already covered by the `git diff` check, and their hash line is added.

### 11.2 The review of the corrected mechanisms

**What it read.** After those corrections, one further independent agent reviewed only the mechanisms they introduced: the claims, the registration's repository, the append-only set and S6, one registration per execution, the known-answer exclusion, the commit plan, and §8 and §11. It found 21 problems, 2 of them major. A separate agent then verified them:

- **15 confirmed:** N-1, N-2, N-4, N-5, N-7 to N-12, N-15 to N-19;
- **5 partly confirmed:** N-3, N-6, N-14, N-20, N-21;
- **1 refuted:** N-13. The claim precedes `validate-a3`'s generator check on purpose, because that check draws and refusals must come before any draw.

**Applied in this text:**

- **Two kinds of seed.** Workload seeds and known-answer seeds are kept apart, and `run-agent` runs only agent registrations (N-10, the main finding; N-11).
- **Claims read from history too,** and a bad or unknown claim refuses every command (N-2).
- **A superseded registration** is never executed (N-9).
- **Material of a completed registration** counts as completed (N-12).
- **The working directory must be the repository's top level** (N-5).
- **`^{commit}`** is used in every presence test (N-6).
- **S6** compares seeds as sets, per kind, against every registry version in history (N-7, N-8).
- **The cap** reads `REGISTERED_REGISTRATIONS` through a pure, tested function, which lets commit 1 pass guard 2 (N-16, N-17).
- **The tests and commits:**
  - T23's claim-location case is corrected (N-1);
  - T22's anchors are isolated (N-4);
  - commit assignments and the existing tests that change are fixed (N-18, N-19);
  - the residual of deliberate deletion is listed (N-3);
  - registrations are identified by file and hash (N-14);
  - the harness is rewritten (N-15);
  - this section's wording is corrected (N-20, N-21).

**How far this text is checked.** Every upheld finding of both reviews is applied. The text as it now stands was checked for internal consistency (the test and mutation numbers, the commit assignments, the cross-references), but it has not been reviewed again by independent agents.
