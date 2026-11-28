import type { ExperimentDetail } from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount, formatCountOf } from "../../research/format.js";
import { formatDateAndTime } from "../../ui/time.js";
import { ATTEMPT_STATUS_LABELS, PURPOSE_LABELS } from "../evaluation-labels.js";
import { RegistryLayout } from "../layout.js";
import { agentFragment, REGISTRY_FRAGMENTS } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

function Facts({ experiment }: { readonly experiment: ExperimentDetail }) {
  const { progress } = experiment;
  return (
    <section className="panel" aria-labelledby="experiment-facts-heading">
      <h2 id="experiment-facts-heading">Specification</h2>
      <dl className="facts">
        <div>
          <dt>Purpose</dt>
          <dd>{PURPOSE_LABELS[experiment.purpose]}</dd>
        </div>
        <div>
          <dt>Methodology</dt>
          <dd>
            <code>{experiment.methodology}</code> on <code>{experiment.engineVersion}</code>
          </dd>
        </div>
        <div>
          <dt>Specification hash (SHA-256)</dt>
          <dd>
            <code className="registry__hash">{experiment.specificationHash}</code>
          </dd>
        </div>
        <div>
          <dt>Registered</dt>
          <dd>{formatDateAndTime(experiment.createdAt)}</dd>
        </div>
        <div>
          <dt>Execution</dt>
          <dd>
            {experiment.executionRequested
              ? `${formatCount(progress.completed)} of ${formatCountOf(progress.units, "unit", "units")} completed; ${formatCount(progress.running)} running, ${formatCount(progress.pending)} pending, ${formatCount(progress.failed)} failed, ${formatCount(progress.blocked)} blocked`
              : "Not requested: an execution names the specification's hash."}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Attempts({ experiment }: { readonly experiment: ExperimentDetail }) {
  return (
    <section className="panel panel--wide" aria-labelledby="experiment-attempts-heading">
      <h2 id="experiment-attempts-heading">Attempts</h2>
      <p className="research__note">
        Each recorded before it began. A counted attempt is the unit&apos;s one result; a
        verification re-executes it and never counts, and is independent only when another database
        login recorded it.{" "}
        {experiment.attemptCount > experiment.attempts.length
          ? `The latest ${formatCount(experiment.attempts.length)} of ${formatCountOf(experiment.attemptCount, "attempt", "attempts")}, newest first.`
          : "Newest first."}
      </p>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">Attempts of {experiment.slug}</caption>
          <thead>
            <tr>
              <th scope="col" className="number">
                Unit
              </th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Agent</th>
              <th scope="col">Worker</th>
              <th scope="col">Recorded by</th>
              <th scope="col">Result hash</th>
              <th scope="col">Started</th>
            </tr>
          </thead>
          <tbody>
            {experiment.attempts.map((attempt) => (
              <tr key={attempt.id}>
                <td className="number">{formatCount(attempt.unitIndex)}</td>
                <th scope="row">
                  {attempt.role === "counted" ? "Counted" : "Verification"}
                  {attempt.verificationOutcome === null
                    ? null
                    : `: ${attempt.verificationOutcome === "matched" ? "matched" : "mismatched"}`}
                </th>
                <td>{ATTEMPT_STATUS_LABELS[attempt.status]}</td>
                <td>
                  {attempt.agentId === null ? (
                    "—"
                  ) : (
                    <a href={agentFragment(attempt.agentId)}>Agent</a>
                  )}
                </td>
                <td>
                  <code>{attempt.worker}</code>
                </td>
                <td>{attempt.recordedBy === null ? "—" : <code>{attempt.recordedBy}</code>}</td>
                <td>
                  {attempt.resultHash === null ? (
                    "—"
                  ) : (
                    <code>{attempt.resultHash.slice(0, 12)}</code>
                  )}
                </td>
                <td>{formatDateAndTime(attempt.startedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** One experiment: its specification's identity, its progress and its attempts. */
export function ExperimentView({ experimentId }: { readonly experimentId: string }) {
  const load = useCallback<RegistryLoad<ExperimentDetail>>(
    (api, signal) => api.experiment(experimentId, signal),
    [experimentId],
  );
  return (
    <RegistryLayout
      title="Experiment"
      load={load}
      notFound={{
        title: "The ledger has no experiment with this identifier.",
        href: REGISTRY_FRAGMENTS.experiments,
        link: "Back to the experiments",
      }}
    >
      {(experiment) => (
        <>
          <p className="research__lead">
            <strong>{experiment.name}</strong> (<code>{experiment.slug}</code>)
          </p>
          <div className="research-grid">
            <Facts experiment={experiment} />
            <Attempts experiment={experiment} />
          </div>
        </>
      )}
    </RegistryLayout>
  );
}
