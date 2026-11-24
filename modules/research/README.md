# @ecosystem/research

Environment A, the research ecosystem: the read model behind the command centre's research dashboard.

Environment A is research only. Its agents are simulated strategies whose true type is known, and it holds no capital. A research qualification carries no authority, eligibility or claim on capital, and nothing here moves toward environments B or C. The owner authorised environment A on these terms on 2026-11-24, ahead of the third-review gate, which stays mandatory for any step toward B and C.

## What it holds now

**Only a fixed mock data set.** No engine stands behind it: no evidence engine, qualification gate, lifecycle machine, market model or simulation. The executable engine needs its own authorization, which has not been given.

- `createMockResearchReadModel()` draws one mock experiment (`M-1`) from a seeded pseudo-random sequence and fixed scripts (`src/mock/world.ts`), then puts together the dashboard's answers (`src/mock/read-model.ts`). The same code always draws the same figures.
- Every answer carries `dataSet: { source: "mock", version: "mock-1" }`, and the command centre marks every view that shows it.
- The figures are illustrative. Shapes and outcomes are drawn, not measured, and none of them is a research result. The type mix of the agents drawn at day 0 is the one the Proposal proposes; everything else is invented for display.

`ResearchReadModel` (`src/read-model.ts`) has one method per API route. An engine would be another implementation of it, once authorized.

## Rules

- No database, network, model or capital code. The module depends on `@ecosystem/contracts` only.
- No clock and no unseeded randomness: drawing the data twice gives the same answers, and a test checks it.
- Every answer must fit within the command centre's response limit (64 KiB), and a test checks that too.

## Tests

`src/mock/read-model.test.ts` checks that the data set is the same every time, matches the contract exactly, is marked as mock, fits the client's limit and cannot be changed by readers. It also checks that the figures agree with each other: counts, history, evidence bands, changes per period, each agent's record and events, lineage, provenance and the admissions across runs.
