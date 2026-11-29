# @ecosystem/hypotheses

Hypothesis research on structured data (M5; `docs/M5_SPECIFICATION.md`). The unit of research is a hypothesis: a typed, falsifiable claim about EU public procurement (thin competition, or a price premium, in one to eight cells of CPV group × buyer country × procedure class). Agents propose claims; deterministic tests check them on data they were not fitted to; other agents try to refute them; the survivors must predict records published after they were registered. Research only, in Environment A: nothing here grants trading, capital, bidding or promotion, and no decision or label means a commercial opportunity.

## The stages

A hypothesis mandate (`kind: "hypothesis-research-v1"`, `packages/contracts/src/hypotheses.ts`) is registered and activated by the owner, as an M4 mandate is; activating it claims its confirmation window for good. Then the steward (`hypothesisStewardStep`, the API's login, run by the M4 steward for mandates of this kind) and the evaluation login (`hypothesisEvaluationPass`, run by `pnpm evaluation serve`) take turns, each reading the whole state from the database:

1. **Members.** One collector (reads the mandate's slice of TED), one challenger per declared challenge kind, and one first-generation proposer per declared generator (scanner, literature-informed, model-assisted).
2. **Exploration.** The collector reads every day of the exploration window (TED's search API, through the recording gateway); the XML challenger reads a sample of daily packages. Each proposer runs once on exploration data alone. The steward registers each verified run's claims (`registerProposals`): by the canonical claim's hash, linked if already registered, within H. Every claim is screened once on the exploration window and, if it shows an effect, challenged by every declared kind.
3. **Refinement.** Once the first generation is explored and every upheld refutation is recorded, refinement proposers (pool, neighbours) vary each first-generation proposer whose claims survived, shown exactly the first generation's exploration results.
4. **Freeze.** When exploration is complete (`explorationOf`), the evaluation login nominates by the mandate's rule (the N best exploration lower bounds per family, not refuted) and freezes the nominations, in one transaction.
5. **Confirmation.** The collector reads the confirmation window (only now), tests every nominated claim once, and runs the placebo copies. The evaluation login records the one confirmatory batch: Benjamini-Hochberg at q within each family over every nominated claim, calibrated by the placebo copies; an uncalibrated batch confirms nothing and leaves every claim incomplete.
6. **Challenge and power.** Every confirmed claim is challenged by every declared kind (the XML re-derivation among them) and its forward power checked. The evaluation login records upheld refutations, then the forward registration: the K testable claims with the smallest confirmatory p-values, each with its minimum count, expected count, design effect, level, window and extension fixed; the rest are confirmed, not forward-testable.
7. **Forward.** Only once the window has closed, the collector reads it, and counts eligible lots without reading an outcome; the evaluation login extends, once, each prediction short of its minimum; after the extension closes, every prediction is scored once (Holm, incomplete ones at p = 1), and the mandate ends.

## What the database holds it to

Migration 0019, whatever this code does: the one testing budget (H, N per family, one batch, K, a confirmation window no other mandate may overlap); the information each role may read; registration by hash from counted, verified proposals before any test; every decision by an evaluation login, one way, from held results, recomputed (the nomination rule, Benjamini-Hochberg and the placebo calibration, the power check and its minimum, Holm's scoring). See `docs/DATABASE_SCHEMA.md`, "Hypothesis research".

## Modules

- `documents.ts`: the decision documents, computed exactly as the database recomputes them (pure).
- `registry.ts`: registering a generator's claims.
- `decisions.ts`: the evaluation login's decisions and batches.
- `steward.ts`: the steward's stages; `evaluator.ts`: the evaluation login's pass.
- `held.ts`: reading held results (counted, matched by another login, contradicted by none).
- `read.ts`: the read models behind the command centre's register (`hypothesisRegister`, `hypothesisDetail`): held tests only, decisions with their documents, and the dossier of a thin-competition claim once its power check holds. The dossier keeps the three claims of 5.3 apart: thin competition and the premium each as it stands (a pending batch or forward window reads as pending, never as an outcome), and contestability as indicators the power check computed on E and C. It is eligible for a person's review only when thin competition is forward-validated.

## Known limits of the indicators

Contestability (5.3 C) is computed from the lot rows the collector keeps, so it is narrower than the specification's list: a supplier is new to a buyer when no earlier day of E or C showed that pair (a look-back of the data read, not three years); winners are a notice's, not a lot's; the top supplier's share is by lots, not value (the rows carry no award value); frameworks, award criteria and the time allowed to bid are not read. Identifiers are TED's, hashed, and inconsistent across notices. Every indicator is reported as such, never validated.
