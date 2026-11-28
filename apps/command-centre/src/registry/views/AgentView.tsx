import type { AgentDetail, AgentTransition, EvaluationList } from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount, formatCountOf } from "../../research/format.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import { DECISION_LABELS, DECISION_TONES } from "../evaluation-labels.js";
import {
  ACTOR_LABELS,
  EVENT_LABELS,
  RETIREMENT_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
} from "../labels.js";
import { RegistryLayout } from "../layout.js";
import {
  agentFragment,
  evaluationFragment,
  experimentFragment,
  REGISTRY_FRAGMENTS,
  strategyFragment,
} from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

const TRANSITION_LABELS = Object.freeze({
  register: "Register",
  reject: "Reject",
  "start-research": "Start research",
  "stop-research": "Stop research",
  suspend: "Suspend",
  resume: "Resume",
  retire: "Retire",
} as const satisfies Record<AgentTransition, string>);

function Identity({ agent }: { readonly agent: AgentDetail }) {
  return (
    <section className="panel" aria-labelledby="agent-identity-heading">
      <h2 id="agent-identity-heading">Identity</h2>
      <dl className="facts">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge tone={STATUS_TONES[agent.status]} label={STATUS_LABELS[agent.status]} />
          </dd>
        </div>
        <div>
          <dt>Registry number</dt>
          <dd>{formatCount(agent.ordinal)}</dd>
        </div>
        <div>
          <dt>Identifier</dt>
          <dd>
            <code>{agent.id}</code>
          </dd>
        </div>
        <div>
          <dt>Slug</dt>
          <dd>
            <code>{agent.slug}</code>
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{formatDateAndTime(agent.createdAt)}</dd>
        </div>
        <div>
          <dt>Status since</dt>
          <dd>{formatDateAndTime(agent.statusChangedAt)}</dd>
        </div>
        {agent.retiredAt === null ? null : (
          <div>
            <dt>Retired</dt>
            <dd>
              {formatDateAndTime(agent.retiredAt)}
              {agent.retirementReason === null
                ? null
                : `: ${RETIREMENT_LABELS[agent.retirementReason]}`}
            </dd>
          </div>
        )}
        <div>
          <dt>Transitions allowed now</dt>
          <dd>
            {agent.allowedTransitions.length === 0
              ? "None: retirement and rejection are final."
              : agent.allowedTransitions
                  .map((transition) => TRANSITION_LABELS[transition])
                  .join(", ")}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Strategy({ agent }: { readonly agent: AgentDetail }) {
  const { strategy } = agent;
  return (
    <section className="panel" aria-labelledby="agent-strategy-heading">
      <h2 id="agent-strategy-heading">Strategy</h2>
      <dl className="facts">
        <div>
          <dt>Strategy</dt>
          <dd>
            <a href={strategyFragment(strategy.strategyId)}>{strategy.strategySlug}</a>
          </dd>
        </div>
        <div>
          <dt>Version</dt>
          <dd>{formatCount(strategy.versionNumber)}</dd>
        </div>
        <div>
          <dt>Kind</dt>
          <dd>
            <code>{strategy.kind}</code>
          </dd>
        </div>
        <div>
          <dt>Content hash (SHA-256)</dt>
          <dd>
            <code className="registry__hash">{strategy.contentHash}</code>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Lineage({ agent }: { readonly agent: AgentDetail }) {
  const more = agent.childCount - agent.children.length;
  return (
    <section className="panel" aria-labelledby="agent-lineage-heading">
      <h2 id="agent-lineage-heading">Lineage</h2>
      <dl className="facts">
        <div>
          <dt>Generation</dt>
          <dd>{formatCount(agent.generation)}</dd>
        </div>
        <div>
          <dt>Parent</dt>
          <dd>
            {agent.parent === null ? (
              "None: a founder"
            ) : (
              <a href={agentFragment(agent.parent.id)}>{agent.parent.slug}</a>
            )}
          </dd>
        </div>
        <div>
          <dt>Children</dt>
          <dd>
            {agent.childCount === 0 ? (
              "None"
            ) : (
              <>
                {formatCountOf(agent.childCount, "child", "children")}
                {": "}
                {agent.children.map((child, index) => (
                  <span key={child.id}>
                    {index === 0 ? null : ", "}
                    <a href={agentFragment(child.id)}>{child.slug}</a>
                  </span>
                ))}
                {more > 0 ? `, and ${formatCount(more)} more` : null}
              </>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Events({ agent }: { readonly agent: AgentDetail }) {
  return (
    <section className="panel panel--wide" aria-labelledby="agent-events-heading">
      <h2 id="agent-events-heading">Lifecycle events</h2>
      <p className="research__note">
        Append-only: the database refuses to change or delete an event.{" "}
        {agent.eventCount > agent.events.length
          ? `The latest ${formatCount(agent.events.length)} of ${formatCountOf(agent.eventCount, "event", "events")}, oldest first.`
          : "Oldest first."}
      </p>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">Lifecycle events of {agent.slug}</caption>
          <thead>
            <tr>
              <th scope="col" className="number">
                No.
              </th>
              <th scope="col">Event</th>
              <th scope="col">From</th>
              <th scope="col">To</th>
              <th scope="col">By</th>
              <th scope="col">Note</th>
              <th scope="col">When</th>
            </tr>
          </thead>
          <tbody>
            {agent.events.map((event) => (
              <tr key={event.sequence}>
                <td className="number">{formatCount(event.sequence)}</td>
                <th scope="row">
                  {EVENT_LABELS[event.kind]}
                  {event.retirementReason === null
                    ? null
                    : `: ${RETIREMENT_LABELS[event.retirementReason]}`}
                  {event.evaluationId === null ? null : (
                    <>
                      {" ("}
                      <a href={evaluationFragment(event.evaluationId)}>its evaluation</a>
                      {")"}
                    </>
                  )}
                </th>
                <td>{event.fromStatus === null ? "—" : STATUS_LABELS[event.fromStatus]}</td>
                <td>{STATUS_LABELS[event.toStatus]}</td>
                <td>{ACTOR_LABELS[event.actorType]}</td>
                <td>{event.note ?? "—"}</td>
                <td>{formatDateAndTime(event.occurredAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Evaluations({ evaluations }: { readonly evaluations: EvaluationList }) {
  return (
    <section className="panel panel--wide" aria-labelledby="agent-evaluations-heading">
      <h2 id="agent-evaluations-heading">Evaluations</h2>
      <p className="research__note">
        Made by the evaluation service from the evidence ledger, newest first, and never changed.
        Eligibility for review approves nothing.
      </p>
      {evaluations.evaluations.length === 0 ? (
        <p>None yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">Evaluations of the agent</caption>
            <thead>
              <tr>
                <th scope="col">Decision</th>
                <th scope="col">Rule</th>
                <th scope="col" className="number">
                  Eligible runs
                </th>
                <th scope="col">Experiment</th>
                <th scope="col">Recorded</th>
              </tr>
            </thead>
            <tbody>
              {evaluations.evaluations.map((evaluation) => (
                <tr key={evaluation.id}>
                  <th scope="row">
                    <a href={evaluationFragment(evaluation.id)}>
                      <StatusBadge
                        tone={DECISION_TONES[evaluation.decision]}
                        label={DECISION_LABELS[evaluation.decision]}
                      />
                    </a>
                    {evaluation.contradicted ? " (contradicted since)" : null}
                  </th>
                  <td>
                    <code>{evaluation.ruleName}</code>
                  </td>
                  <td className="number">{formatCount(evaluation.eligibleRuns)}</td>
                  <td>
                    {evaluation.experimentId === null ? (
                      "—"
                    ) : (
                      <a href={experimentFragment(evaluation.experimentId)}>Experiment</a>
                    )}
                  </td>
                  <td>{formatDateAndTime(evaluation.recordedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

interface AgentPage {
  readonly agent: AgentDetail;
  readonly evaluations: EvaluationList;
}

/** One agent: its identity, its strategy, its lineage, its lifecycle and its evaluations. */
export function AgentView({ agentId }: { readonly agentId: string }) {
  const load = useCallback<RegistryLoad<AgentPage>>(
    async (api, signal) => {
      const [agent, evaluations] = await Promise.all([
        api.agent(agentId, signal),
        api.evaluations(agentId, signal),
      ]);
      if (agent.kind !== "ok") {
        return agent;
      }
      if (evaluations.kind !== "ok") {
        return evaluations;
      }
      return { ...agent, data: { agent: agent.data, evaluations: evaluations.data } };
    },
    [agentId],
  );
  return (
    <RegistryLayout
      title="Agent"
      load={load}
      notFound={{
        title: "The registry has no agent with this identifier.",
        href: REGISTRY_FRAGMENTS.agents,
        link: "Back to the agents",
      }}
    >
      {({ agent, evaluations }) => (
        <>
          <p className="research__lead">
            <strong>{agent.name}</strong> (<code>{agent.slug}</code>)
          </p>
          <div className="research-grid">
            <Identity agent={agent} />
            <Strategy agent={agent} />
            <Lineage agent={agent} />
            <Events agent={agent} />
            <Evaluations evaluations={evaluations} />
          </div>
        </>
      )}
    </RegistryLayout>
  );
}
