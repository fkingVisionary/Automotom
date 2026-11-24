import {
  RESEARCH_AGENT_STATES,
  RESEARCH_STRATEGY_TYPES,
  type ResearchAgentList,
  type ResearchAgentState,
  type ResearchAgentSummary,
  type ResearchStrategyType,
} from "@ecosystem/contracts";
import { useId, useState } from "react";

import {
  formatCount,
  formatCountOf,
  formatEvidence,
  formatReturn,
  formatSharpe,
} from "../format.js";
import { STATE_LABELS, TYPE_LABELS } from "../labels.js";
import { ResearchLayout } from "../layout.js";
import { AgentLink, StateBadge } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadAgents: ResearchLoad<ResearchAgentList> = (api, signal) => api.researchAgents(signal);

const SORTS = {
  evidence: {
    label: "Evidence, highest first",
    caption: "evidence, highest first",
    compare: (a: ResearchAgentSummary, b: ResearchAgentSummary) => b.evidence - a.evidence,
  },
  return: {
    label: "Return, highest first",
    caption: "return, highest first",
    compare: (a: ResearchAgentSummary, b: ResearchAgentSummary) =>
      b.cumulativeReturn - a.cumulativeReturn,
  },
  sharpe: {
    label: "Sharpe ratio, highest first",
    caption: "Sharpe ratio, highest first",
    compare: (a: ResearchAgentSummary, b: ResearchAgentSummary) => b.sharpe - a.sharpe,
  },
  observed: {
    label: "Days observed, most first",
    caption: "days observed, most first",
    compare: (a: ResearchAgentSummary, b: ResearchAgentSummary) => b.observedDays - a.observedDays,
  },
  id: {
    label: "Agent",
    caption: "in order of agent id",
    compare: (a: ResearchAgentSummary, b: ResearchAgentSummary) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  },
} as const;

type SortKey = keyof typeof SORTS;

/** `value` if it is one of `options`, else `fallback`: what a <select> gives is only a string. */
function oneOf<TValue extends string>(
  value: string,
  options: readonly TValue[],
  fallback: TValue,
): TValue {
  return options.find((option) => option === value) ?? fallback;
}

function AgentTable({ list }: { readonly list: ResearchAgentList }) {
  const [state, setState] = useState<ResearchAgentState | "all">("all");
  const [type, setType] = useState<ResearchStrategyType | "all">("all");
  const [sort, setSort] = useState<SortKey>("evidence");
  const id = useId();
  const rows = list.agents
    .filter(
      (agent) =>
        (state === "all" || agent.state === state) && (type === "all" || agent.type === type),
    )
    .sort(SORTS[sort].compare);
  return (
    <section className="panel panel--wide" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>
        {formatCount(rows.length)} of {formatCountOf(list.agents.length, "agent", "agents")} in run{" "}
        {formatCount(list.run)} of {list.experimentId}
      </h2>
      <div className="filters">
        <label>
          State
          <select
            value={state}
            onChange={(event) => {
              setState(
                oneOf<ResearchAgentState | "all">(
                  event.target.value,
                  [...RESEARCH_AGENT_STATES, "all"],
                  "all",
                ),
              );
            }}
          >
            <option value="all">Every state</option>
            {RESEARCH_AGENT_STATES.map((value) => (
              <option key={value} value={value}>
                {STATE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          True type
          <select
            value={type}
            onChange={(event) => {
              setType(
                oneOf<ResearchStrategyType | "all">(
                  event.target.value,
                  [...RESEARCH_STRATEGY_TYPES, "all"],
                  "all",
                ),
              );
            }}
          >
            <option value="all">Every type</option>
            {RESEARCH_STRATEGY_TYPES.map((value) => (
              <option key={value} value={value}>
                {TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Order
          <select
            value={sort}
            onChange={(event) => {
              setSort(oneOf(event.target.value, Object.keys(SORTS) as SortKey[], "evidence"));
            }}
          >
            {(Object.keys(SORTS) as SortKey[]).map((key) => (
              <option key={key} value={key}>
                {SORTS[key].label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">Research agents, {SORTS[sort].caption}</caption>
          <thead>
            <tr>
              <th scope="col">Agent</th>
              <th scope="col">True type</th>
              <th scope="col">State</th>
              <th scope="col" className="number">
                Generation
              </th>
              <th scope="col" className="number">
                Days observed
              </th>
              <th scope="col" className="number">
                Return
              </th>
              <th scope="col" className="number">
                Sharpe
              </th>
              <th scope="col" className="number">
                Evidence
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((agent) => (
              <tr key={agent.id}>
                <th scope="row">
                  <AgentLink agentId={agent.id} />
                </th>
                <td>{TYPE_LABELS[agent.type]}</td>
                <td>
                  <StateBadge state={agent.state} />
                </td>
                <td className="number">{formatCount(agent.generation)}</td>
                <td className="number">{formatCount(agent.observedDays)}</td>
                <td className="number">{formatReturn(agent.cumulativeReturn)}</td>
                <td className="number">{formatSharpe(agent.sharpe)}</td>
                <td className="number">{formatEvidence(agent.evidence)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/*
        One region, there from the start, says what the filters leave: a
        screen reader hears it without leaving the control. It is seen only
        when nothing is left.
      */}
      <p role="status" className={rows.length === 0 ? undefined : "visually-hidden"}>
        {rows.length === 0
          ? "No agent is in this state and of this type."
          : `${formatCount(rows.length)} of ${formatCountOf(list.agents.length, "agent", "agents")} shown.`}
      </p>
      <p className="research__note">
        Evidence is an agent&apos;s e-value: it qualifies when its evidence reaches{" "}
        {formatEvidence(list.threshold)}. Its true type is known because it is simulated.
      </p>
    </section>
  );
}

/** Every agent of the run shown, to filter, order and open. */
export function AgentsView() {
  return (
    <ResearchLayout view="agents" title="Research agents" load={loadAgents}>
      {(list) => <AgentTable list={list} />}
    </ResearchLayout>
  );
}
