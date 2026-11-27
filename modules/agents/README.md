# @ecosystem/agents

The agent and strategy registry (M1; `docs/DECISIONS.md`, V8): strategy-bearing research agents in Environment A.

## Concepts

- **Strategy:** a named family of versions (`strategies`).
- **Strategy version:** an immutable definition with its content hash (`strategy_versions`). The hash is the SHA-256 of the definition's canonical JSON (`canonicalJson`: keys sorted at every level, no insignificant whitespace). A definition is registered once: the same content under any key order has the same hash, and it is unique. Each version after the first names the version it derives from.
- **Strategy kinds** are listed in `@ecosystem/contracts` (`STRATEGY_KINDS`), each with whether an executor exists:
  - `synthetic-return-v1` is a calibration fixture from R1's population model, which the research engine can run;
  - `moving-average-crossover-v1` consumes a daily close-price series and makes decisions. It has no executor yet; one is planned with M5's offline data (V10).
- **Agent:** an immutable identity that holds exactly one strategy version, and may descend from a parent (`agents`).
  - **Its identity:** id, registry ordinal, slug, strategy version, parent, generation, creator and creation time.
  - **Its generation** is its parent's plus one.
  - **A new strategy means a successor agent,** never a changed one.
- **Lifecycle** (`AGENT_TRANSITIONS` in the contracts; `lifecycle.ts`):
  - **The states:** `proposed`, `rejected`, `registered`, `researching`, `suspended` and `retired`. Rejected and retired are terminal.
  - **`resume`** returns an agent to the status it was suspended from.
  - **Every step** is an append-only event (`agent_lifecycle_events`) and an audit record, written in the same transaction as the change.

## Functions

| Function                                    | Does                                                                                               |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `createStrategy`, `createStrategyVersion`   | register a strategy with version 1, or the next version, and audit it                              |
| `listStrategies`, `getStrategy`             | read strategies with their versions and agent counts                                               |
| `createAgent`, `createAgentBatch`           | create one agent, or up to 1,000 in one all-or-nothing transaction, each with its creation event   |
| `listAgents`, `getAgent`, `registrySummary` | registry order with filters and keyset paging; one agent with lineage and lifecycle; counts        |
| `transitionAgent`                           | apply a transition under a row lock. An illegal one is audited as refused and raised as a conflict |

Refusals are `AgentRegistryError` with a kind:

- `not-found`: the named resource does not exist;
- `invalid`: a reference in the request does not exist;
- `conflict`: a taken slug, a duplicate definition, a forbidden transition or an ineligible parent.

The API maps them to 404, 400 and 409.

## Guarantees the database enforces as well (migrations `0004`, `0005`)

- Strategies, strategy versions and lifecycle events cannot be updated, deleted or truncated (SQLSTATE `23001`).
- An agent's identity columns cannot change, and a rejected or retired agent's status cannot change (`23001`).
- Agents cannot be deleted or truncated (`23001`).
- An agent's generation is its parent's plus one, and a proposed or rejected agent cannot be a parent (`23514`).
- Check constraints keep slugs, names, statuses, kinds, hashes and retirement data well formed.

## What it does not do

It runs nothing. Executing strategies is M2, evaluation M3, and mandates and autonomous succession M4. Agents are not principals: only supervisors use the registry, through the API.
