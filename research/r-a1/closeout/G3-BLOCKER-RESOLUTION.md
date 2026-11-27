# G3: blocker-resolution plan

Prepared on 2026-11-27 for the owner. **O1 remains withheld. No implementation, registered workload or capital-backed activity is authorised.** This plan is documentation only:

- no code, test, guard, registered file, frozen file or CLAUDE.md changed;
- nothing ran;
- nothing on GitHub changed, and the atomicity test was not run;
- no oracle was written or generated.

**The state it starts from**, verified before writing:

- HEAD and origin are both `ca003244bfb9604d4fe0b94815ba1fb7ec04f238` on `ccr-65bf8c16-hm49n3`, with a clean tree;
- `ca00324` changed only `docs/STATUS.md`, the proposal (revision 4) and `G3-REV3-FINAL-REVIEW.md`;
- the reference-model branch is at `ea890c6`, locally and on origin.

**Why there is a revision 5.** Four of the owner's decisions contradicted revision 4's text:

- D3: revision 4 allowed an agent to author the oracle;
- D4: it called the line 39 sentence optional;
- D5: it left the review's sufficiency to the owner;
- D2: it offered accepting atomicity as an assumption.

Revision 5 of `G3-REGISTERED-REPLAY-PROPOSAL.md` changes only those passages and records D1 to D6 in its §1.4. This plan is its normative companion for the test (§3) and the oracle's authorship (§4).

## 1. The owner's binding decisions

| #   | Decision                                                                                                              | Recorded in                                  |
| --- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| D1  | GitHub rulesets: verify actual plan eligibility and repository settings. Do not assume rulesets A and B are available | proposal §1.4, §9.1, §10.2 B1; this plan, §2 |
| D2  | Atomic tag creation: a controlled GitHub-specific test is required. It needs separate explicit authorization          | proposal §1.4, §9.2, §10.2 B2; this plan, §3 |
| D3  | Generator oracle: a human independent of the generator author must write the oracle                                   | proposal §1.4, §4.11; this plan, §4          |
| D4  | CLAUDE.md: both proposed sentences approved in principle. Not applied yet                                             | proposal §1.4, §4.9; this plan, §6           |
| D5  | Independent review: the existing agent reviews do not satisfy O1                                                      | proposal §1.4, §11.4; this plan, §5          |
| D6  | Claim push: exactly one claim push. Retry the read-back only. Never retry the push                                    | proposal §1.4, §2.3, §4.1.3                  |

## 2. GitHub rulesets (D1)

### 2.1 The subscription requirement

What GitHub publishes, read 2026-11-27, quoted exactly:

| Source                                                      | Statement                                                                                                                                                                                                                              |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| github.com/pricing, "Compare plans", row "Repository rules" | Free: "Public repositories"; Team: "Included"; Enterprise: "Included". The page has no Pro column                                                                                                                                      |
| docs.github.com, "GitHub's plans"                           | GitHub Pro lists "Protected branches" among its "Advanced tools and insights in private repositories". It does not name rulesets or repository rules                                                                                   |
| docs.github.com, "About rulesets"                           | a ruleset "applies to a repository or to multiple repositories in an organization for customers on GitHub Team and GitHub Enterprise plans"                                                                                            |
| docs.github.com, "About protected branches"                 | "Actors may only be added to bypass lists when the repository belongs to an organization."                                                                                                                                             |
| docs.github.com, REST "Repository rules"                    | "OrganizationAdmin is not applicable for personal repositories"; "evaluate is only available with GitHub Enterprise"; ruleset history endpoints exist (`GET /repos/{owner}/{repo}/rulesets/{ruleset_id}/history`), with no plan stated |
| docs.github.com, "Managing tag protection rules"            | returns 404                                                                                                                                                                                                                            |

**What follows:**

- **The only documented route.** It is an organization on GitHub Team or Enterprise. For private repositories, GitHub's pricing lists repository rules as included only on those plans.
- **GitHub Free.** For a private repository it lists them only for public repositories, so a private repository on Free is not documented as eligible.
- **GitHub Pro.** No source states whether Pro enables rulesets for a private personal repository. It is **unverified**.
- **Bypass lists in a personal repository.** **Unverified.** The protected-branch page says bypass lists need an organization. The REST note implies that some bypass actor types do apply to personal repositories.

### 2.2 The required configuration

Both rulesets are tag rulesets on the canonical repository, with enforcement **Active**. The targets are the same for both:

- the exact name `research-execution`;
- the pattern `research-execution/**/*`.

GitHub's patterns use `fnmatch` with `FNM_PATHNAME`, so `*` does not cross `/`.

|             | Ruleset A, "locks are permanent"                              | Ruleset B, "only the owner creates locks"        |
| ----------- | ------------------------------------------------------------- | ------------------------------------------------ |
| Rules       | Restrict updates; Restrict deletions; Block force pushes      | Restrict creations                               |
| Bypass list | **empty**                                                     | only the "Repository admin" role, "Always allow" |
| Exclusions  | none (except during the break-glass procedure, proposal §9.4) | none                                             |
| Must never  | gain a bypass actor; be deleted                               | list any GitHub App, integration or deploy key   |

**The record.** Before the first registered execution, the owner records both rulesets in STATUS, with the date: exported JSON from `GET /repos/{owner}/{repo}/rulesets/{id}`, or every setting written out in full.

### 2.3 Can this private personal repository use both?

**Not established.** It needs E1 to E5 (§2.6).

- **If ruleset B cannot have a bypass list here:** it would refuse every creation, the owner's included, and no lock could ever be created.
- **If rulesets cannot be enforced here at all:** the lock has no protection.

Either outcome triggers decision D7 of the proposal (§10.3).

### 2.4 Administrator and bypass behaviour

| Behaviour                                                                        | Status                                                                                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| The owner, as the repository's admin, bypasses ruleset B                         | as configured; the bypass is by role, since individual users are not a documented bypass category                                           |
| Who holds the admin role                                                         | in a personal repository only the owner: collaborators get write access at most. Today the owner is the only collaborator (read 2026-11-26) |
| Whether admins are subject to rules they are not bypass actors for               | implied: "repository administrators will be unable to … unless they are authorized to bypass the ruleset"                                   |
| Whether the admin can edit, disable or delete a ruleset without bypass           | not stated; assumed yes. It is a residual in every case (proposal §9.5)                                                                     |
| How a bypass of B interacts with A                                               | not stated. GitHub says rules from several rulesets are aggregated, and the most restrictive applies                                        |
| Whether tokens, the CLI and Apps acting for the owner inherit the owner's bypass | not stated                                                                                                                                  |
| Ruleset change history for a personal repository                                 | endpoints documented, plan not stated                                                                                                       |

### 2.5 All tools and agents share the owner's authentication

This environment's GitHub tools return the owner's login, so they act as the owner. Any request authenticated as the owner holds the admin role. That covers:

- the browser;
- classic and fine-grained personal access tokens;
- the GitHub CLI;
- OAuth apps;
- GitHub App user-to-server tokens;
- this environment's integration.

**The implications:**

1. **Ruleset B cannot tell the owner from an agent** using the owner's authentication, if that request carries the admin role. Such an agent could create, and so burn or block, any lock.
2. **Ruleset A still binds them,** since it has no bypass actor. An agent cannot update or delete a lock, unless its token can also edit rulesets (administration permission). Whether it can is not verified.
3. **Within a personal repository, the only control is a rule.** That is the approved CLAUDE.md line 39 sentence (§6), and proposal §9.1 item 5.
4. **A technical separation needs an organization.** Its ruleset can name a dedicated team or App as B's only bypass actor, held by no agent. GitHub documents teams and Apps as bypass actors. That is decision D9 of the proposal.
5. **On the execution machine,** whatever the route, agents hold no credential with the admin role or the bypass.

### 2.6 Evidence still needed for D1

Each item is to be gathered by the owner, without changing the canonical repository's settings unless the owner separately authorises it. E1 to E5 can first be gathered on the disposable test repository of §3, which has the same account and plan.

| #   | Evidence                                                                                          | How                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| E1  | The account's current plan                                                                        | Settings, Billing and plans; or `GET /user` (`plan.name`) with the owner's token                                 |
| E2  | Whether a tag ruleset can be created and set Active for a private repository of this account      | the repository's Settings, Rules, Rulesets, "New ruleset", "New tag ruleset". Record any upgrade prompt verbatim |
| E3  | Whether the bypass list is offered, and whether "Repository admin" can be added                   | the same editor                                                                                                  |
| E4  | Whether both targets are accepted, and an exclusion                                               | the same editor                                                                                                  |
| E5  | Whether the four rules are offered for tag rulesets                                               | the same editor                                                                                                  |
| E6  | Whether the admin can edit or disable a ruleset, and whether a ruleset history is kept            | the ruleset's page; `GET …/rulesets/{id}/history`                                                                |
| E7  | Which token kinds inherit the admin bypass                                                        | §3, step P7                                                                                                      |
| E8  | Whether this environment's integration, or any installed App, holds the administration permission | the App's installation settings, under the account's Applications settings                                       |

## 3. The separately authorised atomicity test (D2)

**Not run. It needs the owner's separate explicit authorization**, naming:

- the disposable repository;
- the client machines;
- the credentials;
- the number of trials.

### 3.1 What it establishes

GitHub's behaviour, observed, on the properties the lock relies on (proposal §9.2):

1. at most one object ever becomes visible at a new tag ref to any reader;
2. no read returns a value that is not committed.

It also observes ruleset behaviour for E5 to E7. It cannot establish property 3, that a visible object is never rolled back: that needs a statement from GitHub, or the owner's acceptance (D8). A pass shows behaviour under the tested conditions, on the date tested. It is not a guarantee of GitHub's design.

### 3.2 Isolation from research material

- **The repository.** A new, empty, private repository on the same account and plan. It is never the canonical repository, and no fork of it. It is initialised with one empty commit, so nothing from this project is ever pushed to it.
- **The names and messages:**
  - tag names are `refs/tags/research-execution/<64 random hex digits>`, each checked to differ from every sha256 in `PREREGISTRATION.sha256` and the ledger;
  - tag messages are synthetic: `{"test":"g3-atomicity","trial":<n>,"client":<c>,"nonce":"<32 hex>"}`.

  Neither holds any seed, `r-a1/` string, record, or registered or frozen content.

- **What runs.** The clients run git and a shell harness written for the test, and nothing else. No `run-agent`, `validate-a3`, research module, engine, Python research tool, frozen code, HSD-4 or cohort procedure runs, and the canonical repository is not cloned on the client machines for the test.
- **Review first.** The harness is reviewed before the run, and committed to the record with its hash.

### 3.3 Set-up

| #   | Step                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Create the disposable repository; configure rulesets A and B on it exactly as §2.2; export both as JSON                                                                                              |
| P2  | Machines: at least two client machines on different networks, and a third machine as poller. Clocks synchronised by NTP, with each offset recorded; a trial with any offset above 50 ms is uncounted |
| P3  | Clients: K = 4 fresh clones, two per client machine, using the owner's credentials, with git's version recorded                                                                                      |
| P4  | A barrier: each client's `pre-push` hook records when it is entered, which is after the remote's ref advertisement, then waits until the trial's agreed instant T, then lets the push proceed        |
| P5  | The poller runs `git ls-remote --refs <repo> <name>` every 100 ms from T − 1 s to T + 60 s                                                                                                           |
| P6  | A non-bypass identity for the protection checks: a GitHub App installed on the disposable repository with contents write, not listed in any bypass                                                   |
| P7  | Token kinds for E7: the browser, a classic personal access token, a fine-grained token, the GitHub CLI, and a GitHub App user-to-server token                                                        |

### 3.4 Each trial

1. Choose a new name; each client makes its own tag object with `git mktag`, using its own message.
2. All clients connect and push at once, held by the barrier until T. They push with `git -c push.pushOption= push --porcelain --no-follow-tags --no-verify --recurse-submodules=no --no-signed <repo> <oid>:<name>`, without force.
3. Each client then reads back the exact name, as the proposal's §4.1.3 step g does, at +0, +1 s, +10 s and +60 s.

**A counted trial** is one in which:

- every client's `pre-push` was entered before T;
- every client but one got a server-side rejection (`[remote rejected]`, or GitHub's equivalent, recorded verbatim) rather than its own client's `[rejected] (already exists)`;
- every clock offset was within 50 ms.

**At least 200 counted trials are required.** Uncounted trials are still recorded, and still count toward failure.

### 3.5 After the trials: protection checks

Against existing lock names:

- **Updates, forced updates and deletions** are attempted as the owner and as the non-bypass App. All must be refused.
- **Creations** are attempted with each token kind of P7, and with the App:
  - the App's creation must be refused;
  - each owner token's result is recorded, which is E7.
- **An exclusion**, if the break-glass procedure's preferred form is to be used: one name is excluded from A, and the checks are repeated for it and for a name not excluded.

### 3.6 Evidence to capture

**For each trial:**

- the name;
- each client's machine and clock offset;
- the times of its `pre-push` entry, push start and push end;
- its object id, exit status, full porcelain output and stderr;
- its four read-backs;
- the poller's full log.

**For the whole test:**

- the rulesets' JSON before and after, and any ruleset history;
- the protection checks' outputs;
- the harness and its sha256.

All are kept, raw, with a STATUS entry.

### 3.7 The results

**Pass,** when all of these hold:

- there are at least 200 counted trials;
- in every trial, counted or not, at most one object is ever seen at the name, by any read-back or poll;
- no seen object ever changes or disappears;
- every client whose read-back showed its own object is the trial's one `[new tag]`;
- every protection check gives the expected result.

**Fail,** on any of these:

- two objects seen at one name, at any time, by any reader;
- a seen object changing or disappearing;
- a client reading back its own object while another reads back a different one;
- a refused operation succeeding.

A fail means the lock's guarantee does not hold on GitHub as tested, and the proposal must change before O1.

**Inconclusive** when there are fewer than 200 counted trials, logs are missing, or clocks drift beyond the limit. An inconclusive result is not a pass.

## 4. The human oracle-authorship specification (D3)

The technical content is the proposal's §4.11: the cases, the build, the fixture, S9 and the tolerance. This section is the human process. No agent writes, edits, generates or completes any part of the oracle or its fixture.

### 4.1 The author

- **A person.** Not an agent, and not assisted by an AI code generator for the oracle.
- **Has never written or read** `modules/research/src/engine/random.ts`, `random.test.ts`, `research/r-a1/tools/rng_v1.py`, or the known-answer vectors.
- **Has no other role:** did not author the proposal or the lock, and is not the final independent reviewer (§5).
- **Is competent** in C99 and IEEE 754 floating point.
- **Signs a statement,** kept in STATUS, saying who they are, what they saw, what they did not see, and that they wrote the oracle alone.

### 4.2 What the author receives

The owner gives the author exactly these:

1. **The brief, `SPEC.md`.** The owner prepares it mechanically: the keys `generator`, `seeding`, `next32`, `uniform`, `normal` and `exactness` of `randomness` in `research/r-a1/preregistration/validation-config.json`, copied verbatim, with nothing else. It never includes `order`, `seedNamespace` or `knownAnswerVectors`. It records the source file's sha256, `875bd807f1d82c70…`. For example: `jq '.randomness | {generator, seeding, next32, uniform, normal, exactness}' validation-config.json`.
2. **The primary published sources:**
   - FNV-1a (Fowler, Noll and Vo);
   - SplitMix64 (`splitmix64.c`);
   - xoshiro128\*\* (`xoshiro128starstar.c`, Blackman and Vigna);
   - the polar method (Marsaglia and Bray, 1964).
3. **The case list and the fixture's format** (§4.3).
4. **The build requirements:** C99, `-std=c99 -ffp-contract=off`, no `-ffast-math`, and on x86-64 `-msse2 -mfpmath=sse`.
5. **The published xoshiro128\*\* reference outputs to check against,** with their source and version, which the author cites.

**Nothing else is given:** no access to this repository, its history, its issues or its agents.

### 4.3 What the author delivers

- **The source:** `rng-v1-oracle.c`, which refuses any seed not beginning `r-a1/test/rng/oracle/`.
- **The build log:** compiler, version, flags and target.
- **The self-check:** the oracle's own check of its core against the cited published xoshiro128\*\* outputs, recorded as a result.
- **The fixture:** `rng-v1-synthetic.json`, holding:
  - **a header:** the oracle source's sha256, the compiler, its version, its flags and the target, the self-check's result, the date and the author;
  - **a `seeds` section,** for every case of proposal §4.11 (empty suffix; `0` to `7`; `é`, `€`, `𝄞`; an embedded U+0000 given with its length; the 339-byte seed; the two rejection seeds, found by the oracle's own search and named; the agent's interleaving). For each seed: the state words, 64 `next32`, 32 uniforms (as hex doubles) and 32 normals (as hex doubles);
  - **a `parts` section:** FNV-1a 64 of the empty string and of the multi-byte strings, and SplitMix64 from 0, 1 and 2⁶⁴ − 1.
- **The statement** of §4.1.

### 4.4 Hand-over and hash-pinning

1. **The author delivers** the files to the owner directly, outside this repository and any agent session.
2. **The owner computes and records in STATUS:**
   - the sha256 of the oracle source;
   - the sha256 of the fixture;
   - the sha256 of `SPEC.md`, with its source file's sha256;
   - the build log and the statement.
3. **The implementer commits them byte for byte**, under the implementation authorization, in commit 1: `modules/research/test-oracle/SPEC.md` and `rng-v1-oracle.c`, and `modules/research/src/testing/oracle/rng-v1-synthetic.json`, listed in `.prettierignore`.
4. **Guard S9 pins** the fixture's sha256 as recorded in STATUS, and checks that:
   - the header's oracle sha256 equals the committed source's;
   - every case is present;
   - no fixture seed is `sameSeed` as a registered seed.
5. **The implementer** may write the guard and the test that reads the fixture. The implementer never edits, regenerates, reformats or completes the oracle, the fixture or the brief.

### 4.5 A disagreement

If the engine and the fixture disagree, the result goes to the owner. Nobody edits the fixture, the oracle or the tolerance to make them agree.

- **A defect in the oracle** goes back to its author, and leads to a new delivery, hashes and record.
- **A defect in the engine** is a finding against the engine, outside this proposal, since the engine does not change.

## 5. The final independent review (D5)

### 5.1 The reviewer

- **A person.** Not an agent, and not an agent-assisted review.
- **Independent of:** the proposal's author, the lock's and the engine's authors, the oracle's author, and anyone who will run registered workloads.
- **No conflict:** no stake in the research outcomes.
- **Qualified in:**
  - git internals, the transport and ref updates;
  - GitHub repository administration and rulesets;
  - concurrency and distributed-systems failure modes;
  - security review, including supply chain and credentials;
  - reproducible research software and testing.

  One person may hold all of these; otherwise a small panel, each member meeting the independence requirements.

- **A declaration of independence,** kept in STATUS.

### 5.2 When, and what

The review takes place **after** B1 to B3 are resolved (§7), and examines the **final amended proposal** at an exact commit, recorded in STATUS. That is revision 5, or a later revision if the evidence amends it.

**The files, read-only, at that commit:**

1. `research/r-a1/closeout/G3-REGISTERED-REPLAY-PROPOSAL.md`, the final revision, in full;
2. `research/r-a1/closeout/G3-BLOCKER-RESOLUTION.md`, this plan;
3. the D1 evidence (E1 to E8) and the atomicity test's full record (§3.6);
4. **for context:** `G3-REV3-FINAL-REVIEW.md` and the earlier review sections of the proposal (§11);
5. **the code and configuration the proposal changes or relies on:**
   - `modules/research/src/commands.ts`;
   - `modules/research/src/engine/random.ts`;
   - `modules/research/src/testing/seed-cap.ts` and `seed-cap-setup.ts`;
   - `tests/architecture/research-tiers.test.ts` and `test-suite.test.ts`;
   - `modules/research/src/runs/record.ts` and `file-read-model.ts`;
   - `research/r-a1/preregistration/` (the registry, and `validation-config.json`'s `randomness` section) and `research/r-a1/ledger/completed-runs.sha256`;
   - `CLAUDE.md` and `eslint.config.js`.

### 5.3 The questions

Each answered with findings, evidence and a severity:

1. **Remote identity.** Can any configuration, environment, tool or network arrangement make git contact something other than the canonical repository, or make a read-back lie, while passing §4.1.1? Is the owner's attestation an adequate control for what the checks cannot see?
2. **Atomicity.** Does the test record (§3) support properties 1 and 2? Is the test's design sound, and are its counted trials genuine server-side races?
3. **Concurrent clones.** Is there any interleaving of amended clones, across machines, in which two runs both draw?
4. **Ambiguous push results.** Does every failure state of §2.3 fail closed? Is the push sent exactly once in every path (D6)?
5. **Local consumption.** Does it survive interruption, power loss, `git clean`, stash, worktrees and `gc`? Does any path let a consumed repository draw?
6. **The global claim.** Is the exact-name read-back sufficient and correct?
7. **Rulesets and bypass.** Given E1 to E8, do rulesets A and B as configured give the protection assumed? What do agents sharing the owner's authentication make possible?
8. **Break-glass.** Is the procedure owner-only, manual and auditable, and can it silently weaken a lock's protection?
9. **Seed ownership and grandfathering.** Are O3 and S6 precise, and enforced before any draw?
10. **Test isolation.** Can any ordinary or research-tier test draw, or compute the identity of, a registered stream?
11. **Recomputation.** Is any path left that recomputes completed registered material, by any surface?
12. **The oracle.** Does §4.11, with this plan's §4, give an oracle independent in authorship and outputs, with sound provenance?
13. **The guarantees.** Are the guarantees and limitations stated accurately, with nothing overstated?
14. **CLAUDE.md.** Do the two approved sentences say exactly what the guards and the procedure enforce?

### 5.4 What the reviewer delivers

- **A written report:** every finding with its location, evidence and severity, and a statement of what was examined.
- **The dispositions.** The owner records one for each finding before O1 is decided. Any upheld finding that changes the proposal leads to a new revision, and the reviewer confirms that its correction holds.

## 6. CLAUDE.md, for final approval (D4)

Approved in principle. **Not applied.** The exact final lines, for the owner's approval before commit 1:

**Line 39, "Safety constraints".**

- **Today:** "- A registered research workload runs only when explicitly requested with its registration hash. A completed registration never runs again, and a missing or altered registered result fails explicitly, never by running the workload."
- **Proposed:** "- A registered research workload runs only when explicitly requested with its registration hash. It runs only after its execution lock is held at the canonical remote. No agent creates, updates or deletes a ref under `refs/tags/research-execution`, or changes a ruleset; those are the owner's acts. A completed registration never runs again, and a missing or altered registered result fails explicitly, never by running the workload."

**Line 56, "Test tiers", the ordinary-tier bullet.** The approved sentence begins "It creates no stream …". It can be placed in two ways, and the owner chooses the exact line (D10):

- **Option B (recommended)** keeps the line's opening principle:
  " - The ordinary tier (`pnpm test`, part of `pnpm check`) holds regression, small deterministic and refusal tests. It never executes a registered research workload: it creates no stream of a registered seed or of any seed with its FNV-1a 64 hash, runs no registered run or replay and no validation harness, and reads no HSD-4 vector content; registered seeds and files appear only as inputs to refusals and guards. It never writes research results or test snapshots into the repository."
- **Option A,** the approved sentence standing alone:
  " - The ordinary tier (`pnpm test`, part of `pnpm check`) holds regression, small deterministic and refusal tests. It creates no stream of a registered seed or of any seed with its FNV-1a 64 hash, runs no registered run or replay and no validation harness, and reads no HSD-4 vector content; registered seeds and files appear only as inputs to refusals and guards. It never writes research results or test snapshots into the repository."

**The difference.** Option A drops "It never executes a registered research workload", which the rest of CLAUDE.md and the guards' comments refer to as the tier's rule.

**The ref name.** The approved line 39 sentence names `refs/tags/research-execution`, written as code here; the owner's text gave it without backticks.

## 7. Remaining blockers to O1

In order:

| #   | Blocker                                                                                                    | Depends on                                                         |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| B1  | The D1 evidence E1 to E8, and, if rulesets or the bypass list are unavailable here, the owner's route (D7) | —                                                                  |
| B2  | The atomicity test: the owner's separate authorization, then the test of §3, run and passed                | B1, since the test needs the rulesets on the disposable repository |
| B3  | Property 3: a statement from GitHub, or the owner's acceptance (D8)                                        | —                                                                  |
| B7  | Agents sharing the owner's authentication: the rule, or an organization's technical separation (D9)        | B1                                                                 |
| —   | Any amendment to the proposal that B1 to B3 or B7 require                                                  | B1 to B3, B7                                                       |
| B5  | Final approval of the exact CLAUDE.md lines (§6, D10)                                                      | —                                                                  |
| B6  | The human independent review of the final amended proposal (§5), with every finding dispositioned          | everything above                                                   |
| —   | O1: the owner's decision                                                                                   | B6                                                                 |
| B4  | The human oracle and its fixture (§4)                                                                      | a precondition of commit 1, after O1                               |

Until O1, nothing is implemented. Before any registered execution, which needs its own authorization in any case, the proposal's §9.1 setup and attestation are also required.

## 8. Files changed, and what did not happen

**Files changed:**

- `research/r-a1/closeout/G3-REGISTERED-REPLAY-PROPOSAL.md`, as revision 5;
- `research/r-a1/closeout/G3-BLOCKER-RESOLUTION.md`, this plan, new;
- `docs/STATUS.md`, session 20.

**Not done:**

- no code, test, guard, registered or frozen file changed, and CLAUDE.md is unchanged;
- no research-tier test, replay, Python research tool, frozen code, HSD-4 or cohort procedure;
- no decision registered;
- no GitHub setting, ruleset, permission or subscription changed;
- the atomicity test was not run, and no oracle or fixture was written or generated;
- the reference-model branch is untouched;
- no test was run to obtain a pass. The gate steps run were format, lint, typecheck, boundaries, migration check and build (STATUS, session 20).
