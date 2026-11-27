# Architectural viability review

Prepared on 2026-11-27 for the owner. **An assessment only.**

- **It authorises nothing,** reverses no earlier decision, and is not committed.
- **Where it recommends changing an earlier decision,** it names the decision and the trade-off. The choice is listed in §8 for the owner.

**What was reviewed:**

- the repository at `410d470` on `ccr-65bf8c16-hm49n3`;
- the reference-model branch at `ea890c6`;
- the documents in `docs/`, `research/` and `CLAUDE.md`;
- the code in `apps/`, `modules/`, `packages/` and `tests/`;
- the git history.

**How.** Four read-only research passes covered the code, the project's history, the research programme and the design documents. Their load-bearing figures were then checked against the files directly (§9). Nothing was run except reads, `grep`, `wc` and `git log`.

**A candid note.** Much of the governance reviewed here, G3 above all, was written by this agent at the owner's and supervisor's direction. It gets the same scrutiny as everything else.

## 1. Executive verdict

**Viable with changes.**

1. **The ecosystem can be built on this repository.**
   - **No locked decision stands in the way.** Cloud-first, mixed model routing, a ledger with wallet adapters, hybrid runtimes, the TypeScript and PostgreSQL stack, GitHub and Railway, and the human supervisor as the highest authority are all compatible with the goal.
   - **The foundation is reusable:** about 14,750 lines of production TypeScript, with authentication, the API, the database tooling, the boundary rules, the command centre and a fast simulation kernel.
2. **None of the eight capabilities exists yet as an operating system.**
   - **What exists:** a single-agent simulator, and a dashboard showing a scripted mock population.
   - **What does not:** the database has three tables, all for sign-in (`users`, `sessions`, `login_attempt_counters`). There is no agent registry, no strategy model acting on data, no population runner, no scheduler, no evaluation store, and no retirement or lineage mechanism.
   - **The phase state:** Phase 1, the agent core, has not started (`docs/STATUS.md:53`).
3. **The current trajectory will not arrive at the ecosystem.** Besides the missing parts, three things block it, and none of them is technical:
   - **Policy:**
     - every execution needs a separate authorization;
     - "a completed registration never runs again" (`CLAUDE.md:39`);
     - a replay counts as a registered workload (the supervisor's ruling, session 15).

     Together these make autonomous operation and reproduction by recomputation both impossible.

   - **Sequencing:** the agent core is still waiting behind deployment and backup work.
   - **Effort:** about three-quarters of commits since 12 November are governance documents. The latest nine commits changed only Markdown. The current header reads "No further implementation task is authorised" (`docs/STATUS.md:4`).
4. **G3 is disproportionate, and it is not needed for Environment A.**
   - **What it protects:** at-most-once execution of deterministic simulations that hold no capital.
   - **It cannot work here:** GitHub Free will not enforce its rulesets (D1 report, B1 failed), and it refuses to run from this cloud environment at all (G3 §4.1.1).
   - **It would not work fully elsewhere:** even on a GitHub Team organization, it does not stop agents that act with the owner's credentials. That still rests on a rule.
   - **A better fit:** a ledger in the platform's own database gives better protection at a fraction of the cost (§3.5).
5. **The real threat to the project's purpose is scientific, not tampering.** The repository's own R1/R2 results show:
   - **Low power.** At realistic skill rates the qualification gate rarely verifies anyone: at 0.5–1% skilled, the default "admits no one in 58% to 73% of cohorts, and finds a Sharpe-2 agent only 7% to 10% of the time with 1,000 agents" (`NEXT_DECISION_PACKAGE.rev35.md:210`).
   - **Mostly false admissions.** At 0.5% skilled, 78% of admissions lack economic skill (`NEXT_DECISION_PACKAGE.md:42`).
   - **No economics yet.** The agents are Gaussian return generators, with no market, costs or capital. "No break-even values exist … viability is unproven" (`rev35:340`).

   The research that would address this (R5, R6, R10, decision D-02) is unauthorised, while replay locking received five revisions.

6. **A minimum viable ecosystem is achievable in six milestones (§6), reusing the existing stack.**
   - **The first unattended population experiment** comes at the second milestone, M2.
   - **An autonomous multi-generation research loop** comes at the fourth, M4.
   - **Economically realistic evaluation** comes at the fifth, M5.
   - **What it takes:** about 15 owner decisions (§8), most of them early, and no new technology.

**The eight objectives, today and in the proposed plan:**

| #   | Objective                                                      | Today                                                                                    | Proposed (§6)                                    |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1   | Create and manage independent agents                           | no agent entity, table or API                                                            | M1                                               |
| 2   | Measurable strategies and governed research resources          | "strategy" is a fixed return distribution; no budgets                                    | M1 (strategies), M4 (mandates and budgets)       |
| 3   | Meaningful experiments at sufficient scale                     | one agent per command; cohorts prohibited                                                | M2                                               |
| 4   | Reproducible evidence and realistic risk-adjusted economics    | reproducible single runs, though replay is now prohibited; no costs, market or benchmark | M2 (reproducible), M5 (economics)                |
| 5   | Identify successful and unsuccessful strategies                | a per-agent e-process only; no cohort procedure; the gate's power is low                 | M3, with research track R5, R6, R10 and D-02     |
| 6   | Retire failures, preserving methods and evidence               | a simulated state flag; records in files                                                 | M3 and M4                                        |
| 7   | Successes inform independently governed successors             | mock data only                                                                           | M4                                               |
| 8   | Independently verified performance before capital              | none; no promotion path                                                                  | M6 (paper or shadow); capital stays out of scope |
| —   | Ordinary research runs autonomously; humans decide transitions | every step needs an authorization                                                        | M4 (mandates)                                    |

## 2. Current architecture versus the intended ecosystem

### 2.1 What exists

| Component                                                                                                      | State                                                                                                                                                                                    | Size (source / tests, lines)      | Reuse                                                              |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Monorepo, configuration, boundaries, logging, contracts                                                        | built, strict, well tested                                                                                                                                                               | about 3,460 / 3,140 (packages)    | keep as is                                                         |
| Database package and migrations                                                                                | built. 3 tables. An unused `enforce_append_only()` guard (`packages/database/migrations/0000_append_only_guard.sql`)                                                                     | 1,198 / 1,561                     | keep; the guard is exactly what an evidence store needs            |
| API (Fastify)                                                                                                  | 11 routes: health, sign-in, and read-only research views. None writes business state                                                                                                     | 1,340 / 2,723                     | keep and extend                                                    |
| Authentication and authorization                                                                               | one role, `supervisor`. Agents are not principals                                                                                                                                        | about 1,400 / 1,270               | keep; add roles and agent principals                               |
| Command centre                                                                                                 | shell, sign-in, and 9 research views on mock data or one run file                                                                                                                        | 6,951 / 11,137                    | keep; point the views at real data                                 |
| Research engine (`modules/research/src/engine`)                                                                | pure TypeScript port of R1's single-agent e-process. About 6.7M agent-days per second on one thread (the validation: 151M updates in 22.6 s, `research/r-a1/results/validation-a3.md:3`) | about 670 lines of kernel         | keep as the synthetic environment                                  |
| Run records, replay and provenance                                                                             | one JSON file per run (about 98 KB per 756 days). Replay works in code and is prohibited by policy                                                                                       | about 290                         | keep the format for single runs; persist summaries to the database |
| Registration ledger, request flag, refusals, test-tier guards (Part E)                                         | in code (`modules/research/src/commands.ts:44-526`; `tests/architecture/research-tiers.test.ts`)                                                                                         | about 2,250 lines added in Part E | simplify (§3)                                                      |
| Agents, strategies, experiments, scheduler, evaluation store, lineage, budgets, ledger, runtimes, tool gateway | **none**                                                                                                                                                                                 | 0                                 | build (§5)                                                         |

**What the research "agents" are.** They are not software agents with identity, and they are not strategies acting on data. Each is a seeded generator with a type label: `mean(type, t) + N(0, 1)` (`modules/research/src/engine/agent.ts:137-156`).

- **Nine type labels, seven behaviours.** Some differ only in R1's cohort accounting, which was not ported.
- **The science so far studies the evaluator.** It asks whether the qualification gate can tell skilled agents from look-alikes. It does not ask whether any strategy is economically productive.

### 2.2 Where the effort has gone

From the git history and STATUS. The counts are the history pass's, spot-checked here.

- **Sessions.** Of 24 numbered STATUS entries:
  - 9 built product capability, 6 of them on 10–11 November;
  - 1 executed research (session 9, R-A1);
  - 14 were governance, proposals, reviews or evidence reports.

  Sessions 10 to 22 (24–27 November) are governance only.

- **The research executed in total:**
  - one validation of a single-agent e-process: 40 of 40 comparisons, PASS;
  - one simulated agent, RA1-0001, run once over 756 days.

  No multi-agent experiment has run under this repository's authority.

- **Documents.**
  - The tracked Markdown runs to 17,649 lines in 57 files, against about 14,750 lines of production TypeScript.
  - The G3 proposal alone is 1,816 lines, and its agent reviews raised about 250 findings over 12 reviews.
  - `docs/OPPORTUNITY_DISCOVERY.md` (P0-013, unapproved, for Phase 7) is 1,987 lines, with 34 open decisions.
- **The P0-013 reference model** (side branch `ea890c6`) has 368 files and about 79,000 lines. Its final status is "**BLOCKED — MODEL INTEGRITY INSUFFICIENT.**" (`reference-models/p0-013/RESULTS.md:698` on that branch).
- **`main` holds only the upload** (`origin/main`: 2 commits). All 103 working commits are unmerged on the feature branch, and there is no CI.

### 2.3 Can the intended ecosystem function? The owner's five questions

| Question                                                      | Answer today                                                                                                                                                                                                                                                                       | What it needs                                                                 |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Can it operate a meaningful population of independent agents? | **No.** No identity, registry or persistence. The dashboard's 160 founders and 40 offspring are scripted mock data (`modules/research/src/mock/world.ts:12-48`)                                                                                                                    | an agent registry and lifecycle (M1)                                          |
| Can it run experiments at useful scale?                       | **Not as built, and not as authorised.** Compute is no constraint: 60.5M agent-days, the planned "400-run experiment", is about 9 s of kernel time. But there is no cohort layer, queue or aggregation. Records are files, and cohorts are prohibited (`docs/STATUS.md:1894-1906`) | a run service, queue and workers, with persisted results (M2)                 |
| Can it evaluate, qualify, retire and reproduce strategies?    | **For one simulated agent, yes:** e-process qualification, failure test, loss budget and deterministic replay. **Across a population, no:** there is no cohort procedure and no evidence store. Reproduction by replay is now prohibited                                           | cohort evaluation, an evidence store, and permitted re-execution (M2, M3)     |
| Can it do these without constant human intervention?          | **No.** Every execution, research-tier test and step needs an explicit authorization (`CLAUDE.md:39`, `:57`). The P0-013 design routes contested steps to one human                                                                                                                | research mandates: approved envelopes inside which the system acts alone (M4) |
| Are the current architectural decisions compatible?           | **The locked decisions are.** Several later decisions are not (§3, "architectural blockers")                                                                                                                                                                                       | the §8 decisions                                                              |

## 3. Essential safeguards versus unnecessary restrictions

**The classes:**

- **Essential:** needed for integrity, isolation or capital protection. Keep it, whatever it costs.
- **Useful:** worth having, but not fundamental to operation. Keep it, at proportionate cost.
- **Excessive:** prevents useful research or autonomy beyond what its risk justifies.
- **Architectural blocker:** makes the intended ecosystem impractical.

The class is this review's assessment. Changing any approved rule is the owner's decision (§8).

### 3.1 Essential safeguards: keep

| #   | Safeguard                                                                                                                      | Source                                        | In code?             | Why essential                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------- |
| S1  | No real capital, wallets or mainnet; mock or testnet first; external transfers disabled by default                             | `docs/SECURITY.md`; `CLAUDE.md` Safety        | n/a (nothing exists) | capital protection                                                                                      |
| S2  | Private keys and seed phrases never reach model context or agent runtimes                                                      | `docs/SECURITY.md`; `CLAUDE.md`               | n/a                  | capital protection                                                                                      |
| S3  | No agent approves its own spending or permission escalation; global pause, freeze and kill stay outside agent runtimes         | `CLAUDE.md`; `docs/ARCHITECTURE.md` §8        | not yet              | independent authorization                                                                               |
| S4  | Agent runtimes get no database credentials, and reach the platform only through authenticated contracts                        | `CLAUDE.md`; `.dependency-cruiser.mjs:49`     | yes (boundary rule)  | isolation. It also separates agents better than any GitHub control                                      |
| S5  | No secret committed, logged or prompted; supervisor authentication, sessions and CSRF                                          | `CLAUDE.md`; P0-006                           | yes                  | security                                                                                                |
| S6  | A research qualification carries no authority, eligibility or claim on capital (Environment A)                                 | `docs/STATUS.md:71`                           | policy               | separation of research from capital                                                                     |
| S7  | Pre-register a confirmatory hypothesis and its configuration hash before running it, and report the outcome whatever it is     | R-A1 pre-registration; `commands.ts:451-525`  | yes                  | evidence integrity against post-hoc choice                                                              |
| S8  | Frozen evidence is never edited; results are hashed; provenance is recorded (commit, clean tree, versions, configuration hash) | `research/README.md`; `runs/record.ts:76-110` | yes                  | evidence integrity                                                                                      |
| S9  | Multiple-testing control at the point where a claim is made                                                                    | R1 pre-registration; D-02                     | partly               | at low skill rates every unscreened procedure admits mostly look-alikes (`NEXT_DECISION_PACKAGE.md:42`) |
| S10 | Consequential transitions need an independent human decision: research to paper, paper to capital, authority changes           | `docs/ARCHITECTURE.md` §8; the owner's brief  | not yet              | the owner's own requirement                                                                             |

### 3.2 Useful safeguards: keep, at proportionate cost

| #   | Safeguard                                                                 | Source                                      | Assessment                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| U1  | Engine purity: no clock, network or I/O in `src/engine/`                  | `.dependency-cruiser.mjs:77-91`; ESLint     | cheap, and it makes determinism, and so reproduction, checkable. Keep                                                                                                          |
| U2  | Layer and boundary rules; package conventions                             | `tests/architecture/`                       | cheap and already built. Keep                                                                                                                                                  |
| U3  | Two test tiers: the ordinary gate never runs heavy research workloads     | `CLAUDE.md:55-58`; `vitest.config.ts`       | sound engineering. Keep the split, but drop the per-run authorization (E3)                                                                                                     |
| U4  | A ledger of completed confirmatory registrations; the request flag        | `commands.ts:85-124`, `:316-320`            | the idea is right. Its place is the database, not a file plus a code constant (§5)                                                                                             |
| U5  | Hardened command centre: CSP with Trusted Types, WCAG AA, mutation suites | `apps/command-centre`; `docs/verification/` | already paid for. Further investment of this depth is not a priority for an internal tool                                                                                      |
| U6  | Audit records (P0-009)                                                    | `docs/PHASE_0_BACKLOG.md`                   | cheap, and needed before autonomy. Build early                                                                                                                                 |
| U7  | A double-entry money ledger                                               | locked; `docs/ARCHITECTURE.md` §7           | essential before money moves. The minimum product needs only a non-monetary budget ledger (compute, runs, agents). Keep the design and build it when money or real costs enter |
| U8  | A human statistician's review                                             | session 14 (`docs/STATUS.md:2187`)          | valuable at the gate to capital. Before simulation research it is a bottleneck (E7)                                                                                            |
| U9  | Full gate, fresh clone and mutation checks on every change                | `CLAUDE.md`; STATUS practice                | right for high-risk code, such as money, authorization and evidence integrity. As a universal ceremony it is excessive. CI should carry the routine gate                       |

### 3.3 Excessive restrictions

| #   | Restriction                                                                                                                                                                  | Source                                                                                          | Why excessive                                                                                                                                                                                                                                                                                                                                                                                         | Proposed replacement (owner decision, §8)                                                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | "A completed registration never runs again"; a replay that recomputes a registered record counts as a registered workload; completed records are verified only by their hash | `CLAUDE.md:39`; the supervisor's ruling, session 15 (`docs/STATUS.md:2295`)                     | For a deterministic simulation, a re-run with the same specification gives the same bytes. It cannot change the result or open a selection opportunity. Forbidding it removes the strongest reproducibility evidence the project has, the one R-A1 was accepted on (`CLOSEOUT.md:3`). It also forces every day of every run to be stored: about 8 GB at 80,000 agents (`G1-GOVERNANCE-REPORT.md:161`) | **One counted attempt per confirmatory registration**, held by a database constraint. Re-execution is allowed and recorded as verification, never as a new attempt (V4)                                            |
| E2  | Each execution needs the owner's explicit authorization, and every milestone step is separately authorised                                                                   | `CLAUDE.md:39`; STATUS practice; G2's Level 2 ladder, L2-0 to L2-8 (`G2-…-PROPOSAL.md:495-507`) | It is incompatible with "ordinary research runs autonomously", and it puts a human in every loop                                                                                                                                                                                                                                                                                                      | **Research mandates.** The owner approves an envelope: scope, budget, procedures. Execution inside it is automatic (V5)                                                                                            |
| E3  | The research tier runs only under the owner's explicit authorization, recorded in STATUS                                                                                     | `CLAUDE.md:57`                                                                                  | Research tests are how research code is verified. Per-run authorization makes verifying the research module itself a governance event                                                                                                                                                                                                                                                                 | Allow them under a mandate, or in CI on a schedule (V5)                                                                                                                                                            |
| E4  | The G3 remote lock: tag objects, rulesets A and B, the atomicity test, the human C oracle, the human expert review, new CLAUDE.md lines                                      | `G3-REGISTERED-REPLAY-PROPOSAL.md`; `G3-BLOCKER-RESOLUTION.md`                                  | See §3.5                                                                                                                                                                                                                                                                                                                                                                                              | **Suspend.** The database ledger replaces it (V2, V3)                                                                                                                                                              |
| E5  | Banning registered seeds in ordinary tests, beyond the existing 16-call cap (O9)                                                                                             | G3 O9; `packages/testing/src/seed-cap.ts:21`                                                    | The cap already stops a test from running a registered workload. Drawing a few values harms nothing, and the ban is what pulled in the human oracle                                                                                                                                                                                                                                                   | Keep the cap and drop the ban (V2)                                                                                                                                                                                 |
| E6  | Research never reaches the database; R-A1's "no PostgreSQL persistence or new tables"                                                                                        | `.dependency-cruiser.mjs:93`; `docs/STATUS.md:1900`                                             | It was a sensible boundary for a 756-day demonstration. Kept, it means evidence can never be queried, aggregated or constrained. No document weighs it; it was a scope limit                                                                                                                                                                                                                          | Keep the engine pure. Let a research service module own research tables (V6)                                                                                                                                       |
| E7  | A human statistician before any decision registration or Level 2 execution; the first formal FAIL is final, even for validating a port                                       | `docs/STATUS.md:2187-2188`                                                                      | Validating a port is a software test, and a failing port should be debugged. The 400-run design is weak (a detectable effect of 7.16 per-side run-level SEs, `G2-TEST-ISOLATION-AND-LEVEL2-PROPOSAL.md:248`), so a correct port can be lost to a false FAIL                                                                                                                                           | Validate the cohort port as an engineering acceptance test (exact unit checks plus a statistical regression). Keep the statistician and "the first FAIL is final" for confirmatory claims at promotion gates (V11) |
| E8  | The P0-013 objection calculus: holds that never lapse, removal by a human only, per-site source rating, and per-opportunity triage by a human                                | `docs/OPPORTUNITY_DISCOVERY.md` §10-13, §19                                                     | Phase 7 content, designed before any agent exists. "That is safe, and it is slow" (`:1541`). Its human queue grows with the number of agents. Four model rounds end blocked                                                                                                                                                                                                                           | **Park it.** Revisit when Phase 7 is real (V9)                                                                                                                                                                     |
| E9  | Unbounded review loops: repeated agent reviews of each revision, then reviews of the reviews                                                                                 | STATUS sessions 15 to 22                                                                        | The finding count never trended to zero, and D5 then ruled that agent reviews do not count                                                                                                                                                                                                                                                                                                            | One independent review per milestone, with findings triaged by severity (V14)                                                                                                                                      |

### 3.4 Architectural blockers

These make the intended ecosystem impractical as things stand. The first three are missing parts; the rest are decisions.

| #   | Blocker                                                                                                                                                                                                          | Source                                                       | Effect                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| A1  | There is no agent domain: no identity, registry, lifecycle or tables                                                                                                                                             | Phase 1 not started (`docs/STATUS.md:53`)                    | objectives 1, 6 and 7 cannot start                                                                                                 |
| A2  | There is no strategy abstraction. An "agent" is `mean + N(0, 1)`, with no data, decisions or costs                                                                                                               | `engine/agent.ts:137-156`                                    | no economic evidence is possible (objectives 2, 4 and 8)                                                                           |
| A3  | One agent per command; files only; no queue, aggregation or cohort layer                                                                                                                                         | `commands.ts:528-623`                                        | scale (objective 3)                                                                                                                |
| A4  | Execution integrity is placed in GitHub. The locked decision gives GitHub "source control"; G3 makes it the execution-control plane, where this plan cannot enforce it and every tool authenticates as the owner | G3 §4.1, §9.1; D1 report B1                                  | the wrong layer. It blocks every registered execution until an organization exists, and still leaves agents controlled by rule     |
| A5  | E1 and E2 together: no re-run, plus per-run authorization                                                                                                                                                        | §3.3                                                         | autonomy and reproduction by recomputation are both ruled out                                                                      |
| A6  | One human role, and every decision routed to one person                                                                                                                                                          | `packages/contracts/src/auth.ts` (`supervisor` only); P0-013 | the human queue grows with the population. There is no separation of duties for the "independent authorization" the owner requires |
| A7  | Phase gating: Phase 1 waits for all of Phase 0, cloud deployment and backup included, and those need credentials that are not configured                                                                         | `docs/STATUS.md:53`, `:80-82`                                | the agent core waits on infrastructure that local research does not need                                                           |

### 3.5 G3 and its GitHub lock: proportionality

**What it protects.** It aims at "at most one successful execution of a registration" across every clone and machine (G3 §2.3, §4.1.9). The motivating gap: a second clone could run a registration that the first had already claimed locally.

**How likely, and how damaging, here?**

- **Who could do it.** In a single-owner private repository, the only actors are the owner and agents acting as the owner.
- **What a second run does.** For a deterministic workload it reproduces the same bytes. It adds no selection opportunity unless the code or configuration changes, and the registration hash and registration commit already detect that.
- **The real risk is behavioural: running something else and misreporting it.** The six historical deviations HSD-1 to HSD-6 were of this kind (`A1-SCOPE-DEVIATION-BATCH-EXECUTION.md`).
- **G3 does not address that risk.** Its rulesets cannot tell an agent from the owner, so agents are held back by "a rule" in either case (G3 §9.1; D1 report §8.3).
- **The damage.** No capital is exposed. The worst case is a credibility question about one simulation, and a byte comparison against the stored hash settles it.

**What it costs:**

| Cost                                                                                                                          | Source                   |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| A GitHub Team organization and a repository transfer                                                                          | B1 failed; D7            |
| Cannot run from this cloud environment, because of its proxy                                                                  | G3 §4.1.1, lines 368-374 |
| An atomicity test needing two or more client machines on different networks, NTP within 50 ms and at least 200 counted trials | plan §3                  |
| A human C programmer as oracle author, and a human expert reviewer                                                            | plan §4, §5              |
| A failed push or crash permanently burns a registration                                                                       | G3 §2.3                  |
| Five revisions, about 250 findings, and 7 implementation commits still to come                                                | STATUS sessions 15 to 22 |

**What it concedes it does not give** (G3 §4.1.9, §9.5):

- availability;
- protection from the administrator;
- protection from edited code or old builds;
- protection from a compromised trust store;
- protection from a replaced repository.

**A simpler mechanism that gives more.** No document evaluated one. The database was ruled out by R-A1's scope ("Files only; no PostgreSQL"), not by analysis; the remote was chosen because "no new service is needed" (`G3-REV2-DECISION-REVIEW.md:83`). The alternative:

- **An execution service that alone holds write access** to a `run_attempts` table in PostgreSQL.
- **The attempt row is written before the first draw,** with a unique constraint on (registration, counted attempt).
- **Every attempt is recorded,** failures included.
- **Results are content-addressed and hashed** in append-only tables, using the existing `enforce_append_only()`.
- **A daily hash chain is anchored** by a commit to git.

What it gives:

- at-most-once counted execution;
- full disclosure of attempts;
- tamper evidence;
- **technical separation** from agent runtimes, which by the locked rule never hold database credentials. That is the one thing G3 cannot give on GitHub.

**Is G3 needed before meaningful Environment A operation? No.**

- **It guards a property, at most one execution,** that does not matter for deterministic, capital-free simulation once re-execution is compared.
- **It cannot be enforced** on the current plan.
- **Its remaining value can be had in the platform,** where autonomy needs execution control anyway.

The two completed registrations stay completed, and their outcomes stand.

## 4. What actually prevents a working model

| Type                        | Blocker                                                                                                                                            | Blocks                                        | Resolution                                                 | Who                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------- | --------------------------------- |
| Technical                   | No agent, strategy, experiment, run or evaluation tables or services (A1, A3)                                                                      | everything                                    | build M1 to M3                                             | implementation, once authorised   |
| Technical                   | No strategy interface over data; no cost model (A2)                                                                                                | economic evidence                             | M5                                                         | implementation; data source (V10) |
| Technical                   | No cohort procedures in the TypeScript engine (e-LOND, e-BH); the Python ones are frozen                                                           | qualification across a population             | port them in M3                                            | implementation                    |
| Architectural               | Execution control in GitHub (A4)                                                                                                                   | registered execution                          | move it into the platform (§3.5)                           | the owner, V2 and V3              |
| Architectural               | Research barred from the database (E6)                                                                                                             | an evidence store; scale                      | V6                                                         | the owner                         |
| Architectural               | One human role (A6)                                                                                                                                | independent authorization; scale of decisions | add roles: supervisor, verifier, agent principal           | the owner, V12                    |
| Governance                  | No re-run; replay prohibited; per-run authorization (E1, E2, E3)                                                                                   | autonomy; reproduction                        | mandates; counted attempts (V4, V5)                        | the owner                         |
| Governance                  | Per-step Level 2 authorizations; statistician first; first FAIL final (E7)                                                                         | the cohort port                               | engineering acceptance in M3 (V11)                         | the owner                         |
| Governance                  | R-A1's prohibitions remain the operating boundary: no cohorts, no e-LOND, no PostgreSQL, no generations, no real data (`docs/STATUS.md:1894-1906`) | everything beyond one agent                   | replace them with the first mandate (V5)                   | the owner                         |
| Repository and GitHub       | GitHub Free cannot enforce private-repository rulesets                                                                                             | G3 only                                       | moot if G3 is suspended                                    | the owner                         |
| Repository and GitHub       | `main` holds only the upload; no CI                                                                                                                | reliable integration                          | merge, and add CI (P0-011) (V14)                           | the owner (merge); implementation |
| Repository and GitHub       | No hosting or database credentials (`docs/STATUS.md:80-82`)                                                                                        | deployment (P0-010) only                      | not on the critical path for local research (V7)           | the owner                         |
| Design decisions            | D-02, the evidence standard, and D-05, the loss bound, are open; 15 of 17 EAE decisions are open                                                   | a defensible qualification gate               | decide within the first mandate, with R5, R6 and R10 (V13) | the owner                         |
| Design decisions            | Environments B and C are not defined in the repository; they live in Claude Docs                                                                   | the promotion path                            | define A, B and C in the repository (§5.5, V12)            | the owner                         |
| Procedural (need not block) | STATUS ceremony; agent review loops; fresh-clone gates by hand; the E8 report; G3 D7 to D10; the P0-013 rounds                                     | nothing essential                             | stop, archive, or replace with CI (V9, V14, V15)           | the owner                         |

**The five that matter most:**

1. there is no agent and run domain;
2. "no re-run" and per-run authorization;
3. execution control placed in GitHub;
4. research barred from the database;
5. the evaluator's low power, together with the absence of economic realism.

The first four are cheap to remove. The fifth is the real research problem, and it deserves the attention G3 has had.

## 5. Recommended minimum viable architecture

### 5.1 Principles

1. **The platform, not git or GitHub, owns execution state.** PostgreSQL is the system of record (`docs/ARCHITECTURE.md` §9), and GitHub stays source control.
2. **Deterministic by construction.** A run is a pure function of (strategy version, environment version, data snapshot, seed, engine version). Re-execution is verification, and is always allowed.
3. **Every attempt is recorded.** Nothing runs off the record.
4. **Autonomy inside envelopes.** The owner approves a mandate, and the system acts within it without asking. Anything outside it is refused and logged.
5. **Exploratory work is open; confirmatory claims are disciplined.** Exploratory runs are unlimited within budget. A confirmatory claim must be pre-registered in its mandate before its holdout data is reachable, has one counted attempt, and counts every hypothesis the mandate has tested.
6. **Humans decide transitions, not operations.**
7. **No path to money from research.** The boundary is enforced by dependency rules and tests.
8. **Build vertical slices, not horizontal phases.** Build one working loop end to end, then deepen it.

### 5.2 Components

```text
Supervisor (and later a second human: verifier)
      |
Command Centre ---- API (Fastify, existing) ---- Auth (existing; + roles, agent principals)
                      |
   +------------------+----------------------------------------------+
   |           Control plane (modular monolith, PostgreSQL)           |
   |  Agent registry   Strategy registry   Mandates & budgets         |
   |  Experiment & run service (attempt ledger)   Evaluation service  |
   |  Lifecycle & succession   Evidence store (append-only)   Audit   |
   +------------------+----------------------------------------------+
                      |  job queue (PostgreSQL, SKIP LOCKED)
                Research workers (stateless; no DB credentials;
                 receive a job spec, return a result via the API contract)
                      |
          Environments: synthetic (existing engine) | historical backtest (new)
```

| Component                  | Responsibility                                                                                                                                                                                                                                          | Built from                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Agent registry             | Immutable identity; strategy version; parents and generation; mandate; lifecycle (`proposed`, `active`, `qualified`, `retired` with a reason; `retired` is terminal); events append-only                                                                | P1-001, P1-002, P1-003, P1-005, trimmed                |
| Strategy registry          | Immutable strategy versions: a content hash of code and parameters, the author (human, system or agent), and parent versions                                                                                                                            | new                                                    |
| Environments               | A `ResearchEnvironment` interface. **Synthetic:** today's engine, for calibrating the evaluator with known types. **Historical backtest:** strategies act on content-addressed data snapshots, under a declared cost model, with no network during runs | engine kept; backtest new (M5)                         |
| Experiment and run service | Experiments (design, mandate, optional pre-registration hash); runs; attempt rows written before execution; results summarised and hashed; full records as artifacts                                                                                    | new; it replaces Part E's file ledger                  |
| Job queue and workers      | A queue in PostgreSQL, with workers pulling jobs; concurrency and budgets enforced from the mandate; idempotent retries                                                                                                                                 | new (an `apps/worker` process)                         |
| Evaluation service         | Deterministic, model-free, versioned rules: risk-adjusted metrics, e-processes, cohort procedures (e-LOND or e-BH as decided under D-02), benchmark arms, holdout handling. Writes `evaluations` append-only                                            | the engine's e-process; the cohort layer ported (L2-1) |
| Lifecycle and succession   | Inside a mandate: qualify, retire (loss budget, FAILED, staleness), and create successors from qualified parents with declared variation operators. Lineage recorded; caps on population and generations                                                | new                                                    |
| Mandates and budgets       | The owner-approved envelope (§5.4); a non-monetary budget ledger (agent-days, runs, agents); pause and kill outside workers                                                                                                                             | new; reuses the API's access rules                     |
| Evidence store and audit   | Append-only tables with `enforce_append_only()`; content-addressed artifacts; a daily hash-chain anchor committed to git; audit records of every human and system action                                                                                | the existing guard; P0-009                             |
| Command centre             | Population, experiments, evaluations, lineage, mandates and an approvals inbox, all from the database                                                                                                                                                   | existing views, re-pointed                             |

### 5.3 Core data model (first cut)

| Table                          | Purpose                                                                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `agents`                       | id (immutable), slug, generation, `parent_agent_ids`, `strategy_version_id`, `mandate_id`, status, timestamps     |
| `agent_events`                 | the lifecycle, append-only                                                                                        |
| `strategy_versions`            | `content_hash`, `code_ref` (commit and path), `params`, `author_kind`, `parent_version_ids`                       |
| `mandates`, `mandate_versions` | envelope fields (§5.4), `approved_by`, `approved_at`, status. Immutable once approved                             |
| `data_snapshots`               | source, `content_hash`, range, licence, `imported_by` (M5)                                                        |
| `experiments`                  | mandate, design, kind (exploratory or confirmatory), `prereg_hash`                                                |
| `runs`                         | experiment, agent, environment version, snapshot, seed, engine commit                                             |
| `run_attempts`                 | run, attempt number, counted, status, start and end, worker. Unique counted attempt per confirmatory registration |
| `run_results`                  | summary metrics, `result_hash`, `artifact_uri`                                                                    |
| `evaluations`                  | rule version, inputs, verdicts. Append-only                                                                       |
| `budget_entries`               | consumption against the mandate. Append-only                                                                      |
| `approvals`                    | promotions and mandate approvals: who, what, when, evidence package hash                                          |
| `audit_records`                | every action (P0-009)                                                                                             |

### 5.4 Governance: what is autonomous and what is gated

**A mandate states:**

- objective and hypothesis family;
- the environments and data snapshots allowed;
- the strategy families and variation operators allowed;
- caps on population and generations;
- compute and run budgets;
- the evaluation protocol version: metrics, gate procedure, α, holdout rules;
- any confirmatory registrations;
- its duration.

| Action                                                                                                                            | Decided by                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create agents from allowed templates or operators; run experiments; evaluate; qualify; retire; create successors; record evidence | **the system, inside an active mandate.** No human                                                                                                                |
| Re-execute any run to verify it                                                                                                   | the system or anyone, at any time. Recorded as verification                                                                                                       |
| Exceed a budget or cap; use another environment, data source or operator; change the protocol                                     | **refused.** It needs a new mandate version                                                                                                                       |
| Approve or amend a mandate                                                                                                        | the supervisor                                                                                                                                                    |
| Pause or kill a mandate, or everything                                                                                            | the supervisor, or automatic triggers (budget, error rate). Never an agent                                                                                        |
| Promote an agent's strategy from A (simulation or backtest) to B (paper or shadow, live data, no capital)                         | the supervisor, on a generated evidence package                                                                                                                   |
| Anything touching capital (C)                                                                                                     | **out of scope for this plan.** Later: two distinct humans, including a verifier who is not the proposer; a statistician's review; a third-review-gate equivalent |
| Grant or change authority (roles, agent principals, data access)                                                                  | the supervisor                                                                                                                                                    |
| LLM agents (later)                                                                                                                | propose strategy versions, experiments or draft mandates through the API as scoped principals. They never execute, approve or hold database credentials           |

### 5.5 Environments and promotion

This is **proposed for the repository.** The EAE Architecture Proposal in Claude Docs may define environments B and C differently; the owner reconciles the two (V12).

| Environment | What it is                                                                      | Capital | Entry                                                                                        |
| ----------- | ------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| A           | Simulation and historical backtest. Deterministic and offline                   | none    | a mandate                                                                                    |
| B           | Paper or shadow operation on live data. Decisions are recorded and not executed | none    | promotion by the supervisor, on evidence from A, with a pre-registered holdout               |
| C           | Real capital                                                                    | real    | not in this plan. It needs its own authorization, two humans and an independent verification |

### 5.6 How the required properties are kept

| Required property                        | Mechanism                                                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Independent agent identities             | an immutable agent id; identity from authentication, never from content; lineage links, not shared state                               |
| Strategy provenance and reproducibility  | content-hashed strategy versions; run specifications pinned to commit, snapshot and seed; re-execution checks                          |
| Evidence integrity                       | append-only tables enforced by trigger; result hashes; a daily anchor in git; every attempt recorded; one counted confirmatory attempt |
| Governed resource allocation             | mandates with budgets and caps enforced by the run service; a budget ledger                                                            |
| Risk-adjusted evaluation                 | versioned, deterministic evaluation rules: costs, drawdown, e-processes, cohort control, benchmarks, holdout                           |
| Separation of research from capital      | no code path from research modules to wallets (a boundary rule and test); environment C absent                                         |
| Independent authorization of transitions | mandate and promotion approvals by humans, recorded in `approvals`; a second human role before C                                       |

### 5.7 Kept, deferred, retired

- **Kept:** authentication; the API; contracts; logging; configuration; database tooling; boundaries; the command centre and its research views; the engine kernel; run-record provenance; the frozen bundle; pre-registration discipline; the test-tier split; the seed cap; the R1/R2 results and the decision-support documents.
- **Deferred:**
  - P0-013 opportunity discovery and its reference model;
  - the double-entry money ledger and wallet adapters, until money or real costs enter;
  - external runtimes, the tool gateway and the constitution, until LLM agents act;
  - the outbox, until there is a consumer;
  - cloud deployment and backup, before any shared or remote operation.
- **Retired** (subject to V2, V4 and V5):
  - the G3 lock design;
  - the replay prohibition;
  - per-run authorization;
  - the file ledger as the system of record. It remains as history.

## 6. Prioritised roadmap

Each milestone ends with a demonstration of operation, not a document.

- **Sizes are indicative,** in working sessions of the kind recorded in STATUS: Phase 0's P0-001 to P0-007 took about six sessions.
- **They assume** the §8 decisions are taken early, one independent review per milestone, and CI as the routine gate.

| #   | Milestone                        | Scope                                                                                                                                                                | Exit demonstration                                                                                                                                | Needs                        | Size |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ---- |
| M0  | Reset                            | Record the §8 decisions. Merge to `main`. CI running `pnpm check` (P0-011). Audit records (P0-009). Minimal observability (P0-008). Archive G3 and P0-013 as history | CI green on `main`; every action of the API writes an audit record                                                                                | V1, V7, V14                  | 1–2  |
| M1  | Agents and strategies            | Agent and strategy registries; the lifecycle machine; API and command-centre views on real data; agent events append-only                                            | create 1,000 agents from a template through the API; list, filter and inspect them; illegal transitions refused; state survives restarts          | V6, V8                       | 2–3  |
| M2  | Runs at scale                    | Experiments, runs, the attempt ledger, the queue, a worker process running today's engine, persisted results, re-execution checks                                    | an experiment of 200 agents × 400 runs × 756 days (60.5M agent-days) runs unattended; every run recorded; 100 random re-executions byte-identical | V3, V4                       | 2–3  |
| M3  | Evaluation and the cohort layer  | Port R1's cohort procedures; the evaluation service; automatic qualification and retirement; cell 12 reproduced as the port's acceptance test                        | the cohort results agree with the frozen R1 under a pre-declared rule; every evaluation can be recomputed from the records                        | V11                          | 2–3  |
| M4  | Mandates and the autonomous loop | Mandates, budgets, refusals, pause and kill; succession by declared operators; lineage                                                                               | a mandate runs at least 10 generations unattended; the only human acts are approval and close; every out-of-envelope action is refused            | V5                           | 2–3  |
| M5  | Economic realism                 | The strategy interface over historical data snapshots; a cost model; holdouts enforced by the system; benchmark arms (passive, conventional); break-even (R10)       | at least one strategy family evaluated net of costs, against benchmarks, on a locked holdout                                                      | V10, V13                     | 3–5  |
| M6  | The promotion path               | Evidence packages; the verifier role; promotion from A to B; the paper or shadow environment, with live data and no capital                                          | one strategy promoted to paper by a recorded human decision, and tracked there                                                                    | V12; network access approved | 3–5  |

**The research track runs alongside, from M3 onwards, inside the first mandates:**

- R5, failure and decay detection;
- R6, economic look-alikes;
- R10, break-even;
- the D-02 evidence standard, chosen from measured power and FDR.

This is the scientific critical path: without a gate that can find skill, the loop runs but selects mostly noise.

**Indicative total:** about 15 to 24 sessions to M6. Capital remains outside the plan.

**Stop doing:**

- G3 revisions and evidence reports;
- P0-013 rounds;
- agent review loops without a bound;
- per-run authorizations;
- STATUS entries longer than the work they record.

## 7. Operational acceptance criteria

The system is operational when it demonstrably does the following. It is measured on the running system; documentation, tests or procedures do not count towards it.

| ID    | Capability           | Criterion                                                                                                                                                                                                          | Demonstrated by                                      |
| ----- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| AC-1  | Population           | At least 1,000 agents exist, each with an immutable id, a strategy version hash, a parent link or none, and a full lifecycle history                                                                               | API queries; a sample audit                          |
| AC-2  | Scale                | 60.5M agent-days (200 × 400 × 756) complete unattended in at most 30 minutes on one 4-core machine, every run persisted. Adding workers increases throughput roughly linearly, up to 4 workers                     | timed run log                                        |
| AC-3  | Autonomy             | One mandate completes at least 10 generations of qualify, retire and spawn over at least 24 hours with **zero** human actions between approval and close                                                           | the audit log: human actions counted                 |
| AC-4  | Envelope enforcement | 100% of attempted out-of-envelope actions refused and logged: budget overrun, disallowed operator or data, promotion, protocol change                                                                              | refusal tests, and an injected attempt in a live run |
| AC-5  | Control              | Pause stops new work within 10 seconds, and in-flight work within 60. Resume is only by the supervisor                                                                                                             | timed drill                                          |
| AC-6  | Reproducibility      | 100 runs drawn at random, plus every qualified agent's runs, re-execute to byte-identical result hashes, 100%. Every evaluation recomputes identically from stored inputs and its rule version                     | verification job report                              |
| AC-7  | Evidence integrity   | `UPDATE` and `DELETE` on evidence tables are refused. Every result carries commit, specification hash, snapshot hash, seed and engine version. A daily anchor is committed to git. A tampered artifact is detected | integrity tests; anchor history                      |
| AC-8  | Attempt disclosure   | Every execution attempt is recorded, failures and verifications included. A confirmatory registration has exactly one counted attempt                                                                              | constraint test; attempt report                      |
| AC-9  | Evaluator validity   | On the synthetic environment, the declared gate's false-qualification proportion and power are measured over at least 400 runs and reported with Monte Carlo error. The FDR target declared in the mandate is met  | calibration report generated by the system           |
| AC-10 | Economic realism     | At least one strategy family is evaluated on historical data net of a declared cost model, against a passive benchmark. The holdout is unreachable until the protocol allows. Break-even is reported               | evaluation records                                   |
| AC-11 | Retirement           | A retired agent keeps its strategy version, evidence and reason. `retired` is terminal, and retired strategies remain queryable                                                                                    | API; a test of the terminal state                    |
| AC-12 | Succession           | Successors created by declared operators link to their parents. Each is evaluated afresh on new seeds or a new holdout; a parent's qualification confers nothing                                                   | lineage queries; evaluation records                  |
| AC-13 | Separation           | No dependency path from research modules to any wallet or capital code. Promotion to B needs a recorded supervisor decision. Environment C does not exist                                                          | boundary test; approvals table                       |
| AC-14 | Human workload       | Human approvals per 10,000 agent-runs inside a mandate: **0**. Human decisions for the whole M4 demonstration: at most 3                                                                                           | audit log                                            |
| AC-15 | Visibility           | The command centre shows the live population, experiment progress, evaluations, lineage and budget use, all from the database. The mock is removed from those views                                                | walkthrough                                          |
| AC-16 | Resilience           | When workers and the API are killed mid-experiment and restarted, the experiment resumes, with no duplicate counted attempt and no lost result                                                                     | chaos drill                                          |
| AC-17 | Engineering          | CI runs `pnpm check` on every push to `main`. `main` holds all accepted work                                                                                                                                       | CI history                                           |

**What the system will be able to do at M4**, stated plainly:

- an owner approves one mandate;
- the platform then creates a population of identified agents, runs millions of agent-days of experiments, evaluates them with declared rules, retires failures with their evidence intact, and breeds successors from qualified strategies;
- it repeats this for ten generations, alone;
- every result can be re-executed and checked;
- no step touches capital.

**At M5 and M6,** the evaluation is net of costs on real historical data, and the best strategy can be promoted to paper operation by a recorded human decision.

## 8. Decisions requiring the owner's explicit approval

None is assumed. "Modifies" names the earlier decision each would change.

| #   | Decision                                                                                                                                                                                                                      | Recommendation | Modifies                                                                                                        | If not decided                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| V1  | Adopt "viable with changes" and this minimum viable architecture as the plan of record, with `docs/IMPLEMENTATION_PLAN.md` amended to a research-ecosystem track                                                              | adopt          | `IMPLEMENTATION_PLAN.md` ordering                                                                               | work stays on governance                                                      |
| V2  | Suspend the G3 track: O1 stays withheld, D7 to D10 are closed unexercised, and B4, the human oracle, and B6, the human review, are dropped as blockers. Keep the seed cap; drop O9's ban                                      | adopt          | G3 revisions 1–5; D1 to D6 as applied to G3                                                                     | registered execution waits for a GitHub organization and three outside people |
| V3  | Execution integrity in the platform: a database attempt ledger, content-hashed results, append-only evidence and git anchors (§3.5)                                                                                           | adopt          | G3's design premise (AM-1, AM-2)                                                                                | no scalable execution control                                                 |
| V4  | Allow deterministic re-execution of any run, completed registrations included, as verification, never as a counted attempt                                                                                                    | adopt          | `CLAUDE.md:39` ("never runs again"); the supervisor's ruling of session 15                                      | reproduction by recomputation stays impossible                                |
| V5  | Research mandates: execution inside an approved envelope needs no per-run authorization, and research-tier tests run under a mandate or in CI                                                                                 | adopt          | `CLAUDE.md:39` and `:57`; the practice of per-step authorization; R-A1's prohibitions as the operating boundary | no autonomy                                                                   |
| V6  | Research persistence in PostgreSQL. The engine stays pure; a research service module may use the database. Replace the rule `research-never-reaches-the-database` accordingly                                                 | adopt          | `.dependency-cruiser.mjs:93`; R-A1's "no PostgreSQL"                                                            | no evidence store; scale impossible                                           |
| V7  | Let the trimmed Phase 1 start after P0-008, P0-009 and P0-011, before P0-010 and P0-012, which are deployment and backup. Both stay required before any shared or remote operation                                            | adopt          | the phase rule (`docs/STATUS.md:53`)                                                                            | the agent core waits on credentials                                           |
| V8  | The agent definition: first, a strategy-bearing research agent with identity, lineage and a mandate. LLM agents come later, as proposers only                                                                                 | adopt          | Phase 1's scope (constitution and runtime adapters deferred)                                                    | the scope stays ambiguous                                                     |
| V9  | Park P0-013 and its reference model as archived design. No further rounds                                                                                                                                                     | adopt          | the supervisor's P0-013 assignment                                                                              | effort continues on Phase 7 governance                                        |
| V10 | Authorise offline historical market data snapshots for Environment A backtests, choose the source, and check its licence                                                                                                      | decide         | R-A1's ban on real data                                                                                         | no economic evidence                                                          |
| V11 | Reframe Level 2 and cell 12 as the cohort port's engineering acceptance test (M3), under one milestone authorization. The statistician's review and "the first FAIL is final" apply to confirmatory claims at promotion gates | adopt          | the session 14 decisions; G2's ladder                                                                           | the cohort port waits on 6 or more authorizations and an outside statistician |
| V12 | Define environments A, B and C in the repository, and their approvers. Create a second human role, a verifier, before anything approaches C. Capital stays out of scope                                                       | decide         | reconciliation with the EAE Proposal's stages and third-review gate                                             | the promotion path stays undefined                                            |
| V13 | Research priorities inside the first mandates: R5, R6, R10, and the D-02 evidence standard                                                                                                                                    | adopt          | R-A1's ban on R3 to R10                                                                                         | the loop may select noise                                                     |
| V14 | Process: merge to `main`; CI as the routine gate; one independent review per milestone, triaged by severity; STATUS reduced to a short current state plus one entry per milestone                                             | adopt          | the current ceremony                                                                                            | process cost continues                                                        |
| V15 | Keep the G3 documents, the D1 report and the uncommitted E8 draft as history. Commit the E8 draft as is, or discard it                                                                                                        | decide         | —                                                                                                               | an untracked file lingers                                                     |

**What would not change under these recommendations:**

- **The locked decisions,** and the safety constraints S1 to S10.
- **The two completed registrations.** They stay completed, and their outcomes stand.
- **The frozen bundle,** which stays untouched.
- **Capital,** which stays out of scope.

## 9. Method and limits

**Sources.** Four read-only passes, then direct checks. The figures and statements checked against the files for this report:

- the engine's agent model (`agent.ts:28-38`, `:137-156`);
- the validation's duration (`validation-a3.md:3`);
- the three tables and the unused append-only guard;
- `CLAUDE.md:39` and `:57`, and that line 39's rule entered in `94170ad` on 2026-11-25;
- the dependency rules (`.dependency-cruiser.mjs:49`, `:93`);
- the R-A1 prohibitions (`docs/STATUS.md:1894-1906`) and the session 14 decisions (`:2185-2189`);
- the power and admission figures (`NEXT_DECISION_PACKAGE.md:36-44`; `rev35.md:46-56`, `:208-212`, `:338-342`);
- the per-day storage estimate (`G1-GOVERNANCE-REPORT.md:161`);
- G3's container refusal (`G3-REGISTERED-REPLAY-PROPOSAL.md:368-374`) and its reason for using the remote (`G3-REV2-DECISION-REVIEW.md:83`);
- the reference model's final status (`RESULTS.md:698` on `ea890c6`);
- `origin/main` holding 2 commits;
- `docs/STATUS.md:4` and `:53`.

**Not checked line by line.** The counts of sessions, commits and words by category, and the line totals of the reference model, are the history and design passes' figures. They are spot-checked, not recounted.

**Not read for this review:**

- the working Claude Docs, among them the EAE Architecture Proposal (`claude.ai/artifact/8C1wuiveJd7VxsdkMRsGDi`), which may define environments B and C, the stages and the third-review gate;
- the "R5 exclusion", which STATUS cites and the repository does not define.

**Not done:** no file was changed except this one; nothing was run, committed or pushed; no GitHub setting was touched.
