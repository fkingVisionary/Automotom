# @ecosystem/evaluation

The evaluation service (M3): it decides, from the evidence ledger alone, whether a research agent is eligible for a person's review, is retired, or neither, under a versioned, content-hashed rule. It approves, allocates, executes and promotes nothing: no status, role, table or route exists for live execution or capital.

## What it does

- **Rules** (`rule.ts`). A rule (`qualificationRuleSchema` in `@ecosystem/contracts`) is parsed strictly and identified by the SHA-256 of its canonical JSON. A rule must agree with itself (its loss-budget retirement count is the binomial critical value of its own rate, level and sample) and pin this engine, so that every result it rests on can be reproduced. A changed rule is a new rule with a new name. Rules are registered by the tables' owner only, under their declared hash.
- **The prescribed experiment.** For each agent a rule prescribes one experiment: one member (the agent, pinned), the rule's runs, R1's parameters, compact results, and the seed namespace `eae/<rule>/<agent>`. Its design leaves no choice, so it exists once, and its runs are the whole sample: no optional stopping, no choice of runs, no choice of seeds. `createPrescribedExperiment` creates it (the API's `POST /api/v1/evaluations/experiments`); execution is requested by its specification hash, like any other.
- **Evaluation** (`evaluate.ts`, `decide.ts`). `evaluateAgent`, run as an evaluation login (a member of `ecosystem_evaluator`), reads the agent's pin and the prescribed experiment. For every unit it checks:
  - the counted result's hash, against the attempt and the result's own column;
  - its place in the evidence chain (the `attempt-completed` record);
  - its consistency (the compact form, member, seed, parameters, net P&L = gross less declared costs);
  - its reproduction by this process's engine;
  - a matched verification recorded by **another** login, and no mismatched one.

  Any finding, or a broken evidence chain, rejects the evidence. Fewer eligible results than the sample is insufficient evidence. A full sample is decided by `eae-independent-runs-v1` (`decide.ts`), in this precedence:
  1. The loss budget: retire when at least the rule's count of runs exhausted it.
  2. Failure: retire when the product of the runs' failure e-values reaches the rule's bound.
  3. Qualification: eligible for review when the product of their qualification e-values reaches its bound and the mean net P&L is positive.
  4. Otherwise no decision.

  The runs are independent by construction, so each product is an e-value. A strategy whose kind the rule does not cover, or that declares no costs or less than the rule's minimum, is not evaluable.

- **Recording.** An evaluation's document records what it read (inputs, exclusions, findings, and their hash), the statistics, the decision and the fixed text of the clause that decided. It is recorded once per agent, rule and input hash. Evaluating again recomputes it and returns the recorded one, which must be identical. The database checks every cited input again (migration 0012) and appends `evaluation-recorded` evidence. A decision to retire retires a researching agent in the same transaction (`retireForEvaluation` in `@ecosystem/agents`), with a `system` lifecycle event naming the evaluation. A suspended or stopped agent is left to a person.
- **Re-verification.** `verifyEvaluations` recomputes every recorded evaluation from the persisted evidence. It checks the document's hash and input hash, the rule, the evidence record, and every cited result by hash and by re-execution. It recomputes the decision, and reports a later mismatched verification of a cited result as a contradiction.

## Commands

`pnpm evaluation <command>` from the repository root, with an operator's `DATABASE_URL`:

| Command                                            | As                                  | Does                                                                   |
| -------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------- |
| `rule-hash --file <rule.json>`                     | anyone (no database)                | checks a rule and prints the SHA-256 it is declared by                 |
| `register-rule --file <rule.json> --sha256 <hash>` | the tables' owner                   | registers the rule, only under that hash                               |
| `prescribe --agent <id> --rule <sha256>`           | a login that may create experiments | creates the experiment the rule prescribes for the agent               |
| `evaluate --agent <id> --rule <sha256>`            | an evaluation login                 | evaluates the agent; in production it refuses any other login          |
| `verify-evaluations`                               | any login that reads the ledger     | re-verifies every evaluation; exits non-zero if any does not reproduce |

## Limits

- The procedure is code: the database checks what an evaluation cites, not that its decision follows. Re-verification is that check.
- Statistics are recorded to nine decimal places, so that a document does not depend on the last bits of a logarithm. Decisions are taken on the unrounded values.
- A verification recorded after an evaluation can contradict it. Re-verification reports it; the evaluation stays recorded, as history.
- An evaluation login can be given to anyone the owner chooses: the database refuses it every change but evaluations and the retirements they decide, but it cannot tell who holds it.
