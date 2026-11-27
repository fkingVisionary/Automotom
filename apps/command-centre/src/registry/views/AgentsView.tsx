import {
  AGENT_STATUSES,
  type AgentPage,
  type AgentRegistrySummary,
  type AgentStatus,
} from "@ecosystem/contracts";
import { useCallback, useId, useRef, useState } from "react";

import { formatCount, formatCountOf } from "../../research/format.js";
import { Button } from "../../ui/Button.js";
import { PageHeading } from "../../ui/PageHeading.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import { STATUS_LABELS, STATUS_TONES } from "../labels.js";
import { Data, RegistryNote } from "../layout.js";
import { agentFragment, strategyFragment } from "../routes.js";
import { useRegistry, type RegistryLoad } from "../useRegistry.js";

/** Rows per page: the API's limit is 100, and 50 keep the page readable. */
export const AGENTS_PER_PAGE = 50;

const loadSummary: RegistryLoad<AgentRegistrySummary> = (api, signal) =>
  api.registrySummary(signal);

function Summary({ summary }: { readonly summary: AgentRegistrySummary }) {
  const id = useId();
  return (
    <section className="panel panel--wide" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>
        {formatCountOf(summary.total, "agent", "agents")} in the registry
      </h2>
      <dl className="tiles">
        {AGENT_STATUSES.map((status) => (
          <div key={status}>
            <dt>{STATUS_LABELS[status]}</dt>
            <dd>{formatCount(summary.byStatus[status])}</dd>
          </div>
        ))}
        <div>
          <dt>Generations</dt>
          <dd>{formatCount(summary.byGeneration.length)}</dd>
        </div>
        <div>
          <dt>Strategies</dt>
          <dd>{formatCount(summary.strategies)}</dd>
        </div>
        <div>
          <dt>Strategy versions</dt>
          <dd>{formatCount(summary.strategyVersions)}</dd>
        </div>
      </dl>
    </section>
  );
}

function AgentTable({ page, label }: { readonly page: AgentPage; readonly label: string }) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <caption className="visually-hidden">{label}</caption>
        <thead>
          <tr>
            <th scope="col" className="number">
              No.
            </th>
            <th scope="col">Agent</th>
            <th scope="col">Status</th>
            <th scope="col" className="number">
              Generation
            </th>
            <th scope="col">Strategy</th>
            <th scope="col">Created</th>
          </tr>
        </thead>
        <tbody>
          {page.agents.map((agent) => (
            <tr key={agent.id}>
              <td className="number">{formatCount(agent.ordinal)}</td>
              <th scope="row">
                <a href={agentFragment(agent.id)}>{agent.slug}</a>
                <span className="registry__name"> {agent.name}</span>
              </th>
              <td>
                <StatusBadge
                  tone={STATUS_TONES[agent.status]}
                  label={STATUS_LABELS[agent.status]}
                />
              </td>
              <td className="number">{formatCount(agent.generation)}</td>
              <td>
                <a href={strategyFragment(agent.strategy.strategyId)}>
                  {agent.strategy.strategySlug}
                </a>{" "}
                v{formatCount(agent.strategy.versionNumber)}
              </td>
              <td>{formatDateAndTime(agent.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `value` if it is one of `options`, else `fallback`: what a <select> gives is only a string. */
function oneOf<TValue extends string>(
  value: string,
  options: readonly TValue[],
  fallback: TValue,
): TValue {
  return options.find((option) => option === value) ?? fallback;
}

/** The agent registry: counts, then the agents in registry order, a page at a time. */
export function AgentsView() {
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLHeadingElement>(null);
  const summary = useRegistry(loadSummary);
  const [status, setStatus] = useState<AgentStatus | "all">("all");
  // The cursors of the pages before this one, so "Previous page" can go back.
  const [cursors, setCursors] = useState<readonly (number | undefined)[]>([undefined]);
  const after = cursors.at(-1);
  const loadPage = useCallback<RegistryLoad<AgentPage>>(
    (api, signal) =>
      api.agentPage(
        {
          limit: AGENTS_PER_PAGE,
          ...(status === "all" ? {} : { status }),
          ...(after === undefined ? {} : { after }),
        },
        signal,
      ),
    [status, after],
  );
  const page = useRegistry(loadPage);
  const id = useId();
  const pageNumber = cursors.length;
  return (
    <>
      <PageHeading ref={heading}>Agents</PageHeading>
      <RegistryNote />
      <Data state={summary.state} retry={summary.retry} heading={heading}>
        {(data) => <Summary summary={data} />}
      </Data>
      <section className="panel panel--wide" aria-labelledby={`${id}-heading`}>
        <h2 id={`${id}-heading`} tabIndex={-1} ref={section}>
          Registry, page {formatCount(pageNumber)}
        </h2>
        <div className="filters">
          <label>
            Status
            <select
              value={status}
              onChange={(event) => {
                setStatus(
                  oneOf<AgentStatus | "all">(event.target.value, [...AGENT_STATUSES, "all"], "all"),
                );
                setCursors([undefined]);
              }}
            >
              <option value="all">Every status</option>
              {AGENT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Data state={page.state} retry={page.retry} heading={heading}>
          {(data) => (
            <>
              <p role="status">
                {data.total === 0
                  ? status === "all"
                    ? "The registry has no agents yet."
                    : "No agent has this status."
                  : `${formatCount(data.agents.length)} of ${formatCountOf(data.total, "agent", "agents")} shown, in registry order.`}
              </p>
              {data.agents.length === 0 ? null : (
                <AgentTable page={data} label={`Agents, page ${formatCount(pageNumber)}`} />
              )}
              <div className="pager">
                {pageNumber > 1 ? (
                  <Button
                    onPress={() => {
                      // The button goes while the page is read: the focus goes to the section first.
                      section.current?.focus();
                      setCursors((previous) => previous.slice(0, -1));
                    }}
                  >
                    Previous page
                  </Button>
                ) : null}
                {data.nextAfter === null ? null : (
                  <Button
                    onPress={() => {
                      const next = data.nextAfter;
                      if (next !== null) {
                        section.current?.focus();
                        setCursors((previous) => [...previous, next]);
                      }
                    }}
                  >
                    Next page
                  </Button>
                )}
              </div>
            </>
          )}
        </Data>
      </section>
    </>
  );
}
