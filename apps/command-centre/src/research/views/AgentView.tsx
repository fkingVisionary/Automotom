import type { ResearchAgentDetail } from "@ecosystem/contracts";
import { useCallback } from "react";

import { LineChart } from "../charts.js";
import {
  formatCount,
  formatDay,
  formatEvidence,
  formatReturn,
  formatSharpe,
  RETURN_RESOLUTION,
} from "../format.js";
import { TYPE_LABELS } from "../labels.js";
import { ResearchLayout } from "../layout.js";
import { AgentLink, EventTable, StateBadge } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

function Agent({ detail }: { readonly detail: ResearchAgentDetail }) {
  const { agent, path, provenance, threshold } = detail;
  const days = path.map((point) => point.day);
  const crossed = agent.evidence >= threshold;
  return (
    <div className="research-grid">
      <section className="panel" aria-labelledby="agent-facts-heading">
        <h2 id="agent-facts-heading">Agent</h2>
        <dl className="facts">
          <div>
            <dt>State</dt>
            <dd>
              <StateBadge state={agent.state} />
            </dd>
          </div>
          <div>
            <dt>True type</dt>
            <dd>{TYPE_LABELS[agent.type]}</dd>
          </div>
          <div>
            <dt>Generation</dt>
            <dd>{formatCount(agent.generation)}</dd>
          </div>
          <div>
            <dt>Parent</dt>
            <dd>
              {agent.parentId === null ? (
                detail.dataSet.source === "mock" ? (
                  "None: drawn from the strategy library"
                ) : (
                  "None: specified in advance from the strategy library"
                )
              ) : (
                <AgentLink agentId={agent.parentId} />
              )}
            </dd>
          </div>
          <div>
            <dt>Offspring</dt>
            <dd>
              {detail.offspring.length === 0
                ? "None"
                : detail.offspring.map((child, index) => (
                    <span key={child}>
                      {index > 0 ? ", " : null}
                      <AgentLink agentId={child} />
                    </span>
                  ))}
            </dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{formatDay(agent.createdDay)}</dd>
          </div>
          <div>
            <dt>Days observed</dt>
            <dd>{formatCount(agent.observedDays)}</dd>
          </div>
        </dl>
      </section>

      <section className="panel" aria-labelledby="agent-performance-heading">
        <h2 id="agent-performance-heading">Performance and evidence</h2>
        <dl className="facts">
          <div>
            <dt>Cumulative return</dt>
            <dd>{formatReturn(agent.cumulativeReturn)}</dd>
          </div>
          <div>
            <dt>Sharpe ratio</dt>
            <dd>{formatSharpe(agent.sharpe)}</dd>
          </div>
          <div>
            <dt>Evidence (e-value)</dt>
            <dd>{formatEvidence(agent.evidence)}</dd>
          </div>
          <div>
            <dt>Threshold to qualify</dt>
            <dd>{formatEvidence(threshold)}</dd>
          </div>
        </dl>
      </section>

      <section className="panel panel--wide" aria-labelledby="agent-record-heading">
        <h2 id="agent-record-heading">Record</h2>
        <LineChart
          text={{
            title: "Cumulative return",
            summary: `From ${formatDay(agent.createdDay)} to ${formatDay(agent.createdDay + agent.observedDays)}, a cumulative return of ${formatReturn(agent.cumulativeReturn)}.`,
            yTitle: "cumulative net return",
            xTitle: "simulated day",
          }}
          points={days}
          series={[
            {
              label: "Cumulative return",
              tone: "qualifying",
              values: path.map((point) => point.cumulativeReturn),
            },
          ]}
          formatX={formatCount}
          formatY={formatReturn}
          resolution={RETURN_RESOLUTION}
        />
        <LineChart
          text={{
            title: "Evidence against the threshold",
            summary: `Evidence of ${formatEvidence(agent.evidence)} now, ${crossed ? "at or above" : "below"} the threshold of ${formatEvidence(threshold)}.`,
            yTitle: "e-value, in powers of ten",
            xTitle: "simulated day",
          }}
          points={days}
          series={[
            { label: "Evidence", tone: "qualified", values: path.map((point) => point.evidence) },
          ]}
          formatX={formatCount}
          formatY={formatEvidence}
          log
          reference={{ value: threshold, label: `Threshold ${formatEvidence(threshold)}` }}
        />
      </section>

      <section className="panel panel--wide" aria-labelledby="agent-events-heading">
        <h2 id="agent-events-heading">Events</h2>
        <EventTable events={detail.events} label={`Events of agent ${agent.id}`} />
      </section>

      <section className="panel panel--wide" aria-labelledby="agent-provenance-heading">
        <h2 id="agent-provenance-heading">Provenance</h2>
        <dl className="facts">
          <div>
            <dt>Experiment and run</dt>
            <dd>
              {provenance.experimentId}, run {formatCount(provenance.run)}
            </dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{provenance.seed}</dd>
          </div>
          <div>
            <dt>Methodology</dt>
            <dd>{provenance.methodology}</dd>
          </div>
          <div>
            <dt>Code version</dt>
            <dd>{provenance.codeVersion}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

/** One agent: its record, its evidence against the threshold, its events and where it came from. */
export function AgentView({ agentId }: { readonly agentId: string }) {
  const load = useCallback<ResearchLoad<ResearchAgentDetail>>(
    (api, signal) => api.researchAgent(agentId, signal),
    [agentId],
  );
  return (
    <ResearchLayout
      view="agent"
      title={`Agent ${agentId}`}
      load={load}
      notFound="The research data shown has no agent with this id."
    >
      {(detail) => <Agent detail={detail} />}
    </ResearchLayout>
  );
}
