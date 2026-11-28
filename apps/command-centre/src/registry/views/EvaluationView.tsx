import type { EvaluationDetail, EvaluationStatistics } from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount } from "../../research/format.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import {
  DECISION_LABELS,
  DECISION_TONES,
  EXCLUSION_LABELS,
  FINDING_LABELS,
} from "../evaluation-labels.js";
import { RETIREMENT_LABELS } from "../labels.js";
import { RegistryLayout } from "../layout.js";
import { agentFragment, experimentFragment, REGISTRY_FRAGMENTS } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

/** Why an evaluation names no experiment, by its decision. */
const NO_EXPERIMENT: Readonly<Record<EvaluationDetail["decision"], string>> = {
  "eligible-for-review": "None",
  retire: "None",
  "no-decision": "None",
  "insufficient-evidence": "None: the rule's experiment did not exist when it was evaluated",
  "evidence-rejected": "None: there was no single prescribed experiment",
  "not-evaluable": "None: the rule cannot evaluate this strategy",
};

const number = (value: number | null): string =>
  value === null ? "None: an e-process forfeited" : value.toFixed(3);

function Decision({ evaluation }: { readonly evaluation: EvaluationDetail }) {
  const { document } = evaluation;
  return (
    <section className="panel" aria-labelledby="evaluation-decision-heading">
      <h2 id="evaluation-decision-heading">Decision</h2>
      <dl className="facts">
        <div>
          <dt>Decision</dt>
          <dd>
            <StatusBadge
              tone={DECISION_TONES[evaluation.decision]}
              label={DECISION_LABELS[evaluation.decision]}
            />
            {evaluation.retirementReason === null
              ? null
              : `: ${RETIREMENT_LABELS[evaluation.retirementReason]}`}
            {evaluation.decision === "retire" && !evaluation.retiredAgent
              ? "; not applied by this evaluation, as the agent was not researching"
              : null}
          </dd>
        </div>
        {evaluation.contradicted ? (
          <div>
            <dt>Since recorded</dt>
            <dd>
              <StatusBadge tone="warning" label="Contradicted" />: a verification recorded since
              mismatched a result this evaluation cites
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Why</dt>
          <dd>{document.rationale}</dd>
        </div>
        <div>
          <dt>Agent</dt>
          <dd>
            <a href={agentFragment(evaluation.agentId)}>{document.agent.slug}</a>
            {evaluation.retiredAgent ? ", retired by this evaluation" : null}
          </dd>
        </div>
        <div>
          <dt>Rule</dt>
          <dd>
            <code>{evaluation.ruleName}</code>{" "}
            <code className="registry__hash">{document.rule.contentHash}</code>
          </dd>
        </div>
        <div>
          <dt>Experiment</dt>
          <dd>
            {evaluation.experimentId === null ? (
              NO_EXPERIMENT[evaluation.decision]
            ) : (
              <a href={experimentFragment(evaluation.experimentId)}>The prescribed experiment</a>
            )}
          </dd>
        </div>
        <div>
          <dt>Recorded</dt>
          <dd>
            {formatDateAndTime(evaluation.recordedAt)} (evaluation{" "}
            {formatCount(evaluation.sequence)})
          </dd>
        </div>
        <div>
          <dt>Evaluation login</dt>
          <dd>
            <code>{evaluation.evaluator}</code>
          </dd>
        </div>
        <div>
          <dt>Input hash</dt>
          <dd>
            <code className="registry__hash">{evaluation.inputHash}</code>
          </dd>
        </div>
        <div>
          <dt>Decision hash</dt>
          <dd>
            <code className="registry__hash">{evaluation.decisionHash}</code>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Statistics({ statistics }: { readonly statistics: EvaluationStatistics }) {
  return (
    <section className="panel" aria-labelledby="evaluation-statistics-heading">
      <h2 id="evaluation-statistics-heading">The sample</h2>
      <dl className="facts">
        <div>
          <dt>Runs</dt>
          <dd>{formatCount(statistics.runs)}</dd>
        </div>
        <div>
          <dt>Sum of log K (qualification)</dt>
          <dd>{number(statistics.sumLogK)}</dd>
        </div>
        <div>
          <dt>Sum of log Kf (failure)</dt>
          <dd>{number(statistics.sumLogKf)}</dd>
        </div>
        <div>
          <dt>Runs that exhausted the loss budget</dt>
          <dd>{formatCount(statistics.lossBudgetBreaches)}</dd>
        </div>
        <div>
          <dt>Mean P&amp;L, net of costs</dt>
          <dd>{statistics.meanNetPnl.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Mean P&amp;L, before costs</dt>
          <dd>{statistics.meanGrossPnl.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Worst drawdown</dt>
          <dd>{statistics.worstDrawdown.toFixed(2)}</dd>
        </div>
      </dl>
      <p className="research__note">In risk units: one day&apos;s standard deviation.</p>
    </section>
  );
}

function Evidence({ evaluation }: { readonly evaluation: EvaluationDetail }) {
  const { inputs, exclusions, findings } = evaluation.document;
  return (
    <section className="panel panel--wide" aria-labelledby="evaluation-evidence-heading">
      <h2 id="evaluation-evidence-heading">Evidence</h2>
      <p className="research__note">
        Only counted results of the prescribed experiment, each matched by a verification another
        login recorded and reproduced by the evaluator, are evidence.{" "}
        {`${formatCount(inputs.length)} eligible, ${formatCount(exclusions.length)} excluded, ${formatCount(findings.length)} findings.`}
      </p>
      {findings.length === 0 ? null : (
        <ul aria-label="Findings">
          {findings.map((finding, index) => (
            <li key={index}>
              {FINDING_LABELS[finding.code]}
              {finding.unitIndex === null ? null : ` (unit ${formatCount(finding.unitIndex)})`}
            </li>
          ))}
        </ul>
      )}
      {exclusions.length === 0 ? null : (
        <ul aria-label="Excluded results">
          {exclusions.map((exclusion) => (
            <li key={exclusion.unitIndex}>
              Unit {formatCount(exclusion.unitIndex)}: {EXCLUSION_LABELS[exclusion.reason]}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * One evaluation, as the evaluation service recorded it. Eligibility for
 * review is all a qualification means: nothing is approved, allocated or
 * executed, and no page offers to.
 */
export function EvaluationView({ evaluationId }: { readonly evaluationId: string }) {
  const load = useCallback<RegistryLoad<EvaluationDetail>>(
    (api, signal) => api.evaluation(evaluationId, signal),
    [evaluationId],
  );
  return (
    <RegistryLayout
      title="Evaluation"
      load={load}
      notFound={{
        title: "The ledger has no evaluation with this identifier.",
        href: REGISTRY_FRAGMENTS.experiments,
        link: "Back to the experiments",
      }}
    >
      {(evaluation) => (
        <>
          <p className="research__lead">
            Eligibility for a person&apos;s review approves nothing. Retirement is recorded with its
            evidence, and kept.
          </p>
          <div className="research-grid">
            <Decision evaluation={evaluation} />
            {evaluation.document.statistics === null ? null : (
              <Statistics statistics={evaluation.document.statistics} />
            )}
            <Evidence evaluation={evaluation} />
          </div>
        </>
      )}
    </RegistryLayout>
  );
}
