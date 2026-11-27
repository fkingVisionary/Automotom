# Decisions of record

The owner's architectural decisions since the reset of 2026-11-27, and their status. The basis is `research/ARCHITECTURAL-VIABILITY-REVIEW.md`, whose findings the owner accepted: **viable with changes**.

Earlier decisions are recorded in `docs/archive/STATUS-2026-11-10-to-2026-11-27.md`. They stand unless a decision below changes them, and the "Changes" column names each change.

## The decisions

| #   | Decision                                                                                                                                                              | Status (2026-11-27)   | Changes                                                                                | Where it takes effect                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| V1  | Adopt the minimum viable research ecosystem architecture as the plan of record                                                                                        | approved              | the ordering of `docs/IMPLEMENTATION_PLAN.md`                                          | `docs/IMPLEMENTATION_PLAN.md`, "Research ecosystem track"                                                            |
| V2  | Suspend G3. O1 stays withheld; D7 to D10 are closed unexercised; the G3 documents are kept as historical evidence                                                     | approved              | G3 revisions 1 to 5 and D1 to D6 as applied to G3                                      | `research/r-a1/closeout/README.md`                                                                                   |
| V3  | Execution integrity lives in the platform: a database-backed attempt ledger, content-hashed results, append-only evidence and git anchors                             | approved              | G3's premise (a lock at the canonical remote)                                          | M2. M1 already uses content hashes and append-only records                                                           |
| V4  | Deterministic re-execution for verification is permitted, completed registrations included. It never counts as a new confirmatory attempt, and never does so silently | approved              | `CLAUDE.md` line 39 ("never runs again"); the supervisor's replay ruling of session 15 | `CLAUDE.md`. In code with M2's attempt ledger; until then the code keeps refusing to re-run a completed registration |
| V5  | Research mandates. Ordinary research execution will run autonomously inside an explicitly approved envelope                                                           | approved              | per-run and per-step authorization, once mandates exist                                | M4. Until then the research tier and registered workloads keep needing the owner's explicit authorization            |
| V6  | Research persistence in PostgreSQL. The simulation engine stays pure                                                                                                  | approved              | R-A1's "no PostgreSQL persistence or new tables"                                       | M1 (`modules/agents`). The engine's purity rules and `research-never-reaches-the-database` stay                      |
| V7  | The trimmed Phase 1 may begin before cloud deployment and backup (P0-010, P0-012). Those stay prerequisites for shared or remote operation                            | approved              | the rule that Phase 1 waits for all of Phase 0                                         | `CLAUDE.md`; `docs/IMPLEMENTATION_PLAN.md`                                                                           |
| V8  | Strategy-bearing research agents first. LLM agents come later, as proposers, never as execution authorities                                                           | approved              | Phase 1's scope: constitutions and runtime adapters are deferred                       | M1                                                                                                                   |
| V9  | Park P0-013 and its reference model. No further review rounds                                                                                                         | approved              | the P0-013 assignment                                                                  | `docs/OPPORTUNITY_DISCOVERY.md`; `docs/ARCHITECTURE.md` §13; the reference-model branch is preserved unchanged       |
| V10 | Offline historical market data in Environment A, approved in principle. No dataset is chosen or ingested until its source and licensing are checked                   | approved in principle | R-A1's ban on real data, for offline snapshots only                                    | M5                                                                                                                   |
| V11 | The cohort port and the cell-12 reproduction are engineering acceptance work, not a confirmatory research authorization                                               | approved              | the session 14 decisions and G2's Level 2 ladder, for the port                         | M3                                                                                                                   |
| V12 | The definitions of environments A, B and C and their approvers                                                                                                        | **unresolved**        | —                                                                                      | see "V12: reconciliation" below                                                                                      |
| V13 | Research priorities: R5, R6, R10 and the D-02 evidence standard                                                                                                       | approved              | R-A1's ban on R3 to R10                                                                | the research track, from M3                                                                                          |
| V14 | Merge accepted work to `main`; CI as the routine gate; one independent review per milestone instead of open-ended review cycles                                       | approved              | the review and verification ceremony                                                   | `.github/workflows/ci.yml`; `CLAUDE.md`                                                                              |
| V15 | Keep the historical G3 and D1 material. The uncommitted E8 report is neither committed nor discarded until its disposition is resolved                                | approved              | —                                                                                      | the E8 draft stays untracked                                                                                         |

**What does not change:**

- the locked decisions and the safety constraints of `CLAUDE.md`;
- the two completed registrations, which stay completed with their outcomes, and are not re-run or recomputed;
- the frozen bundle `research/frozen/`;
- the reference-model branch `ccr-65bf8c16-hm49n3-reference-model` (`ea890c6`);
- the isolation of Environment A from capital. No research qualification carries any authority or claim on capital.

## V12: reconciliation, for the owner's decision

The viability review proposed:

- **A:** simulation and historical backtests, offline, with no capital;
- **B:** paper or shadow operation on live data, with no capital;
- **C:** real capital.

The repository and the EAE Architecture Proposal (Claude Docs, `claude.ai/artifact/8C1wuiveJd7VxsdkMRsGDi`, revision 17) were compared.

**What exists:**

- **Environments A, B and C are not defined in the EAE Proposal.** The term comes from the owner's decision of 2026-11-24 (`docs/archive/STATUS-2026-11-10-to-2026-11-27.md`, session 7). That decision defines only A: "research only: simulated agents, no capital, and a research qualification carries no authority, eligibility or claim on capital". It says the third-review gate stays mandatory "for every step toward environments B and C".
- **The EAE Proposal has a roadmap of stages** (its section 11):
  - 0, specification review;
  - 1, an executable reference model;
  - 2, a minimal simulation;
  - 3, paper evaluation on real data, with no capital;
  - 4, the control plane in paper and testnet mode;
  - 5, a minimal real-capital pilot;
  - 6, controlled scaling.
- **It also has agent states:** PROPOSED, REJECTED, REGISTERED, INCUBATING (forward paper), AWAITING_CAPITAL, ACTIVE.PROVISIONAL, ACTIVE.ESTABLISHED and ACTIVE.PROBATION (live, with capital), SUSPENDED, WINDING_DOWN and RETIRED.

**A plausible mapping, not decided:**

| Environment | EAE stages                      | EAE agent states                                                                                       |
| ----------- | ------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A           | 2, with the research parts of 3 | PROPOSED, REJECTED, REGISTERED, SUSPENDED, RETIRED, plus M1's `researching` for research in simulation |
| B           | 3 and 4                         | INCUBATING, AWAITING_CAPITAL                                                                           |
| C           | 5 and 6                         | ACTIVE.PROVISIONAL, ACTIVE.ESTABLISHED, ACTIVE.PROBATION, WINDING_DOWN                                 |

**Two points need the owner:**

1. **Where historical data counts.** The EAE Proposal's stage 3 treats historical replay as "operational checks only (it is in-sample)", and forward paper trading as the true out-of-sample evidence. The viability review counted backtests on a locked holdout as evaluation evidence in A. Under the EAE reading, backtests in A can screen strategies and calibrate the evaluator, but evidence for promotion comes only from forward paper operation in B.
2. **Who approves.** The EAE Proposal requires a decider who is not the proposer and is outside the lineage (SOD-1, SOD-2). The viability review proposed the supervisor for promotion to B, and two people for C.

**What M1 does in the meantime.** It implements only the A-side states, named as in the EAE Proposal: `proposed`, `rejected`, `registered`, `suspended` and `retired`. It adds one Environment-A state, `researching`, so as not to borrow EAE's capital-bearing ACTIVE. No B or C state exists.
