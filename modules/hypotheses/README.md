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

## When a mandate cannot finish as planned

- **The source changes under a verification.** A day the verifier re-reads live and finds different contradicts its experiment, which then never holds. The steward sets that experiment aside and reads its days again, at most twice per window and source; a third contradiction asks for a person (`source-unstable`).
- **The source asks to be called less often.** TED answers 429 above about two requests a second from one address. A call so answered (429, 503, or the model provider's 529) is recorded and charged like any other, and fails its unit `source-rate-limited`. The steward retries such a unit without counting it among its three attempts, so a busy source never stalls a mandate. Retries are bounded by the worker's pace and by the budget and duration, which end the mandate. Each worker spaces its calls to each provider (`WORKER_SOURCE_INTERVAL_MILLISECONDS`, default 1500) and calls a provider no more for a while after it answers so (`WORKER_SOURCE_COOLDOWN_SECONDS`, default 60). The first live run, unpaced, had 927 of its 1,522 calls refused this way (`docs/STATUS.md`).
- **The duration or the budget runs out.** The steward ends the mandate (`expired`, or `exhausted` once a unit failed for want of budget), and the evaluation login records every claim still pending (nominated, forward-registered or extended) as incomplete: never left pending, never a pass or a fail.
- **The forward test** contrasts the cell with the rest of its countries in the same window, as 5.2 states; the registered p0 only sized the test. A prediction is assessed on its eight weeks when it reached its minimum by week 8, on its sixteen only when it was short at week 8 (the extension rule, on counts alone), whatever happened to the others. Without a rest of country to compare with, it has no statistic and is incomplete.
- **The forward registration is anchored in git by the operator** (`pnpm ledger anchor`, then commit the registration and the anchor) before its window opens, the next UTC day. The loop records the registration; it does not commit.

## Known limits of the indicators

Contestability (5.3 C) is computed from the lot rows the collector keeps, so it is narrower than the specification's list: a supplier is new to a buyer when no earlier day of E or C showed that pair (a look-back of the data read, not three years); winners are a notice's, not a lot's; the top supplier's share is by lots, not value (the rows carry no award value); frameworks, award criteria and the time allowed to bid are not read. Identifiers are TED's, hashed, and inconsistent across notices. Every indicator is reported as such, never validated.

## Other known limits

- **Seeds.** The loop chooses each test's seed namespace, deterministically from its member and stage; the database does not constrain it. A loop that misbehaved could read the confirmation data and choose a namespace for its bootstrap and placebo draws before submitting a test once. The remedy, as in M3, is a salt the database draws at the freeze and requires in every confirmatory seed; it is not built.
- **The XML re-derivation** compares the claim's own lots only when a sampled daily package holds one of its notices; otherwise it checks the source on the sampled lots overall (`not-sampled` stays in the result's reason). For thin cells the claim's own lots are often not re-derived.
- **Identifiers** are the first 16 hex digits of an unsalted SHA-256 of TED's identifier: pseudonymised, not anonymised. A sole trader's national identifier could be recovered by enumeration or by linking to the public notice. A keyed hash (a per-ledger secret the workers hold) would close this; it is not built.
- **The literature-informed proposer** asks only for works published before the confirmation window opens.
