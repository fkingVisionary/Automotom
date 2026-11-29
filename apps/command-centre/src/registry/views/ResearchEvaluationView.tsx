import type { ResearchEvaluationDetail } from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount } from "../../research/format.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import { RegistryLayout } from "../layout.js";
import { RESEARCH_DECISION_LABELS, RESEARCH_DECISION_TONES } from "../mandate-labels.js";
import {
  agentFragment,
  experimentFragment,
  mandateFragment,
  REGISTRY_FRAGMENTS,
} from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

const share = (value: number | null): string => (value === null ? "None" : value.toFixed(3));

function Decision({ evaluation }: { readonly evaluation: ResearchEvaluationDetail }) {
  const { document } = evaluation;
  const { metrics } = document;
  return (
    <section className="panel" aria-labelledby="research-decision-heading">
      <h2 id="research-decision-heading">Decision</h2>
      <dl className="facts">
        <div>
          <dt>Decision</dt>
          <dd>
            <StatusBadge
              tone={RESEARCH_DECISION_TONES[evaluation.decision]}
              label={RESEARCH_DECISION_LABELS[evaluation.decision]}
            />
            {evaluation.retiredAgent ? ": the agent was retired by it" : null}
          </dd>
        </div>
        <div>
          <dt>Why</dt>
          <dd>{document.rationale}</dd>
        </div>
        <div>
          <dt>Agent</dt>
          <dd>
            <a href={agentFragment(evaluation.agentId)}>{document.agent.slug}</a>
            {` (${document.member.role}, generation ${formatCount(document.member.generation)})`}
          </dd>
        </div>
        <div>
          <dt>Mandate</dt>
          <dd>
            <a href={mandateFragment(document.mandate.id)}>The mandate</a>
          </dd>
        </div>
        <div>
          <dt>Experiment</dt>
          <dd>
            <a href={experimentFragment(document.experiment.id)}>
              {`The ${document.phase} experiment`}
            </a>
          </dd>
        </div>
        <div>
          <dt>Units</dt>
          <dd>
            {`${formatCount(metrics.completed)} of ${formatCount(metrics.units)} completed, ${formatCount(metrics.verified)} verified by another login`}
          </dd>
        </div>
        <div>
          <dt>Evidence</dt>
          <dd>
            {`${formatCount(metrics.passages)} passages from ${formatCount(metrics.works)} works with citation records`}
          </dd>
        </div>
        <div>
          <dt>Mean precision</dt>
          <dd>{share(metrics.meanPrecision)}</dd>
        </div>
        {metrics.wins === null ? null : (
          <div>
            <dt>Against the baseline</dt>
            <dd>
              {`Better on ${formatCount(metrics.wins)} held-out questions; ${formatCount(metrics.criticalWins ?? 0)} needed`}
            </dd>
          </div>
        )}
        <div>
          <dt>Multiplicity</dt>
          <dd>
            {`${formatCount(metrics.explored)} strategies explored by then; ${formatCount(metrics.validationSlots)} validation slots fixed in advance`}
          </dd>
        </div>
        <div>
          <dt>Cost</dt>
          <dd>{`${formatCount(metrics.calls)} provider calls, $${metrics.costUsd.toFixed(4)}`}</dd>
        </div>
        <div>
          <dt>Recorded</dt>
          <dd>
            {`${formatDateAndTime(evaluation.recordedAt)} by `}
            <code>{evaluation.evaluator}</code>
          </dd>
        </div>
        <div>
          <dt>Input hash</dt>
          <dd>
            <code className="registry__hash">{document.inputHash}</code>
          </dd>
        </div>
      </dl>
      {document.findings.length === 0 ? null : (
        <ul aria-label="Findings">
          {document.findings.map((finding, index) => (
            <li key={index}>
              {finding.code}
              {finding.unitIndex === null ? null : ` (unit ${formatCount(finding.unitIndex)})`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Questions({ evaluation }: { readonly evaluation: ResearchEvaluationDetail }) {
  const { perQuestion } = evaluation.document.metrics;
  if (perQuestion.length === 0) {
    return null;
  }
  return (
    <section className="panel" aria-labelledby="research-questions-heading">
      <h2 id="research-questions-heading">Question by question</h2>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">Precision on each question</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              <th scope="col" className="number">
                Precision
              </th>
              <th scope="col" className="number">
                Baseline
              </th>
            </tr>
          </thead>
          <tbody>
            {perQuestion.map((entry) => (
              <tr key={entry.question}>
                <th scope="row">{entry.question}</th>
                <td className="number">{share(entry.precision)}</td>
                <td className="number">{share(entry.baselinePrecision)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Evidence({ evaluation }: { readonly evaluation: ResearchEvaluationDetail }) {
  return (
    <section className="panel panel--wide" aria-labelledby="research-evidence-heading">
      <h2 id="research-evidence-heading">What the research found</h2>
      <p className="research__note">
        Passages are sentences of the works&apos; abstracts, as the provider returned them; their
        stance is the strategy&apos;s lexicon&apos;s reading, not a person&apos;s.
      </p>
      {evaluation.evidence.map((entry) => (
        <div key={entry.question}>
          <h3>{entry.question}</h3>
          <p>
            {`${formatCount(entry.findings.survives)} passages find the effect survives costs, ${formatCount(entry.findings.eliminated)} that costs eliminate it, ${formatCount(entry.findings.unclear)} unclear.`}
          </p>
          <ul aria-label={`Passages on ${entry.question}`}>
            {entry.passages.map((passage, index) => (
              <li key={index}>{`${passage.stance}: "${passage.text}" (${passage.workId})`}</li>
            ))}
          </ul>
          <p className="research__note">
            {`${formatCount(entry.works.length)} works retrieved, ${formatCount(entry.works.filter((work) => work.citesAnchor).length)} citing the question's founding study.`}
          </p>
        </div>
      ))}
    </section>
  );
}

/**
 * One research evaluation, as the evaluation service recorded it, with the
 * evidence its verified results hold. Eligibility for investigation and
 * validation qualify research only: nothing is approved or allocated.
 */
export function ResearchEvaluationView({ evaluationId }: { readonly evaluationId: string }) {
  const load = useCallback<RegistryLoad<ResearchEvaluationDetail>>(
    (api, signal) => api.researchEvaluation(evaluationId, signal),
    [evaluationId],
  );
  return (
    <RegistryLayout
      title="Research evaluation"
      load={load}
      notFound={{
        title: "The ledger has no research evaluation with this identifier.",
        href: REGISTRY_FRAGMENTS.mandates,
        link: "Back to the mandates",
      }}
    >
      {(evaluation) => (
        <div className="research-grid">
          <Decision evaluation={evaluation} />
          <Questions evaluation={evaluation} />
          <Evidence evaluation={evaluation} />
        </div>
      )}
    </RegistryLayout>
  );
}
