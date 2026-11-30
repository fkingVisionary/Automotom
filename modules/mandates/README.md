# @ecosystem/mandates

Research mandates and the autonomous research loop (M4). A mandate is the envelope inside which EAE researches on its own: an objective with exploration questions and held-out questions, a method space and a fixed baseline, the providers and their prices, population, generation and budget limits, evaluation thresholds and a validation level, a duration, and the actions reserved to the owner. Research only, in Environment A: nothing in a mandate grants trading, capital, wallets or promotion.

## The operating loop

Mandate → population → strategies → research → evidence → independent evaluation → lifecycle decision → further research.

1. **The owner registers and activates a mandate** (`pnpm mandate register`, `activate`, as the tables' owner). Its content is canonical JSON declared by its SHA-256; it never changes (a change is a new version that supersedes it). Activation starts its clock.
2. **The steward** (`stewardStep`, run by the scheduler every `SCHEDULER_STEWARD_SECONDS` as the API's login) reads the mandate's whole state from the database each step and takes the next ordinary actions:
   - creates the first generation: `population.initial` explorers with distinct strategies drawn from the method space (a seeded shuffle of the mandate's hash), each a new registry agent of a new or existing strategy version;
   - starts each member's research: the agent starts researching, its experiment (the mandate's questions for its phase, its strategy pinned) is created and executed;
   - requests every completed result's verification, which only another worker login can perform, and retries a unit a source failed (at most `MAX_ATTEMPTS_PER_UNIT`), flagging anything else for a person;
   - once a generation is settled, selects its eligible strategies, best mean precision first, for held-out validation (within the slots fixed in advance) and for variation;
   - creates a validator (a new agent of the selected strategy version) for each selection, and the baseline once;
   - creates the next generation whole: one-parameter variations of the strategies selected for variation, and fresh replacements of retired explorers, within `maxAgents` and `maxActive`;
   - ends the mandate when every member is decided (completed, or exhausted if its budget stalled work), and records it expired at its expiry.
3. **Workers** execute research units through the source adapter, every call reserved against the budget first (`modules/experiments/src/research.ts`).
4. **The evaluation service** (`pnpm evaluation serve`, an evaluation login) decides each member's research from its verified results; failing decisions retire the agent, keeping its record (`modules/evaluation/src/research.ts`).

A step is idempotent: everything it creates has a name its mandate and place determine (strategies `lit-<hash>`, agents `m-<hash>-e<n>`, experiments `research-<hash>-<ordinal>`), a generation's members are inserted in one transaction, and the next step finds what an interrupted one did. These names are the loop's alone: people cannot create a strategy, agent or experiment with them. Work stalled for a reason other than the budget waits for a person (a unit that failed or was interrupted too often, an agent a person stopped or suspended, a result a verification contradicted, a step the database or the registry refused): the loop records `attention-required`, never undoes what a person did, and does not end the mandate.

## What the database holds it to

Migrations 0016 and 0017, whatever this code does: only the owner registers, activates or resumes; members only while the mandate is in force, within its population, generation and slot limits, with methods of its space and no strategy twice (by definition); every provider call reserved within the budget by the attempt's own login; selections only of eligible strategies no verification contradicted, with the number of strategies explored recorded; research evaluations only by an evaluation login, recomputed, one final decision per member; none of these counted at repeatable read. See `docs/DATABASE_SCHEMA.md`, "Research mandates".

## Commands

`pnpm mandate hash|register|activate|resume|terminate|step|show` (`src/commands.ts`). A supervisor may pause or terminate a mandate through the API (`applyMandateAction`); nothing else.

`pnpm mandate forward-preflight --name <name> --registration <file.json>` (`src/preflight.ts`, V19) checks, before a hypothesis mandate's forward window is scored and at any time before, that what would be scored is what was registered: the committed registration file against its own document hash and the ledger's forward-registration batch; the mandate's identity and content hash; the evidence chain and every committed anchor (one from the registration's day or later); the procurement v1 functions and triggers against the Phase B baseline (`@ecosystem/hypotheses`, `protected.ts`: as 0019 and 0020 left them, or as 0019 alone left them); the migrations (applied or pending, never diverged); and that nothing forward was read or decided before the window closed. It reports when scoring may begin (the day after the last window closes; for an extended prediction, the day after its extension closes) and refuses it before then. It reads in one read-only transaction, never fetches a source, never steps a mandate and never writes; it exits 1 unless every check passes. Without a reachable ledger it still checks the file and the dates, and points to the fallback in `docs/BACKUP_AND_RESTORE.md`. For Phase B:

```sh
DATABASE_URL=<a login that may read the ledger> pnpm mandate forward-preflight \
  --name eae-procurement-competition-v1 --registration research/m5/forward-registration.json
```
