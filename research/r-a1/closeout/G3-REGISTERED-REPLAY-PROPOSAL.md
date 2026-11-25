# G3: authorizing the replay of registered records (proposal)

Prepared on 2026-11-25, after the supervisor accepted Part E (`9a7bb71`) and decided the governance issue it left open. **It is a proposal only, for separate authorization.** Writing something down here authorises nothing.

- **Nothing executed.** No replay of a registered record, no research-tier test, no Python tool, no frozen code, no HSD-4 content, no cohort procedure, no decision registration, no Level 2 work. The findings come from reading the code, with `grep`, `sed`, `git` and `sha256sum`.
- **Nothing else changed.** This file is new, and `docs/STATUS.md` gains session 15's entry and one updated sentence in its summary. The reference-model branch is untouched (`ea890c6`).
- **Reviewed four times, read-only.** Each review's findings were verified by a separate adversarial agent before they were accepted.
  - **The first review,** with two lenses (the inventory; the design, tests and mutations), found 29 problems in the first draft. The largest: the draft let a flagged replay recompute a completed registration, against "a completed registration never runs again".
  - **The confirmation review,** with four lenses (facts; policy; tests and mutations; scope), confirmed 35 of 45 reported problems. Among them:
    - guard S1 was a rule on names that the current tree already breaks;
    - the Python tools trusted working-tree files, so an emptied ledger could unlock a completed registration;
    - a draw could hide behind a refusal.
  - **A final check,** with two lenses (were the findings resolved; were new errors introduced), confirmed 20 of 21. The largest: the engine draws a seed's stream from the 64-bit FNV-1a hash of its string, so another string with the same hash recomputes the same research path. Every check here now compares that hash (§1).
  - **A narrow check of the last changes** confirmed 13 of 14. Among them:
    - S1 would have failed on the engine's own re-export;
    - deleting the registry could skip the CLI's verification of a registration;
    - two seed checks had no colliding-seed test;
    - the read model's path check did not normalise the path.
  - **All are corrected here,** with one exception. The finding that an authorized replay of a registration that has run, but is not yet in the ledger, is a second execution is answered differently: the window is stated precisely, and the stricter rule is offered as decision 3 (§10).

## 1. The decision, and how it is applied

**The supervisor's decision** of 2026-11-25:

> A replay of a registered record is a registered workload if it recomputes the registered seed's research path. The CLI replay command and any API operation that triggers equivalent execution must respect the registered-workload authorization policy. Do not classify registered replay as exempt merely because it is called replay.

**The policy** (CLAUDE.md, Safety constraints): "A registered research workload runs only when explicitly requested with its registration hash. A completed registration never runs again, and a missing or altered registered result fails explicitly, never by running the workload."

**Completion** is what Part E defines and accepted: a registration is completed when the ledger (`research/r-a1/ledger/completed-runs.sha256`, held equal to the constant `COMPLETED_REGISTRATIONS`) lists it with its results.

**A seed is matched by its stream, not its spelling.**

- **How the engine draws a stream.** It draws a seed's stream from the 64-bit FNV-1a hash of the seed string, and from nothing else (`engine/random.ts:1-5, 35-42, 68-81`; the Python `rng_v1` alike). FNV-1a is not collision resistant.
- **How seeds are compared here.** Every check in this proposal compares seeds by `fnv1a64`. A different string with the same hash would recompute the same research path, so it is treated as the registered seed.
- **Part E's checks are brought into line.** `run-agent` and `validate-a3` compare strings today (`commands.ts:545, 556, 782`); they change to `fnv1a64` too (§3.3).

**Applied, by kind of record:**

- **A completed registration's record** (today: RA1-0001) is never recomputed, by any surface, with or without a flag.
  - Its integrity is established by its ledger hash alone.
  - A missing or altered registered result fails explicitly, naming the file.
  - This is the rule Part E already applies in `run-agent` and `validate-a3`, which refuse a completed registration whatever their arguments say.
- **A registered record whose registration is not completed:**
  - **Who may recompute it.** The CLI, only on a request carrying the registration's hash, and only after the registration itself is verified. The library does not recognise such a record, and the API refuses only a labelled one (§3.2, §3.4, §8).
  - **When it exists.** Only once its registration has run, or while it runs. Nothing writes the ledger, so the owner enters a run there afterwards. An authorized replay in that window is therefore a second execution of the registration's research path, authorized by its hash, as a second flagged `run-agent` is today. Decision 3 offers the stricter rule.
  - **Today there is none.** Both registered specifications, `validation-config.json` and `demo-agent.json`, are ledgered. The third registered JSON file, `reference/reference-vectors.json`, is a registered input that names no seed.
- **An unregistered record,** such as one on `r-a1/test/` seeds, replays as today.

**Not proposed: a flagged recomputation of a completed record**, for example to re-verify RA1-0001 against the engine. That would be an exception to "never runs again", and is left to the owner and the supervisor (§10, decision 2).

## 2. Every path that can recompute a registered record or registered material

| #   | Entry point                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Where (at `9a7bb71`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | What it executes                                                                                                                                                                              | Authorization today                                                                                                                                                                                                                                                                                          | The gap                                                                                                                                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | The CLI `replay` command, by every route: `pnpm research:replay <record>` (`package.json:28`); `pnpm --filter @ecosystem/research run research replay <record>` (`modules/research/package.json:21`, which runs with the working directory `modules/research`, where the ledger is not found); `node modules/research/dist/bin/research.js replay <record>`; and the source entry `modules/research/src/bin/research.ts:5-9`, run through tsx (as the end-to-end tests do with `runSourceProcess`) | `modules/research/src/commands.ts:625-677` (`replayCommand`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `replay(record)` at line 638: the whole run, recomputed from `record.spec` by the engine                                                                                                      | None: no ledger read and no flag. The pre-registration check (`registeredHashes`, lines 647-672) runs only after the recomputation, and only for a labelled record                                                                                                                                           | `pnpm research:replay research/r-a1/runs/RA1-0001.json` recomputes the 756 days of the registered seed `r-a1/agent/1`. An altered registered record is found only by recomputing it: the "by running the workload" that the policy forbids |
| P2  | The API's research dashboard, when `RESEARCH_RUN_FILE` is set                                                                                                                                                                                                                                                                                                                                                                                                                                      | `apps/api/src/main.ts:36-39` → `createRunFileReadModel` → `modules/research/src/runs/file-read-model.ts:32-50` (`load`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `replay(parsed.data)` at line 46, **on every call**: each `GET` of the five research routes (`apps/api/src/routes/research.ts:44-96`: summary, agents, agent, experiments, events)            | None. The documented example is the registered record (`.env.example:47`; `apps/api/src/env.ts:95`)                                                                                                                                                                                                          | With the documented example, every dashboard request recomputes RA1-0001                                                                                                                                                                   |
| P3  | The research library, in process                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `modules/research/src/index.ts:5-12` exports `replay` and `simulateRun` publicly (`runs/record.ts:239` and `:184`). The engine's own primitives: `simulateAgent` and `runAgent` (`engine/run.ts:78, 108`), `runValidationRow` (`engine/validation.ts:31`), `createRandom` (`engine/random.ts:80`) with `step` (`engine/agent.ts:170`), and over HSD-4 `seededInputs`, `a3PathObservations`, `r1AgentDraws`, `runReferenceAgent` and `checkReferenceVectors` (`engine/reference.ts:25, 116, 125, 139, 162`) with `firstPassageRunning` (`engine/eprocess.ts:34`)                                                                                                                                                      | Any caller's recomputation                                                                                                                                                                    | None in the library. Production imports of these today: `commands.ts` and `runs/record.ts`, and `replay` alone in `runs/file-read-model.ts`. `simulateRun` has no production caller besides its re-export. `apps/api`'s production code imports only `createRunFileReadModel`, the mock read model and types | Any present or future workspace consumer could recompute a registered record. The cap on registered seeds stops this only in the ordinary tier, in process, per stream, and by seed string                                                 |
| P4  | `research/r-a1/tools/crosscheck_agent.py <record>`                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `__main__` at lines 198-201 accepts exactly one argument. `main()` at line 89 imports numpy (line 90), loads the exporter module (line 91) and `rng_v1` (line 92), draws the record's seed's stream with `rng_v1` (lines 97-101), and loads the frozen `code/r1_run.py` at line 103 (`exporter.load("r1_run")`)                                                                                                                                                                                                                                                                                                                                                                                                      | The record's seed, drawn with the Python rng-v1 and run through the frozen `run_batch`: the registered seed's research path, recomputed by frozen code                                        | None. Its docstring (lines 21-22) and `research/README.md:55` give it as a routine check of RA1-0001                                                                                                                                                                                                         | It recomputes RA1-0001's registered path, with frozen code, unrequested                                                                                                                                                                    |
| P5  | `research/r-a1/tools/check_vectors_per_agent.py`                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `main()` at line 26 imports numpy (line 27) and loads the exporter (lines 28-30), then reads the vectors (line 31) and loads the frozen `r1_run.py` (line 34)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | The frozen `run_batch`, once per agent, over the registered HSD-4 vectors                                                                                                                     | None. Its docstring (lines 13-14) and `research/README.md:56` give it as routine                                                                                                                                                                                                                             | It consumes registered validation material and runs frozen code, unrequested. An altered vectors file would be found only by running it                                                                                                    |
| P6  | The two registered Python tools                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `export_reference_vectors.py`: sha256 `b379dee5…`, recorded as `harnessSha256` in **both** `reference/reference-vectors.json` and `preregistration/validation-config.json:778`. `rng_v1.py`: sha256 `d0c4714f…`, recorded in `validation-config.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                | The exporter regenerates the HSD-4 vectors with frozen code. `rng_v1.py` has its own command line (lines 4, 105-107), which draws any number of values from any seed, `r-a1/agent/1` included | None                                                                                                                                                                                                                                                                                                         | Neither can be guarded in its own text without changing registered hashes. Policy only (§8)                                                                                                                                                |
| P7  | The frozen bundle's own scripts (`research/frozen/recalibration-r1-r2/`)                                                                                                                                                                                                                                                                                                                                                                                                                           | the frozen code and the R1/R2 reproduction. Its own README lists them as steps to run (lines 45-51 and 67-72)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | R1/R2 itself, not one of R-A1's ledgered registrations                                                                                                                                        | None                                                                                                                                                                                                                                                                                                         | Frozen byte for byte, so neither the scripts nor their README can change. Policy only (§8)                                                                                                                                                 |
| P8  | Documentation that tells an operator to run P1, P4 or P5 on registered material, or that describes the current behaviour                                                                                                                                                                                                                                                                                                                                                                           | `research/README.md:43` (the tools), `:44` (the constant "of `commands.ts`"), `:46` (replay of RA1-0001), `:48` ("`replay` does not read the ledger or take the flag") and `:54-56` (the verification block). `modules/research/README.md:30` (replay "recomputes a run from its specification alone"), `:31` and `:33`. `apps/api/README.md:52` ("A record is shown only if it replays identically"). `packages/contracts/src/research.ts:32` ("which replay recomputes"). The comments at `commands.ts:44-56`, `runs/record.ts:22-25` and `:231-238`, `runs/file-read-model.ts:10-17`, `testing/seed-cap.ts:16-17` and `tests/architecture/research-tiers.test.ts:17`. The two tools' docstrings and usage strings | none                                                                                                                                                                                          | none                                                                                                                                                                                                                                                                                                         | The routine instructions are unrequested registered workloads, and the descriptions will become false                                                                                                                                      |
| P9  | The research-tier tests of the commands (never run)                                                                                                                                                                                                                                                                                                                                                                                                                                                | `modules/research/src/commands.research.test.ts`: lines 33-41 replay RA1-0001 at the root. Lines 44-84 replay, at the root, a copy of RA1-0001 with a forged hash (which recomputes 756 days of `r-a1/agent/1` before its label check fails) and a test record that borrows demo-agent's label                                                                                                                                                                                                                                                                                                                                                                                                                       | P1, in process                                                                                                                                                                                | None in the tests                                                                                                                                                                                                                                                                                            | Once replay is enforced, both tests' expectations change (§3.9)                                                                                                                                                                            |
| P10 | `pnpm test:research` (`package.json:32`; `vitest.research.config.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                              | among others, `engine/reference.research.test.ts:31, 141-143`: `checkReferenceVectors` over the HSD-4 vectors, the completed validation's `frozen-vectors` exact check                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The research tier's registered workloads                                                                                                                                                      | The research tier's own policy (CLAUDE.md, Test tiers): never part of a gate, and run only under the owner's explicit authorization                                                                                                                                                                          | Guarded by policy, not by code (§8)                                                                                                                                                                                                        |

**Already covered by Part E, except for one gap:**

- **`run-agent`** refuses a completed registration's agent wherever its specification is.
- **`validate-a3`** refuses a completed registration and requires the flag.
- **The ordinary tier.** Its guards forbid registered records and seeds. The cap allows a stream of a registered seed at most 16 calls, per stream: each `createRandom` of a registered seed.
- **The gap.** All of these compare seed strings (`commands.ts:545, 556, 782`; `testing/seed-cap.ts:40-42`), so a colliding seed escapes them. §3.3 and §3.7 close it.

The command centre executes nothing; it reads the API. `runs/answers.ts` builds the dashboard's answers from a record's stored days, without the engine.

## 3. Proposed enforcement

### 3.1 One shared definition: `modules/research/src/registrations.ts`

**What moves into it.** `COMPLETED_REGISTRATIONS`, `LEDGER`, `formatLedger`, `parseLedger` and the `CompletedRegistration` type move to this new module.

- **One import.** The module imports only `fnv1a64` from `engine/random.js`, which itself imports nothing, so `runs/record.ts` can use the module without a cycle (dependency-cruiser counts type imports too: `tsPreCompilationDeps: true`). S1 allows that one binding.
- **Existing imports keep working.** `commands.ts` re-exports all five names. `readLedger` and its exact-equality check stay in `commands.ts`.
- **Unchanged.** The ledger file, its content and its hash do not change.

**Four helpers, on structural types:**

- **`sameSeed(a, b)`** is `fnv1a64(a) === fnv1a64(b)`, the only way any check here compares seeds.
- **`effectiveRegistrations(injected)`** returns the constant's registrations followed by `injected`. It is how the library and the read model build their set. The CLI uses `readLedger(io)`, which refuses a ledger lacking any entry of the constant, so no site can drop the real registrations.
- **`namingRegistrations({ seed, label }, registrations)`** returns every registration that names the record. A registration names it if one of its seeds is `sameSeed` as the record's, or if its file is the record's pre-registration label. It returns all of them. `r-a1/agent/1` is named by two registrations: the validation configuration (as a known-answer seed) and the demo agent.
- **`ledgeredResultOf(fileSha256, naming)`** returns the one registration among them whose results include the sha256 of the record's file, or nothing. For RA1-0001, that is the demo agent, never the validation configuration, which the ledger lists first.

### 3.2 The library refuses, before any draw (`runs/record.ts`)

- **`replay(record, options?)`** refuses any record that names a completed registration (by seed or by label), unconditionally. There is no authorization parameter.
- **`simulateRun(spec, onProgress?, every?, options?)`** refuses a completed registration's seed (by `sameSeed`), unconditionally.
- **Additive injection.** `options.registrations` adds scratch registrations, with test seeds, for tests, through `effectiveRegistrations`.
- **The error.** A new class, `RegisteredWorkloadRefusedError`, with fixed text. It is declared safe with `setLogPolicy`, carries no values, and lives in `runs/record.ts`, not in `registrations.ts`. Callers do not catch it.
- **The comments** at lines 22-25 and 231-238 say so.
- **Unchanged.** The engine does not change. Its primitives are confined by guard S1 (§3.6).

**The guard's reach:**

- **What it covers.** Every in-process caller of `replay` and `simulateRun`: the CLI's `replay`, the read model, and any future consumer of the package.
- **What it does not cover:**
  - a caller of the engine's primitives, which S1 confines;
  - the Python tools (§3.5);
  - a registered record or seed whose registration is not completed. The library knows only the ledger's registrations, so it does not refuse these. Every in-process consumer other than the CLI shares this limitation, which the API's own check (§3.4) narrows and §8 records.

### 3.3 The CLI (`commands.ts`)

**The `replay` command (`replayCommand`).** The order below holds before any recomputation:

1. **Usage.** `replay <record> [--authorised-registration <sha256>]`.
2. **The ledger.** `readLedger(io)`: a missing, malformed, altered or incomplete ledger fails explicitly.
3. **A ledgered result's own path.**
   - **How paths are compared.** The record's path and each ledger result's path (`research/r-a1/<file>` under the working directory) are compared in one form:
     - the file's real path (`realpath`), if the file exists;
     - otherwise, the real path of its directory joined with its name;
     - otherwise, the path as `resolve` gives it.

     A missing file is therefore still matched. These are matched alike: a relative, `./` or absolute form of the same path; a symbolic link to the file; a working directory or a record path reached through a symbolic link.

   - **What happens on a match.** `requireRegisteredFile` checks the file under its ledger form `research/r-a1/<file>`. A missing or altered result fails explicitly, naming the file and its expected hash on standard error.
4. **The record.** It is read and parsed, as today. An invalid record is refused, as today.
5. **A record that names a completed registration**, by seed or by label:
   - **First, every result** of every registration naming the record is checked with `requireRegisteredFile`, as Part E's `refuseCompleted` does. A missing or altered registered result fails explicitly, naming the file, whatever the record is.
   - **If it is a ledgered result** (`ledgeredResultOf` the sha256 of its file text finds a registration R), it is verified, not recomputed. Standard output reads: "Verified by its ledger hash: the ledgered result of <R's file> (sha256 <R's hash>). A completed registration is never recomputed." The command exits 0, with or without a flag.
   - **Otherwise** it is refused, with no recomputation: "This record names a completed registration but is not its ledgered result: it is never recomputed." The record's hash goes to standard error, and the command exits 1. These all fall here: partial copies, forged or borrowed labels, changed days, and unlabelled records carrying the completed seed or a seed that collides with it.
6. **A registered record that is not completed.**
   - **The registration is verified first.**
     - **When.** `registeredHashes(io)` runs if the working directory has a registry (`PREREGISTRATION.sha256`), or if the registration commit (`io.registrationCommit ?? REGISTRATION_COMMIT`) exists in its repository (`git cat-file -e <commit>^{commit}`).
     - **What it checks.** It verifies `research/r-a1/preregistration/` against that commit, committed or not, so a registry deleted from the working tree gets the registration-changed refusal. It covers the registry's directory only; `reference/reference-vectors.json`, outside it, names no seed.
     - **Why first.** It runs before any record is classified, so neither a registered file edited to drop its seed nor a deleted registry can turn a registered record into an unregistered one.
   - **What counts as registered.** A record whose pre-registration label names a registered file, or whose seed is `sameSeed` as one a registered file names. The seeds of `registeredSeeds` are compared by `fnv1a64`, never looked up by string.
   - **A labelled record** that step 5 does not settle is never replayed by step 7. It goes through check 1 below before any recomputation, and a label that names no registered file is refused there, as today.
   - **Then, in this order, with nothing run before them:**
     1. A label's hash must equal the hash recorded at that commit, and its file's agent must be the record's: today's check, moved before the replay.
     2. `--authorised-registration` must equal that recorded hash (for an unlabelled record: the hash of the registered file naming its seed). Otherwise the command refuses with the existing request refusal.
     3. Only then does `replay` run.
7. **Anything else** (an unlabelled, unregistered record, on test seeds) replays as today, with no flag.

**Part E's own seed checks** compare by `sameSeed` instead of by string:

- `run-agent`'s completed-agent refusal (line 545) and its registered-seed check (line 556);
- `validate-a3`'s refusal of rows that use a completed registration's seed (line 782).

Nothing else in them changes.

### 3.4 The API never recomputes a completed registration's record, nor a labelled registered record (`runs/file-read-model.ts`)

The API is not an operator request, so it never runs a registered workload that it can recognise.

- **`createRunFileReadModel(path, options?)`.** `options.registrations` is additive, through `effectiveRegistrations`, for tests. The production call in `apps/api/src/main.ts` passes the path alone, and guard S4 holds it there.
- **What `load()` does:**
  1. **The file itself.**
     - **The path is normalised** as in the CLI's step 3: the file's real path, or, if the file is missing, its directory's real path joined with its name.
     - **A ledger path must hold its result.** If the normalised path ends with `/research/r-a1/<file>` for a result of the effective registrations, the sha256 of the file's text must equal that result's hash. Otherwise `RunRecordUnavailableError` is raised, before the file is parsed. So a ledger-path file replaced by any other record, registered or not, is refused, however its path is spelled or linked.
     - **Other paths.** A copy at a path that does not end so (a bind mount, for example) is outside this check and is judged by its content alone (§8).
  2. **The record.** It is read and parsed, as today.
  3. **A completed registration's record.** If the record names a completed registration (by seed, compared by `sameSeed`, or by label), the sha256 of its file text must be a ledgered result of one of the registrations naming it. If it is, the record is served from its stored days (`answersFor`), with no replay. If not, `RunRecordUnavailableError` is raised by this check, before any call of `replay`.
  4. **A labelled registered record.** A record labelled as pre-registered that is not a completed registration's ledgered result gets `RunRecordUnavailableError`. The API has no git, so it cannot verify a registration. This also ends the API's live view of a future registered run (§10, decision 4).
  5. **Anything else** replays as today. The read model does not catch the library's refusal.
- **The error's text** stays fixed, and gains a clause: "…or is a registered record that is not its ledgered result."
- **Unchanged.** `apps/api` (`main.ts`, `routes/research.ts`, `env.ts`) does not change. With `RESEARCH_RUN_FILE` set to RA1-0001.json, the record is served after its hash check, without recomputation.
- **A known limitation** (§8). An unlabelled record whose seed a registered but not completed file names would still be replayed by the API. Today there is no such registration.

### 3.5 The two unregistered Python tools refuse first

Neither file is recorded by hash anywhere. `crosscheck_agent.py` is `b038c271…` and `check_vectors_per_agent.py` is `53aac18b…`, and neither appears in `preregistration/`, `reference/`, `ledger/` or the documents. Both change, and the new hashes are recorded in STATUS.

**What both tools share:**

- **Where they look.** Each finds the repository root from its own location (`HERE/../../..`), never from the working directory.
- **The refusal.** Each refusal exits 1 with its own fixed text, before any import of numpy, `rng_v1`, the exporter or a frozen file.
- **The anchor.** What the tools must not trust is embedded in their text, in one marked block. The working-tree ledger or registry can be altered, and the tools cannot reach the registration commit as the CLI does with git. Guard S5 holds the embedded values equal to the repository's.
- **Seeds** are compared by their FNV-1a 64 hash, computed inline in the check block, in every check that compares seeds. `rng_v1` is imported only after the checks.
- **Their docstrings and usage lines** change to match.

**`crosscheck_agent.py`** (P4) never recomputes a registered record. Its reason for existing is a diagnostic check of the engine against frozen code, and the CLI is the authorized path for a registered record.

- **Arguments.** `__main__` (lines 198-201) still takes exactly `RECORD.json`.
- **Embedded:**
  - the completed registrations: each one's file, hash, seeds and results, a copy of `COMPLETED_REGISTRATIONS`;
  - the sha256 of `preregistration/PREREGISTRATION.sha256`.
- **The checks,** as `main()`'s first statements, before `import numpy` (line 90):
  - **the record** must be readable JSON;
  - **the ledger:** a missing or malformed ledger, or one that lacks any embedded registration unchanged (with its seeds and results), is refused. This is `readLedger`'s rule;
  - **the registry:** a missing registry, a malformed one, or one whose hash differs from the embedded hash is refused. A new registration therefore requires a change to this tool, recorded in STATUS;
  - **the registered files:** each file the registry lists is verified against its line's sha256 before any of its text is read. A missing or different file is refused, naming it;
  - **a completed registration:** a record that names an embedded completed registration, by seed or by label, is refused, whatever the ledger says: "A completed registration is never recomputed.";
  - **any other registered record:** a record whose label is a registered file, or whose seed has the same FNV-1a 64 hash as any string value of a registered JSON file, is refused: "A registered record is not cross-checked: use the CLI's replay with its registration's hash.";
  - **any other record** (on test seeds) passes the checks, as the tool has been used before (STATUS session 9: 27 test-seed agents). Its later execution of frozen code stays under the owner's frozen-code policy, not this proposal.

**`check_vectors_per_agent.py`** (P5):

- **Arguments.** `__main__` takes `[--authorised-registration <sha256>]`.
- **Embedded:** the registered hash of `reference/reference-vectors.json` (today `4f4800a1…`, `PREREGISTRATION.sha256` line 4).
- **The checks,** before `import numpy` (line 27) and the exporter (lines 28-30):
  - **the vectors:** missing, or different from the embedded hash, fails explicitly, naming the file, and nothing runs. The working-tree registry is not consulted, so altering the vectors and the registry together is still caught;
  - **the flag:** `--authorised-registration` must equal the embedded hash.
- **Why this hash.** The vectors are a registered input, hashed in `PREREGISTRATION.sha256`. They are not a ledgered registration's result, and running the tool over them is the registered workload. The alternative, refusing unconditionally, is §10, decision 5.

### 3.6 Static guards (`tests/architecture/research-tiers.test.ts`)

**S1, the imports that can recompute.** S1 reads every import, re-export, dynamic `import()` and `require` of a module, by the imported binding (the name before `as`), so an alias is caught. These rules hold for production files:

- **Engine imports outside `engine/`.** Files inside `engine/` are outside S1's engine rules: `engine/run.ts:12, 126` imports and re-exports `RNG_ID` within the engine. A production file of `modules/research/src` outside `engine/` imports from it only:
  - in `runs/record.ts` and `commands.ts`, anything, but they re-export no engine value binding;
  - in `registrations.ts`, `fnv1a64` from `engine/random.js`;
  - elsewhere, types and the constants used today: `RISK_UNIT` and `SQ` from `engine/constants.js`, and `ENGINE_VERSION` and `METHODOLOGY` from `engine/run.js` (`runs/answers.ts:20-21`).

  The list is an allowlist, so every other engine export is confined without being named: the recomputing primitives of P3, `seededInputs`, `a3PathObservations`, `r1AgentDraws` and `firstPassageRunning` included. Outside `engine/`, `runs/record.ts` and `commands.ts`, these forms of reaching `engine/` are refused: a namespace import (`import * as`), an `export *` or `export * as`, and a dynamic `import()` or `require`.

- **`replay` and `simulateRun`.**
  - **Who may import them.** From `runs/record.js`, only `commands.ts` and `runs/file-read-model.ts` (`replay` alone). `index.ts` re-exports them.
  - **What is refused outside `commands.ts`.** These forms of reaching `runs/record.js`: a namespace import, an `export *` or `export * as`, a dynamic `import()` or a `require`.
  - **Through `index.ts`.** No other production file of the package imports `replay` or `simulateRun` from `index.ts`.
- **The package's public surface.** `index.ts`'s value exports are an explicit allowlist of today's names: `createMockResearchReadModel`, `createRunFileReadModel`, `RunRecordUnavailableError`, `buildRecord`, `replay`, `runRecordSchema` and `simulateRun`.
- **Other packages and apps.** No production file of another workspace package or app imports or re-exports `replay` or `simulateRun` from `@ecosystem/research`. None reaches the package by a namespace import, an `export *` or `export * as`, a dynamic `import()` or a `require`.
- **Outside the rule:**
  - `mock/random.ts`'s own `createRandom`, which the mock world imports from `./random.js`;
  - local identifiers such as `step`;
  - test code (`*.test.ts` and `src/testing/`).

  T29 shows S1 passing on the tree with `mock/`, `runs/answers.ts` and `engine/run.ts` unchanged.

**S2, the living documents.**

- **Its scope:**
  - the repository's README files, except `research/frozen/**` (frozen, so its run instructions stay) and `docs/decision-support/**`;
  - `.env.example`;
  - the two tools' docstrings and usage strings.

  Historical records keep their original text and are outside the scope: `docs/STATUS.md`'s session log, `research/r-a1/NOTES.md` and `research/r-a1/closeout/`.

- **What S2 checks in that scope:**
  - **No command line runs `crosscheck_agent.py` on a registered record**, flagged or not, and none runs `check_vectors_per_agent.py` without `--authorised-registration`. A replay of RA1-0001 may stay: it is now a ledger-hash verification.
  - **`research/README.md` keeps its four authorization statements,** each a fixed sentence: the registered exporter, `rng_v1.py` on a registered seed, the frozen bundle's scripts, and `pnpm test:research` each run only under the owner's explicit authorization.
  - **`.env.example`'s comment for `RESEARCH_RUN_FILE`** keeps its fixed phrase: "a completed registration's record is served by its ledger hash, never recomputed; another record labelled as pre-registered is refused".

**S3, the Python tools.** The refusal checks come before the first executed import:

- in `crosscheck_agent.py`, before `import numpy`, `module("export_reference_vectors")` and `module("rng_v1")` inside `main()`;
- in `check_vectors_per_agent.py`, before `import numpy` and `spec_from_file_location` inside `main()`.

These are anchored on the call sites inside `main()`, not on the helper `module()` defined at lines 39-43.

**S4, the API's read model.** `apps/api/src/main.ts` calls `createRunFileReadModel` with the path alone.

**S5, the tools' embedded values.** These are read at run time, never written as literals:

- `crosscheck_agent.py`'s embedded completed registrations equal `COMPLETED_REGISTRATIONS`, and its embedded registry hash equals the sha256 of `PREREGISTRATION.sha256`;
- `check_vectors_per_agent.py`'s embedded hash equals the registry's line for `reference/reference-vectors.json`.

S5 lives in `research-tiers.test.ts`, which is outside the ordinary tier's guards.

**Changes to the existing guards:**

- **Guard 2 gains one exception.** The new tools test, which must name `reference/reference-vectors.json` in its scratch tree, because the tool reads that fixed path.
- **The root rule** also flags a `python3` process started without a `cwd`.

### 3.7 Proving that nothing was drawn

**Why the cap cannot do it.** Part E's cap allows 16 calls per stream of a registered seed. It cannot show "no draw at all", and a throw from it can look like a refusal.

**Changes to `src/testing/seed-cap.ts`, test-only:**

- **Keyed by stream.** The cap and the new forbidden set compare seeds by `fnv1a64`, which the setup file takes from the original module and passes to the wrapper. A colliding seed is therefore capped and forbidden like its twin. The cap's set of ledger seeds is still built once from the ledger, and is never cleared.
- **`forbidSeed(seed)`.** In the wrapper, `createRandom(seed)` on a forbidden seed is checked first, before the real `create(seed)` and before the cap's count, so no draw is ever made.
- **What happens then.** The request is recorded, and a `ForbiddenSeedError` is thrown. It is a class of its own, whose text matches no refusal.
- **`takeForbiddenRequests()`** returns the recorded requests and clears them.
- **`clearForbiddenSeeds()`** lifts the forbidden set, without clearing what was recorded.
- **The `afterEach` hook in the setup file:**
  - **What it runs.** `takeForbiddenRequests()` and `clearForbiddenSeeds()`, in a `finally`.
  - **When it fails.** If any request was taken, the test fails.
  - **Why.** A draw swallowed by a catch-all, such as `runResearchCommand`'s turning of any error into exit 1, still fails the test, and no forbidden seed carries into the next one.
  - **What it leaves alone.** The cap's set.

**The instrument has its own test** (T25, in `seed-cap.test.ts`). With a spy `create` passed to the wrapper, it shows that:

- a forbidden seed, and its colliding twin, throws `ForbiddenSeedError` without calling `create`;
- the request is recorded, then taken;
- in a later test of the same file, every constant seed is still capped.

**Its use:**

- **When a seed is forbidden.** A test forbids its own seed after its setup draws (running a scratch registered agent once, creating its record, building the shared-seed shape) and before the calls under test.
- **Authorized replays.** T9 and T11 lift the forbidden set before their one authorized replay. T10, and each of T11's later variants, forbid the seed again before their call.
- **Refusals are asserted by class.** `RegisteredWorkloadRefusedError` or `RunRecordUnavailableError`, with their fixed text, so a `ForbiddenSeedError` can never pass for a refusal.
- **T19** forbids the constant's own seeds, read from `COMPLETED_REGISTRATIONS` at run time, so that a mutation which drops them reaches `createRandom` and is recorded with zero draws.
- **The API test.** An app's test cannot import the module's helpers, so the API test (T24) shows the answers only. "No recomputation" is proven at module level (T21).

**A collision pair, for the tests.**

- **What it is.** Two distinct `r-a1/test/` seeds with the same `fnv1a64`.
- **How it is found.** Once, during implementation, with a short C program in the scratchpad: Pollard's rho over seeds of the form `r-a1/test/fnv/<16 hex digits>`, about 2³² hash evaluations, with no engine and no stream.
- **How the tests use it.** It is written into the tests as literals. Each test that uses it first asserts that the two seeds differ and that their hashes are equal. The program and the pair are recorded in STATUS.

### 3.8 Documentation

**`research/README.md`:**

- **The tools' description** (line 43): crosscheck refuses every registered record, and check_vectors needs its flag. This is a plain description, not one of the statements S2 holds.
- **Line 44:** the constant is defined in `registrations.ts` and re-exported by `commands.ts`.
- **Line 46 and the paragraph at line 48:** replay is now enforced, and a completed record is verified by its ledger hash.
- **The verification block** (lines 54-56):
  - it keeps the replay of RA1-0001, now a ledger-hash verification;
  - it adds the hash checks of `PREREGISTRATION.sha256` and the ledger;
  - it drops the two Python lines.
- **The four authorization statements S2 holds:** the registered exporter, `rng_v1.py` on a registered seed, the frozen bundle's scripts (including those its own README lists), and `pnpm test:research` each run only under the owner's explicit authorization.

**Also updated:**

- **`modules/research/README.md`:**
  - line 30: replay refuses a record naming a completed registration;
  - lines 31 and 33;
  - a file-list entry for `src/registrations.ts`.
- **`apps/api/README.md:52`.**
- **`packages/contracts/src/research.ts:32`** (a comment): the hash "which replay recomputes, or the ledger's hash verifies".
- **The comments** at `commands.ts:44-56`, `runs/record.ts:22-25` and `:231-238`, `runs/file-read-model.ts:10-17`, `testing/seed-cap.ts:16-17` and `research-tiers.test.ts:17`.
- **`.env.example`'s comment for `RESEARCH_RUN_FILE`:** S2's fixed phrase (§3.6).
- **The root README's prerequisites:** python3, for the tools test. numpy is not needed (§4).

**Unchanged:**

- **The command centre.** Its notice "replayable from its run record" (`apps/command-centre/src/research/labels.ts:110`) and the contract's "replayable" (`research.ts:25`) state that the run is determined by its record, which stays true. Whether it may be recomputed is the policy's.
- **CLAUDE.md.** Any change there needs the supervisor.

### 3.9 The research tier (updated, never run)

- **Two tests in `commands.research.test.ts` change:**
  - the replay of RA1-0001 (lines 33-41) now expects the ledger-hash verification, with no recomputation;
  - the forged-hash and borrowed-label test (lines 44-84) now expects the refusal of step 5.
- **These edits are checked only** by typecheck, lint and review. The research tier never runs under this proposal.
- **No authorization.** No value a test takes from the constant is an authorization: on the default design, no flag authorizes a completed registration.

## 4. Tests (ordinary tier)

**The setup:**

- **Test seeds only.** Every case runs on scratch registrations with `r-a1/test/` seeds.
- **Scratch completed registrations** are made by running a scratch registered agent once, with the flag, then writing its record's file hash into a scratch ledger as a result.
- **"No draw"** means `forbidSeed` (§3.7) on the case's own seed, after setup: no `createRandom` request may be recorded.
- **Shared seeds.** Two scratch completed registrations share a seed: the first names it only as a known-answer seed and is listed first; the record is the second's result. This is RA1-0001's shape.
- **Colliding seeds.** The collision pair of §3.7: one seed is the scratch registration's, and the other is its twin.

**The CLI `replay` command:**

| #   | Case                                                                                                                                                                                                                                                                                                                                                                   | Expected                                                                                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | An unregistered test-seed record (the existing tests)                                                                                                                                                                                                                                                                                                                  | replays, exit 0, no flag                                                                                                                                |
| T2  | A completed scratch registration's ledgered record: without a flag, with a wrong flag, with its registration's hash                                                                                                                                                                                                                                                    | "Verified by its ledger hash … never recomputed", exit 0, in each case; no draw                                                                         |
| T3  | The shared-seed shape: the record is the second registration's result                                                                                                                                                                                                                                                                                                  | verified as the second registration's result (its file and hash named); no draw                                                                         |
| T4  | A byte-identical copy of the ledgered record at another path; then the same copy with the ledger-path file missing, and with it altered                                                                                                                                                                                                                                | verified; then the explicit failure naming the ledger-path file; no draw                                                                                |
| T5  | The ledger-path file altered so that only step 3 can name it: truncated (no longer JSON), and replaced by a valid unlabelled record on another, forbidden, scratch test seed. Each given as a relative path, as `./…`, as an absolute path, as a symbolic link outside `research/r-a1` pointing to the file, and as one inside `research/r-a1/runs` under another name | "required reference file differs: research/r-a1/<file> (expected sha256 …)"; exit 1; no draw                                                            |
| T6  | The ledgered record missing at its ledger path. Also, with the working directory the real directory (as `process.cwd()` gives it), the record given as an absolute path through a symbolic link to that directory; then the reverse: the working directory through the link, and the record as its real absolute path                                                  | "required reference file missing: research/r-a1/<file> …"; exit 1; no draw                                                                              |
| T7  | Records that name a completed registration but are not a ledgered result: a partial copy; a forged label; changed days; an unlabelled record carrying the completed seed, with and without a flag; an unlabelled record carrying its colliding twin. Then a variant with another naming registration's result missing                                                  | "names a completed registration but is not its ledgered result"; exit 1; stdout empty; no draw. The variant fails explicitly, naming the missing result |
| T8  | The ledger missing, malformed, altered or incomplete                                                                                                                                                                                                                                                                                                                   | the ledger refusal; no draw                                                                                                                             |
| T9  | A registered scratch agent's labelled record, not completed: without a flag, with a wrong flag (unauthorized), then with the registered hash (authorized)                                                                                                                                                                                                              | refused twice with no draw; then replays, with the pre-registration verified                                                                            |
| T10 | The same record after its registration changes (committed or not), with the changed file's hash                                                                                                                                                                                                                                                                        | "The pre-registered files have changed since their registration", before any draw                                                                       |
| T11 | An unlabelled record whose seed a registered (not completed) file of the working directory names, and one carrying that seed's colliding twin: each without a flag, with a wrong flag, with that file's registered hash. Then two variants: the registered file edited, uncommitted, to drop its seed; and the registry deleted, uncommitted                           | the request refusal twice, with no draw; then replays. Each variant: the registration-changed refusal; no draw                                          |
| T12 | The existing forged-hash and borrowed-label refusals on a registered scratch agent, without a flag                                                                                                                                                                                                                                                                     | still "The record's pre-registration is not the registered file.", before any draw                                                                      |
| T13 | The existing tests that change: `commands.test.ts:196` (the replay of a registered scratch record now needs the flag) and `:238` (still the registration-changed refusal)                                                                                                                                                                                              | as stated                                                                                                                                               |
| T14 | `--authorised-registration` given for an unregistered record                                                                                                                                                                                                                                                                                                           | ignored; replays as today                                                                                                                               |

**Part E's seed checks:**

| #   | Case                                                                                                                                                                                              | Expected                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| T15 | `run-agent` on a specification whose seed is the colliding twin of a completed scratch registration's seed; and on one whose seed is the twin of a registered, not completed seed, without a flag | the completed-agent refusal; the request refusal; no draw |
| T16 | `validate-a3`, through the refusal helper, on a scratch configuration whose row seed is the twin of a completed registration's seed                                                               | the completed-seeds refusal; no draw                      |

**The library (`runs/record.ts`):**

| #   | Case                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Expected                                                                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T17 | `replay` of a record naming an injected completed registration (by seed; by label; the shared-seed shape; by the colliding twin)                                                                                                                                                                                                                                                                                                                                                                            | `RegisteredWorkloadRefusedError`, by class and text; no draw                                                                                                                  |
| T18 | `simulateRun` with an injected completed seed, and with its colliding twin                                                                                                                                                                                                                                                                                                                                                                                                                                  | `RegisteredWorkloadRefusedError`, by class and text; no draw                                                                                                                  |
| T19 | Additivity, in `commands.test.ts`, which may name the constant. `effectiveRegistrations([])` holds every constant entry (compared by hash). Then, with every constant seed forbidden (read from the constant at run time) and `registrations: []`: `replay` of a test-seed record carrying each constant registration's label; `replay` of a record carrying each constant seed; `simulateRun` with each constant seed; and (from commit 3) the read model on an unlabelled record carrying a constant seed | `RegisteredWorkloadRefusedError` for the library cases and `RunRecordUnavailableError` for the read model, by class; no `createRandom` request recorded for any constant seed |

**The read model and the API:**

| #   | Case                                                                                                                                                                                                                                                                                                                                                                                         | Expected                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| T20 | A test-seed record (the existing tests)                                                                                                                                                                                                                                                                                                                                                      | served after replay                            |
| T21 | An injected completed registration's ledgered record (also the shared-seed shape)                                                                                                                                                                                                                                                                                                            | served without recomputation: no draw          |
| T22 | The same, altered. A record naming a completed registration that is not a ledgered result. An unlabelled record carrying the completed seed, and one carrying its colliding twin. The ledger-path file replaced by an unregistered, forbidden, test-seed record, given by its plain path, through a linked file, through a linked directory, and through a path with a `.` or `..` component | `RunRecordUnavailableError`, by class; no draw |
| T23 | A labelled record that is not completed                                                                                                                                                                                                                                                                                                                                                      | `RunRecordUnavailableError`, by class; no draw |
| T24 | Through the API (`research.integration.test.ts`, a model with injected registrations): the five research routes for T21's record                                                                                                                                                                                                                                                             | answered from the stored days                  |

**The instrument:**

| #   | Case                                                                                                                                                                                                         | Expected                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T25 | `forbidSeed`'s own test (`seed-cap.test.ts`), with a spy `create`: a forbidden seed, and its colliding twin; the cap on a registered seed's twin; and, in a later test of the same file, every constant seed | `ForbiddenSeedError` without a call of `create`, and the request recorded, then taken; the twin capped like its seed; every constant seed still capped |

**The Python tools (`modules/research/src/tools.test.ts`).**

- **How each runs.** As `python3 -I -B` on a scratch copy of the tool alone, with the working directory set to the scratch directory, and absolute paths.
- **What the scratch tree holds:**
  - the tool, whose embedded block is rewritten to the scratch values;
  - a scratch ledger and registry;
  - for check_vectors, a dummy vectors file (never HSD-4 content).

  It holds no frozen bundle, no `rng_v1` and no exporter, so nothing can execute frozen code whatever happens.

- **What "the checks pass" means.** Exit 1 with none of the refusal texts. The traceback's last line is the first import after the checks failing: `ModuleNotFoundError` for numpy where numpy is absent, or `FileNotFoundError` for the scratch copy's missing exporter. The assertion does not depend on whether numpy is installed.

| #   | Case                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Expected                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T26 | crosscheck's refusals. A completed registration's record (by seed; by label; by the colliding twin; with the scratch completed file also in the scratch registry, as RA1-0001's is in the real one). The ledger missing, malformed, header-only, or lacking an embedded registration or one of its seed lines. The registry missing, malformed or changed. A registered file missing, or altered to drop its seed. A registered record that is not completed (by label; by a seed a registered file names; by that seed's colliding twin). A second argument | each its own fixed refusal, exit 1, before any import. A completed record gets the completed-registration text in every case, never the registered-record text |
| T27 | crosscheck on a test-seed record                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | the checks pass                                                                                                                                                |
| T28 | check_vectors. The vectors missing; altered, both with the registry unchanged and with the registry altered to match; then, with the vectors intact, no flag and a wrong flag (unauthorized); then the embedded hash (authorized)                                                                                                                                                                                                                                                                                                                            | refusals naming the cause; with the embedded hash, the checks pass                                                                                             |

**The static guards:**

| #   | Case                                                                                                               | Expected                               |
| --- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| T29 | S1 to S5 and the root rule on the tree, including S1 with `mock/`, `runs/answers.ts` and `engine/run.ts` unchanged | pass; each has its own mutations in §5 |

## 5. Mutation checks

**How each runs.** Each check is made in a scratch copy of the tree. Only the named test runs, and it must pass on the unmutated copy first.

- **Mutations that would recompute** reach `createRandom` on a forbidden seed: a scratch seed or its twin, or, in T19, a constant seed with zero draws.
- **The Python mutations** run on the scratch tool copies, which hold no frozen code.

None of them can execute a registered workload or frozen code.

| #   | Mutation                                                                                      | Must fail                                                                                 |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| M1  | Remove `replayCommand`'s ledger read                                                          | T8                                                                                        |
| M2  | Recompute a completed ledgered record (replay instead of the hash verification)               | T2 (a recorded request)                                                                   |
| M3  | Check the ledgered path after the record's own processing                                     | T5 (the record is no longer JSON, or names no registration)                               |
| M4  | Compare the ledgered path as given, not resolved                                              | T5's `./` and absolute forms                                                              |
| M5  | Compare the `resolve` forms, without `realpath`                                               | T5's linked forms; T6's symbolic-link variants                                            |
| M6  | Compare the directory's real path joined with the name, not the file's real path              | T5's linked forms                                                                         |
| M7  | Skip step 5's check of every naming registration's results                                    | T4's variants; T7's missing-result variant                                                |
| M8  | Drop the "not a ledgered result" refusal                                                      | T7 (a recorded request)                                                                   |
| M9  | Detect a completed registration by its label only                                             | T7, the unlabelled case                                                                   |
| M10 | Use the first registration naming the record, not the one whose results hold it               | T3                                                                                        |
| M11 | Accept a naming registration whatever the hash (`find(hash) ?? naming[0]`)                    | T7                                                                                        |
| M12 | Compare seed strings instead of `sameSeed` in `namingRegistrations`                           | T7, the colliding twin                                                                    |
| M13 | Run the pre-registration check after the replay                                               | T12 (the request refusal, or a recorded request, instead of the pre-registration refusal) |
| M14 | Drop the flag check for a registered record that is not completed                             | T9                                                                                        |
| M15 | Drop the working directory's registered-seed check                                            | T11                                                                                       |
| M16 | Step 6 looks registered seeds up by string                                                    | T11, the colliding twin                                                                   |
| M17 | Run `registeredHashes` only for a record already classified as registered (today's placement) | T11's edited-file variant (a recorded request)                                            |
| M18 | Run `registeredHashes` only when the working tree has a registry                              | T11's deleted-registry variant                                                            |
| M19 | `run-agent` compares seed strings again                                                       | T15                                                                                       |
| M20 | `validate-a3` compares seed strings again                                                     | T16                                                                                       |
| M21 | Remove `replay()`'s library guard                                                             | T17                                                                                       |
| M22 | Remove `simulateRun()`'s library guard                                                        | T18 (a `ForbiddenSeedError`, not the refusal)                                             |
| M23 | `simulateRun`'s guard compares seed strings                                                   | T18, the colliding twin                                                                   |
| M24 | Make `effectiveRegistrations` return the injected list alone                                  | T19                                                                                       |
| M25 | `replay` uses the injected list without `effectiveRegistrations`                              | T19                                                                                       |
| M26 | `simulateRun` uses the injected list without `effectiveRegistrations`                         | T19                                                                                       |
| M27 | The read model uses the injected list without `effectiveRegistrations`                        | T19, the read-model case                                                                  |
| M28 | The read model replays a completed registration's record                                      | T21 (a recorded request)                                                                  |
| M29 | The read model skips the hash check of a completed registration's record                      | T22, the altered record                                                                   |
| M30 | The read model drops its check of the ledger-path file                                        | T22, the replaced file by its plain path                                                  |
| M31 | The read model compares the path as given, without normalising it                             | T22, the linked and `.`/`..` forms                                                        |
| M32 | The read model accepts a labelled record that is not completed                                | T23                                                                                       |
| M33 | The read model detects a completed registration by its label only                             | T22, the unlabelled case                                                                  |
| M34 | The read model uses the first registration naming the record                                  | T21, the shared-seed shape                                                                |
| M35 | The read model compares seed strings                                                          | T22, the colliding twin                                                                   |
| M36 | `forbidSeed`'s check moved after `create(seed)`                                               | T25                                                                                       |
| M37 | The cap or the forbidden set compares seed strings                                            | T25, the twin                                                                             |
| M38 | The `afterEach` hook also clears the cap's set                                                | T25's later test                                                                          |
| M39 | `main.ts` passes `{ registrations: [] }`                                                      | S4                                                                                        |
| M40 | `runs/answers.ts` imports `createRandom` from `../engine/random.js`                           | S1                                                                                        |
| M41 | The same import, aliased (`createRandom as r`)                                                | S1                                                                                        |
| M42 | `runs/answers.ts` adds `import * as r from "./record.js"`                                     | S1                                                                                        |
| M43 | `runs/answers.ts` adds `await import("./record.js")`                                          | S1                                                                                        |
| M44 | `runs/record.ts` re-exports `simulateAgent`, and `index.ts` re-exports it                     | S1                                                                                        |
| M45 | `index.ts` adds `export * from "./engine/run.js"`                                             | S1                                                                                        |
| M46 | `runs/answers.ts` adds a dynamic `import("../engine/random.js")`                              | S1                                                                                        |
| M47 | `apps/api`'s production code imports `simulateRun` from `@ecosystem/research`                 | S1                                                                                        |
| M48 | Another workspace module adds `export * from "@ecosystem/research"`                           | S1                                                                                        |
| M49 | `research/README.md`'s verification block runs crosscheck on RA1-0001 again                   | S2                                                                                        |
| M50 | crosscheck's docstring gives RA1-0001 as its example again                                    | S2                                                                                        |
| M51 | `research/README.md` drops the frozen scripts' authorization statement                        | S2                                                                                        |
| M52 | `.env.example`'s comment for `RESEARCH_RUN_FILE` loses its fixed phrase                       | S2                                                                                        |
| M53 | Remove crosscheck's completed-registration refusal                                            | T26 (the registered-record text appears instead)                                          |
| M54 | crosscheck refuses every record                                                               | T27                                                                                       |
| M55 | crosscheck takes the completed registrations from the ledger alone (no embedded set)          | T26, the header-only and incomplete ledgers                                               |
| M56 | Remove crosscheck's ledger refusal                                                            | T26                                                                                       |
| M57 | Remove crosscheck's registry refusal                                                          | T26                                                                                       |
| M58 | crosscheck skips verifying the registered files against the registry                          | T26, the file altered to drop its seed                                                    |
| M59 | Remove crosscheck's registered-record refusal                                                 | T26                                                                                       |
| M60 | crosscheck's completed-registration check compares seed strings                               | T26, the completed registration's twin                                                    |
| M61 | crosscheck's registered-record check compares seed strings                                    | T26, the registered seed's twin                                                           |
| M62 | Move crosscheck's checks after `import numpy`                                                 | S3                                                                                        |
| M63 | Remove check_vectors' hash check of the vectors                                               | T28                                                                                       |
| M64 | check_vectors reads the expected hash from the working-tree registry again                    | T28, the vectors and registry altered together                                            |
| M65 | Remove check_vectors' flag check                                                              | T28                                                                                       |
| M66 | Move check_vectors' checks after `import numpy`                                               | S3                                                                                        |
| M67 | Drop the demo agent from crosscheck's embedded set                                            | S5                                                                                        |
| M68 | Start a tools test's `python3` process without a `cwd`                                        | the root rule                                                                             |

## 6. Historical records and hashes stay unchanged

**These do not change:**

- `research/r-a1/preregistration/`, `reference/`, `results/` and `runs/`;
- `research/r-a1/ledger/completed-runs.sha256`: content and hash;
- `research/frozen/`;
- `research/r-a1/tools/export_reference_vectors.py` and `tools/rng_v1.py`;
- the historical records: `research/r-a1/NOTES.md`, `research/r-a1/closeout/` other than this proposal, and every existing line of `docs/STATUS.md`;
- `docs/decision-support/`;
- the engine's non-test files;
- `CLAUDE.md`;
- the reference-model branch.

**RA1-0001** keeps its file, its hash (`573372e6…`) and its provenance. Only one thing changes for it: replay now verifies it by its ledger hash instead of recomputing it.

**The base.** `BASE` is the commit that adds this proposal and session 15's entry, the parent of implementation commit 1, recorded in STATUS.

**Checked after every gate run, and in the fresh clone:**

```sh
(cd research/r-a1 && sha256sum -c preregistration/PREREGISTRATION.sha256)          # 4 lines, each "OK"
(cd research/r-a1 && grep -E '^(registration|result) ' ledger/completed-runs.sha256 \
  | awk '{print $2"  "$3}' | sha256sum -c)                                          # 5 lines, each "OK"
(cd research/frozen/recalibration-r1-r2 && sha256sum -c MANIFEST.sha256)            # 80 lines, each "OK"
sha256sum research/r-a1/tools/export_reference_vectors.py research/r-a1/tools/rng_v1.py
  # b379dee57b88… and d0c4714fd47c…, as the registered files record them
git diff --stat "$BASE" -- research/r-a1/preregistration research/r-a1/reference \
  research/r-a1/results research/r-a1/runs research/r-a1/ledger research/frozen research/r-a1/NOTES.md \
  research/r-a1/closeout ':!research/r-a1/closeout/G3-REGISTERED-REPLAY-PROPOSAL.md' docs/decision-support \
  CLAUDE.md 'modules/research/src/engine/*.ts' ':!*.test.ts'                        # empty
git status --porcelain --untracked-files=all -- research/r-a1/preregistration research/r-a1/reference \
  research/r-a1/results research/r-a1/runs research/r-a1/ledger research/frozen   # empty
git diff --numstat "$BASE" -- docs/STATUS.md | awk '{d+=$2} END {print d+0}'       # 0: no line removed
git ls-remote origin refs/heads/ccr-65bf8c16-hm49n3-reference-model                  # ea890c6…
```

## 7. Implementation scope, if authorised

| Commit | What                                                                                         | Files                                                                                                                                                                                                                                                                                                                        |
| ------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1      | The shared registrations; the library guard; the instrument; T17 to T19's library cases, T25 | `modules/research/src/registrations.ts` (new); `commands.ts` (re-exports); `runs/record.ts` (with its comments); `runs/record.test.ts`; `src/testing/seed-cap.ts`; `src/testing/seed-cap-setup.ts` (`fnv1a64`, the `afterEach` hook); `seed-cap.test.ts`; `commands.test.ts` (T19). The collision pair is found first (§3.7) |
| 2      | The CLI: replay, and Part E's seed checks; T1 to T16; the research-tier tests (§3.9)         | `commands.ts` (with its comment); `commands.test.ts`; `src/testing/commands.ts` (scratch completed agents with real records, a seed parameter, the shared-seed shape); `commands.research.test.ts`                                                                                                                           |
| 3      | The read model and the API; T20 to T24, and T19's read-model case                            | `runs/file-read-model.ts` (with its comment); `runs/file-read-model.test.ts`; `commands.test.ts`; `apps/api/src/research.integration.test.ts`                                                                                                                                                                                |
| 4      | The two Python tools; T26 to T28; S3, S5, and the root rule's `python3` case                 | `research/r-a1/tools/crosscheck_agent.py`; `tools/check_vectors_per_agent.py`; `modules/research/src/tools.test.ts` (new); `tests/architecture/research-tiers.test.ts` (guard 2's exception for the tools test, S3, S5, the root rule)                                                                                       |
| 5      | Guards S1, S2 and S4, and the documentation                                                  | `tests/architecture/research-tiers.test.ts` (with its comment); `research/README.md`; `modules/research/README.md`; `apps/api/README.md`; `README.md`; `.env.example`; `packages/contracts/src/research.ts` (a comment); the `testing/seed-cap.ts` comment                                                                   |
| 6      | STATUS                                                                                       | `docs/STATUS.md`                                                                                                                                                                                                                                                                                                             |

**Around the commits:**

- **The gate.** Each commit follows `pnpm check` on its exact tree, then the checks of §6.
- **Mutation checks.** The 68 checks of §5.
- **The push.**
- **A fresh-clone gate** at the final commit.
- **An independent read-only review**, whose fixes are further commits, each with its gate.

## 8. Scope boundaries and known limitations

**Outside this proposal:**

- **The registered exporter and `rng_v1.py`** (P6): changing them would change registered hashes.
- **The frozen bundle's scripts** (P7): they are frozen, and so is their README, which keeps its run instructions.
- **The research tier** (P10): it is guarded by its own policy, not by code.
- **`run-agent`'s matching window:** a second flagged run of a registration before its ledger entry (§1). Choosing the stricter rule (§10, decision 3 (b)) would require closing it as well, in a separate change.

**How they are guarded.** All of these are guarded by CLAUDE.md's policy alone. §3.8 adds a fixed authorization statement for each of P6, P7 and P10 to `research/README.md`, and S2 keeps those statements there. S2 does not scan the frozen bundle.

**Known limitations:**

- **Registered records whose registration is not completed, outside the CLI.**
  - `replay` and `simulateRun` know only the ledger's registrations, so every in-process consumer other than the CLI can recompute such a record or seed without its hash.
  - The API refuses a labelled one, but replays an unlabelled record whose seed a registered but not completed file names.
  - Today no such registration exists. §10, decision 4, offers a way to close this for the API.
- **The read model's path check.** A copy of a ledgered result at a path that does not end in `research/r-a1/<file>` (a bind mount, for example) is outside that check. It is judged by its content: served without replay if it is byte-identical to the result, refused if it names a completed registration otherwise, and replayed only if it is an unregistered record.
- **Bypasses at run time.** A test or tool that builds a path or seed at run time can evade the static guards. The run-time backstops:
  - **the library guard** on `replay` and `simulateRun`. In a child process that runs the research binary, it covers only the `replay` command:
    - `run-agent` calls `simulateAgent` directly (`commands.ts:586`);
    - `validate-a3` calls `createRandom`, `checkReferenceVectors` and `runValidationRow` (`commands.ts:740-746, 839, 848`);
    - both rely on their Part E ledger checks, now compared by `sameSeed`;
  - **the cap and `forbidSeed`,** which work only in process.
- **The engine's primitives** are not guarded in the library. These are `createRandom`, `step`, `simulateAgent`, `runAgent`, `runValidationRow`, `seededInputs`, `a3PathObservations`, `r1AgentDraws`, `runReferenceAgent`, `checkReferenceVectors` and `firstPassageRunning`. S1 confines where they can be imported.
- **The Python tools.**
  - They cannot verify a registration against its commit with git, as the CLI does. They anchor on embedded values instead, held equal to the repository's by S5.
  - They do not verify the hashes of the code they run (`rng_v1.py`, the exporter, the frozen `r1_run.py`): that is code, not a registered result.
- **A new prerequisite.** The ordinary tier gains python3, documented in the README next to PostgreSQL and Chromium. numpy is not needed.

**Unchanged:** the command centre (§3.8), `apps/api`'s production code, the engine, the ledger and CLAUDE.md.

**Not authorised by this proposal, and not executed under it:**

- any recomputation of a registered record, RA1-0001 included;
- the research tier;
- frozen code and HSD-4;
- cohort procedures;
- decision registration;
- Level 2;
- the reference-model branch.

## 9. Verification commands, if authorised

These run on test seeds and scratch registrations only:

```sh
pnpm exec vitest run --project unit tests/architecture        # first, on each commit's tree
pnpm exec vitest run --project unit modules/research/src/commands.test.ts modules/research/src/runs \
  modules/research/src/testing modules/research/src/tools.test.ts
pnpm exec vitest run --project integration apps/api/src/research.integration.test.ts
pnpm check                                                    # every commit: the ordinary tier
# §5: each mutation in a scratch copy, with only its named test, as in Part E's driver
# §6's hash, status and diff checks after every gate run
# the fresh-clone gate: a GitHub clone, an empty store, pnpm install --frozen-lockfile, pnpm check
```

They never run:

- `pnpm test:research`;
- a replay or crosscheck of a registered record;
- the registered Python tools;
- frozen code.

## 10. Decisions requested

1. **Authorize the implementation** (§7), or change its scope.
2. **Completed records:** never recomputed by any surface (the default here), or an explicit exception allowing a flagged re-verification of a completed record. The exception would depart from "a completed registration never runs again" and from Part E's refusals in `run-agent` and `validate-a3`.
3. **The window between a run and its ledger entry** (§1):
   - **(a), as proposed.** Completion is the ledger entry, as Part E defines it. An authorized replay of a registration that has run but is not yet in the ledger recomputes it with its hash: a second execution of its research path, as a second flagged `run-agent` is today. It gives the authorized replays of T9 and T11.
   - **(b), stricter.** A record that a registration's run produced, labelled or carrying its seed, is never recomputed by the CLI's replay, which refuses it until its run is entered in the ledger, then verifies it by hash.
     - **The tests that change.** T9, T11 and T13 (`commands.test.ts:196`) would then expect refusals. M14 would become "drop the refusal of a registered record that is not completed" (T9), and M15 would still fail T11.
     - **What it leaves open.** The library would still recompute such a record for any other in-process caller (§3.2, §8). The API would still replay an unlabelled one unless decision 4's stricter option is also taken. `run-agent`'s second flagged run in the same window would need closing in a separate change.
   - **Recommended: (a),** because it applies the accepted policy and Part E's definition of completion exactly. (b) is the choice if a registration counts as complete when its run ends.
4. **The API and records of registrations not completed:**
   - **refuse a labelled record** that is not completed (recommended), at the cost of the dashboard's live view of a future registered run; or replay it as today;
   - **close the limitation of §8** by also letting the API replay only `r-a1/test/` seeds and serve everything else by its ledger hash or not at all. That is stricter, and changes what the dashboard can show.
5. **The two Python tools:**
   - **enforce the refusals in the tools** (recommended), or leave the tools unchanged and only document them as authorization-only;
   - **for `crosscheck_agent.py`:** refuse every registered record (proposed), or take the flag for a registered record that is not completed, as the CLI does;
   - **for `check_vectors_per_agent.py`:** take the flag as proposed, or refuse unconditionally.
6. **python3** as a prerequisite of the ordinary tier: documented in the README only (proposed), or also in CLAUDE.md's Commands, which is the supervisor's to approve.
