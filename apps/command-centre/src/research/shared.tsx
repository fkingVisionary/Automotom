import type {
  ResearchAgentState,
  ResearchDataSource,
  ResearchEvent,
  ResearchExperiment,
  ResearchStrategyType,
} from "@ecosystem/contracts";

import { StatusBadge } from "../ui/StatusBadge.js";

import type { SeriesTone } from "./charts.js";
import { formatCount, formatDay } from "./format.js";
import {
  ACTOR_LABELS,
  EVENT_LABELS,
  REASON_LABELS,
  STATE_LABELS,
  STATE_TONES,
  STATUS_LABELS,
  STATUS_TONES,
} from "./labels.js";
import { agentFragment } from "./routes.js";

// Pieces that several research views use.

/** The colour of each agent state in charts. */
export const STATE_SERIES: Readonly<Record<ResearchAgentState, SeriesTone>> = {
  qualifying: "qualifying",
  qualified: "qualified",
  suspended: "suspended",
  rejected: "rejected",
  retired: "retired",
};

/** The colour of each true type in charts. */
export const TYPE_SERIES: Readonly<Record<ResearchStrategyType, SeriesTone>> = {
  skilled: "type-1",
  "no-skill": "type-2",
  "negative-skill": "type-3",
  "tail-seller": "type-4",
  "hidden-tail-seller": "type-5",
  decaying: "type-6",
  "beta-in-disguise": "type-7",
  "smoothed-marks": "type-8",
  "cost-heavy": "type-9",
};

export function StateBadge({ state }: { readonly state: ResearchAgentState }) {
  return <StatusBadge tone={STATE_TONES[state]} label={STATE_LABELS[state]} />;
}

export function AgentLink({ agentId }: { readonly agentId: string }) {
  return <a href={agentFragment(agentId)}>{agentId}</a>;
}

/** A count as a fact with a large figure. */
export function Tile({ term, value }: { readonly term: string; readonly value: number }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{formatCount(value)}</dd>
    </div>
  );
}

export function EventTable({
  events,
  label,
}: {
  readonly events: readonly ResearchEvent[];
  /** What the table lists, for assistive technology. */
  readonly label: string;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <caption className="visually-hidden">{label}</caption>
        <thead>
          <tr>
            <th scope="col" className="number">
              Day
            </th>
            <th scope="col">Event</th>
            <th scope="col">Agent</th>
            <th scope="col" className="number">
              Run
            </th>
            <th scope="col">Reason</th>
            <th scope="col">By</th>
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td className="number">{formatCount(event.day)}</td>
              <td>{EVENT_LABELS[event.kind]}</td>
              <td>{event.agentId === null ? "None" : <AgentLink agentId={event.agentId} />}</td>
              <td className="number">{formatCount(event.run)}</td>
              <td>{event.reason === null ? "None given" : REASON_LABELS[event.reason]}</td>
              <td>{ACTOR_LABELS[event.actor]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ExperimentFacts({
  experiment,
  source,
  columns = false,
}: {
  readonly experiment: ResearchExperiment;
  /** Where the figures come from: a simulated run's agents were specified, not drawn. */
  readonly source: ResearchDataSource;
  /** Lays the facts out side by side, for a wide panel. */
  readonly columns?: boolean;
}) {
  return (
    <dl className={columns ? "facts facts--columns" : "facts"}>
      <div>
        <dt>Status</dt>
        <dd>
          <StatusBadge
            tone={STATUS_TONES[experiment.status]}
            label={STATUS_LABELS[experiment.status]}
          />
        </dd>
      </div>
      <div>
        <dt>Progress</dt>
        <dd>
          {formatDay(experiment.day)} of {formatCount(experiment.horizonDays)}
        </dd>
      </div>
      <div>
        <dt>Cohort</dt>
        <dd>
          {formatCount(experiment.cohortSize)} {experiment.cohortSize === 1 ? "agent" : "agents"}{" "}
          {source === "mock" ? "drawn at the start of" : "specified in advance, in"}{" "}
          {experiment.runs === 1
            ? "one seeded run"
            : `each of ${formatCount(experiment.runs)} seeded runs`}
        </dd>
      </div>
      <div>
        <dt>Gate</dt>
        <dd>{experiment.gate}</dd>
      </div>
      <div>
        <dt>Seed</dt>
        <dd>{experiment.seed}</dd>
      </div>
      <div>
        <dt>Methodology</dt>
        <dd>{experiment.methodology}</dd>
      </div>
      <div>
        <dt>Code version</dt>
        <dd>{experiment.codeVersion}</dd>
      </div>
      <div>
        <dt>Pre-registration</dt>
        <dd>{experiment.preRegistration ?? "None"}</dd>
      </div>
    </dl>
  );
}
