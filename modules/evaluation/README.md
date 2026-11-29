# @ecosystem/evaluation

The evaluation service (M3): it decides, from the evidence ledger alone, whether a research agent is eligible for a person's review, is retired, or neither, under a versioned, content-hashed rule. It approves, allocates, executes and promotes nothing: no status, role, table or route exists for live execution or capital.

## What it does

- **Rules** (`rule.ts`). A rule (`qualificationRuleSchema` in `@ecosystem/contracts`) is parsed strictly and identified by the SHA-256 of its canonical JSON. A rule must agree with itself (its loss-budget retirement count is the binomial critical value of its own rate, level and sample) and pin this engine, so that every result it rests on can be reproduced. A changed rule is a new rule with a new name. Rules are registered by the tables' owner only, under their declared hash.
- **The prescribed experiment.** For each agent a rule prescribes one experiment: one member (the agent, pinned as the registry holds it), the rule's runs, R1's parameters, compact results, the seed namespace `eae/<rule>/<agent>/<salt>` and the slug `eae-<the rule's hash, 12>-agent-<ordinal>`. The salt (16 hexadecimal digits) is the database's: drawn when the row is inserted, whatever the creator sent, and the API's login cannot read the prescription until its transaction commits (migration 0014). So no one can compute its runs, and choose which agents to prescribe or which salt to keep, before it is final. Slugs are unique, so it exists once, and its runs are the whole sample: no optional stopping, no choice of runs, no choice of seeds. `createPrescribedExperiment` creates it (the API's `POST /api/v1/evaluations/experiments`); execution is requested by its specification hash, like any other. The database refuses any other experiment under an `eae-` slug or `eae/` namespace, and any platform experiment whose pins are not the registry's (migration 0013).
- **Evaluation** (`evaluate.ts`, `decide.ts`). `evaluateAgent`, run as an evaluation login (a member of `ecosystem_evaluator`), reads the agent's pin and the experiment under the prescription's namespace, which must be exactly the rule's prescription with the registry's pin of the agent (otherwise, or when there are several, the evidence is rejected: `experiment-not-prescribed`). For every unit it checks:
  - the counted result's hash, against the attempt and the result's own column;
  - its place in the evidence chain (the `attempt-completed` record);
  - its consistency (the compact form, member, seed, parameters, net P&L = gross less declared costs);
  - its reproduction by this process's engine;
  - a matched verification recorded by **another** login, and no mismatched one;
  - that each recorder, outcome and result hash it relies on is the one the evidence chain names (`verification-not-in-evidence`).

  Any finding, or a broken evidence chain, rejects the evidence. Fewer eligible results than the sample is insufficient evidence. A full sample is decided by `eae-independent-runs-v1` (`decide.ts`), in this precedence:
  1. The loss budget: retire when at least the rule's count of runs exhausted it.
  2. Failure: retire when the product of the runs' failure e-values reaches the rule's bound.
  3. Qualification: eligible for review when the product of their qualification e-values reaches its bound and the mean net P&L is positive.
  4. Otherwise no decision.

  The runs are independent by construction, so each product is an e-value. A strategy whose kind the rule does not cover, or that declares no costs or less than the rule's minimum, is not evaluable.

- **Recording.** An evaluation's document records what it read (inputs, exclusions, findings, and their hash), the statistics, the decision and the fixed text of the clause that decided. It is recorded once per agent, rule and input hash. Evaluating again recomputes it and returns the recorded one, which must be identical. The database checks every cited input again (migrations 0012 and 0013), recomputes a full sample's statistics from the cited compact results and the decision from them, refuses a decision on a strategy the rule cannot evaluate, refuses any login but an evaluation login, and appends `evaluation-recorded` evidence. A decision to retire retires a researching agent in the same transaction (`retireForEvaluation` in `@ecosystem/agents`), with a `system` lifecycle event naming the evaluation. A suspended or stopped agent is left to a person.
- **Re-verification.** `verifyEvaluations` recomputes every recorded evaluation from the persisted evidence. It checks the document's hash and input hash (`inputHashOf`), its columns against the document and its evidence record, the rule, whether the rule could evaluate the strategy, whether the experiment is the prescription, and every cited result by hash, by its independent verification (recorders and outcome from the evidence chain) and by re-execution. It recomputes the decision of every full sample, and reports a later mismatched verification of a cited result as a contradiction (the API's `contradicted`). For an evaluation that decided nothing, it re-checks every finding against the ledger (`findings-differ` when one does not hold). Problems: `document-hash`, `document-invalid`, `input-hash`, `columns-differ`, `rule-differs`, `not-in-evidence`, `evaluability-differs`, `experiment-not-prescribed`, `result-differs`, `verification-differs`, `reproduction-differs`, `decision-differs`, `findings-differ`, `contradicted-by-later-verification`.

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

- The database recomputes a decision from the cited results' summaries, but cannot re-execute a run or compute canonical JSON: a cited result's reproduction, a rejection's findings and a document's input hash are checked by the evaluator and by re-verification only. An evaluation racing a verification that completes in between is refused (insufficient evidence leaving out an eligible result), and is evaluated again.
- Statistics are recorded to nine decimal places, so that a document does not depend on the last bits of a logarithm, and the clauses compare the recorded values, so that the database (and anyone) recomputes the decision from the document. A recorded value within one floating-point step of a clause's bound could compare differently in another implementation of the logarithm.
- A supervisor (or the API's login) can still create prescriptions for many agents and request the execution of only some once their salts are known: the unexecuted ones stay on record, visible on the experiments page. Many agents of one strategy, each prescribed, are a multiplicity the rule does not correct (`research/m3/RULES.md`, "Known limits").
- An evaluation login can record a document under the input hash an honest evaluation will have (the database cannot compute canonical JSON), so that the honest one is refused as not reproducing; re-verification reports the forged one (`input-hash`).
- A worker login can record a mismatched verification of any result and so keep an evaluation from deciding (evidence rejected) until a person looks; it cannot cause a decision. A rule pins an engine version: after an engine change, re-verification reports the earlier evaluations as not reproducing.
- A verification recorded after an evaluation can contradict it. Re-verification reports it; the evaluation stays recorded, as history.
- An evaluation login can be given to anyone the owner chooses: the database refuses it every change but evaluations and the retirements they decide, but it cannot tell who holds it.

## Research evaluations (M4)

`research.ts`: the procedure `eae-research-evidence-v1` decides what a mandate member's research showed. It reads only the counted results of the member's experiment that a verification by another login matched (recorders and outcomes as the evidence chain has them, none contradicted), and computes the evidence (passages, works with citation records) and the objective's measure (mean share of retrieved works citing each question's founding study). In exploration a strategy meeting the mandate's thresholds is only **eligible for investigation**; with too little evidence or below the threshold, its agent is retired. On the held-out questions a validator is **validated** only if it also beats the mandate's baseline on at least the sign test's critical number of questions, at the mandate's level divided by its validation slots; otherwise its agent is retired. A baseline is never evaluated. Unfinished work of an ended mandate is recorded as incomplete; a contradicted or unreadable result as evidence rejected. The database recomputes all of it (migration 0016). `verify-research` re-verifies every research evaluation from the persisted evidence, replaying each cited result offline from the provider responses its attempt recorded. `serve` runs the procedure over every undecided member, as an evaluation login.
