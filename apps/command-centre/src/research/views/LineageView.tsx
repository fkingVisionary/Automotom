import type { ResearchAgentList, ResearchAgentSummary } from "@ecosystem/contracts";

import { formatCount, formatShare } from "../format.js";
import { TYPE_LABELS } from "../labels.js";
import { ResearchLayout } from "../layout.js";
import { AgentLink, StateBadge } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadAgents: ResearchLoad<ResearchAgentList> = (api, signal) => api.researchAgents(signal);

type Children = ReadonlyMap<string, readonly ResearchAgentSummary[]>;

function Node({
  agent,
  children,
}: {
  readonly agent: ResearchAgentSummary;
  readonly children: Children;
}) {
  const offspring = children.get(agent.id) ?? [];
  return (
    <li>
      <span className="lineage__agent">
        <AgentLink agentId={agent.id} />
        <span>{TYPE_LABELS[agent.type]}</span>
        <StateBadge state={agent.state} />
        <span className="lineage__generation">generation {formatCount(agent.generation)}</span>
      </span>
      {offspring.length === 0 ? null : (
        <ul>
          {offspring.map((child) => (
            <Node key={child.id} agent={child} children={children} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Everyone in a lineage: the agent and all its descendants. */
function membersOf(agent: ResearchAgentSummary, children: Children): ResearchAgentSummary[] {
  return [agent, ...(children.get(agent.id) ?? []).flatMap((child) => membersOf(child, children))];
}

function Lineage({ list }: { readonly list: ResearchAgentList }) {
  const children = new Map<string, ResearchAgentSummary[]>();
  for (const agent of list.agents) {
    if (agent.parentId !== null) {
      children.set(agent.parentId, [...(children.get(agent.parentId) ?? []), agent]);
    }
  }
  const roots = list.agents.filter((agent) => agent.parentId === null && children.has(agent.id));
  const alone = list.agents.filter((agent) => agent.parentId === null && !children.has(agent.id));
  return (
    <div className="research-grid">
      <section className="panel panel--wide" aria-labelledby="lineage-tree-heading">
        <h2 id="lineage-tree-heading">Lineages</h2>
        <p>
          An offspring is a new agent: it starts with no evidence of its own, whatever its parent
          achieved. {formatCount(alone.length)}{" "}
          {alone.length === 1
            ? "agent from the strategy library has no offspring, and is not shown here."
            : "agents from the strategy library have no offspring, and are not shown here."}
        </p>
        <ul className="lineage">
          {roots.map((root) => (
            <Node key={root.id} agent={root} children={children} />
          ))}
        </ul>
      </section>
      <section className="panel panel--wide" aria-labelledby="lineage-shares-heading">
        <h2 id="lineage-shares-heading">Each lineage&apos;s share</h2>
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">The size of each lineage</caption>
            <thead>
              <tr>
                <th scope="col">First agent</th>
                <th scope="col">True type</th>
                <th scope="col" className="number">
                  Members
                </th>
                <th scope="col" className="number">
                  Active members
                </th>
                <th scope="col" className="number">
                  Share of all agents
                </th>
              </tr>
            </thead>
            <tbody>
              {roots.map((root) => {
                const members = membersOf(root, children);
                const active = members.filter(
                  (member) => member.state === "qualifying" || member.state === "qualified",
                );
                return (
                  <tr key={root.id}>
                    <th scope="row">
                      <AgentLink agentId={root.id} />
                    </th>
                    <td>{TYPE_LABELS[root.type]}</td>
                    <td className="number">{formatCount(members.length)}</td>
                    <td className="number">{formatCount(active.length)}</td>
                    <td className="number">{formatShare(members.length / list.agents.length)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** Who descends from whom. */
export function LineageView() {
  return (
    <ResearchLayout view="lineage" title="Lineage" load={loadAgents}>
      {(list) => <Lineage list={list} />}
    </ResearchLayout>
  );
}
