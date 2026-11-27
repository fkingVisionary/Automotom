import { STRATEGY_KINDS, type StrategyList } from "@ecosystem/contracts";

import { formatCount } from "../../research/format.js";
import { formatDateAndTime } from "../../ui/time.js";
import { RegistryLayout } from "../layout.js";
import { strategyFragment } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

const loadStrategies: RegistryLoad<StrategyList> = (api, signal) => api.strategies(signal);

/** The strategy registry: every strategy, its latest version and the agents that hold it. */
export function StrategiesView() {
  return (
    <RegistryLayout title="Strategies" load={loadStrategies}>
      {({ strategies }) => (
        <section className="panel panel--wide" aria-labelledby="strategies-heading">
          <h2 id="strategies-heading">Registered strategies</h2>
          <p className="research__note">
            A strategy version is immutable: its definition is stored with the SHA-256 of its
            canonical JSON, and a change is a new version.
          </p>
          {strategies.length === 0 ? (
            <p role="status">No strategy is registered yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <caption className="visually-hidden">Registered strategies</caption>
                <thead>
                  <tr>
                    <th scope="col">Strategy</th>
                    <th scope="col">Latest kind</th>
                    <th scope="col" className="number">
                      Versions
                    </th>
                    <th scope="col" className="number">
                      Agents
                    </th>
                    <th scope="col">Latest hash</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {strategies.map((strategy) => (
                    <tr key={strategy.id}>
                      <th scope="row">
                        <a href={strategyFragment(strategy.id)}>{strategy.slug}</a>
                        <span className="registry__name"> {strategy.name}</span>
                      </th>
                      <td>{STRATEGY_KINDS[strategy.latestVersion.kind].label}</td>
                      <td className="number">{formatCount(strategy.versionCount)}</td>
                      <td className="number">{formatCount(strategy.agentCount)}</td>
                      <td>
                        <code title={strategy.latestVersion.contentHash}>
                          {strategy.latestVersion.contentHash.slice(0, 12)}…
                        </code>
                      </td>
                      <td>{formatDateAndTime(strategy.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </RegistryLayout>
  );
}
