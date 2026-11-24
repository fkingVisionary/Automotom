import {
  RESEARCH_AGENT_STATES,
  RESEARCH_STRATEGY_TYPES,
  type ResearchSummary,
} from "@ecosystem/contracts";

import { StackedAreaChart } from "../charts.js";
import { COUNT_RESOLUTION, formatCount, formatShare } from "../format.js";
import { STATE_LABELS, TYPE_LABELS } from "../labels.js";
import { ResearchLayout } from "../layout.js";
import { TYPE_SERIES } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadSummary: ResearchLoad<ResearchSummary> = (api, signal) => api.researchSummary(signal);

function Strategies({ summary }: { readonly summary: ResearchSummary }) {
  const { byType, overTime, admissions } = summary.strategies;
  return (
    <div className="research-grid">
      <section className="panel panel--wide" aria-labelledby="strategies-types-heading">
        <h2 id="strategies-types-heading">Agents by true type</h2>
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">Agents of each true type, by state</caption>
            <thead>
              <tr>
                <th scope="col">True type</th>
                <th scope="col" className="number">
                  Agents
                </th>
                {RESEARCH_AGENT_STATES.map((state) => (
                  <th scope="col" className="number" key={state}>
                    {STATE_LABELS[state]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {byType.map(({ type, byState }) => (
                <tr key={type}>
                  <th scope="row">{TYPE_LABELS[type]}</th>
                  <td className="number">
                    {formatCount(
                      RESEARCH_AGENT_STATES.reduce((sum, state) => sum + byState[state], 0),
                    )}
                  </td>
                  {RESEARCH_AGENT_STATES.map((state) => (
                    <td className="number" key={state}>
                      {formatCount(byState[state])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel panel--wide" aria-labelledby="strategies-time-heading">
        <h2 id="strategies-time-heading">Active agents over time</h2>
        <StackedAreaChart
          text={{
            title: "Active agents of each true type over time",
            summary: `Qualifying and qualified agents of each true type, from day ${formatCount(overTime[0]?.day ?? 0)} to day ${formatCount(overTime.at(-1)?.day ?? 0)}.`,
            yTitle: "active agents",
            xTitle: "simulated day",
          }}
          points={overTime.map((point) => point.day)}
          series={RESEARCH_STRATEGY_TYPES.map((type) => ({
            label: TYPE_LABELS[type],
            tone: TYPE_SERIES[type],
            values: overTime.map((point) => point.byType[type]),
          }))}
          formatX={formatCount}
          formatY={formatCount}
          resolution={COUNT_RESOLUTION}
        />
      </section>

      <section className="panel panel--wide" aria-labelledby="strategies-admissions-heading">
        <h2 id="strategies-admissions-heading">Qualified agents across runs</h2>
        <p>
          {admissions.runs === 1
            ? `Every agent that qualified in the experiment's one run, by its true type.${admissions.runsWithoutAdmission === 1 ? " The run qualified no one." : ""}`
            : `Every agent that qualified in the experiment's ${formatCount(admissions.runs)} runs, by its true type. ${formatCount(admissions.runsWithoutAdmission)} of the runs qualified no one.`}
        </p>
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">
              Qualified agents across runs, by true type
            </caption>
            <thead>
              <tr>
                <th scope="col">True type</th>
                <th scope="col" className="number">
                  Qualified
                </th>
                <th scope="col" className="number">
                  Pooled share
                </th>
                <th scope="col" className="number">
                  Run-averaged share
                </th>
              </tr>
            </thead>
            <tbody>
              {admissions.byType.map((row) => (
                <tr key={row.type}>
                  <th scope="row">{TYPE_LABELS[row.type]}</th>
                  <td className="number">{formatCount(row.admitted)}</td>
                  <td className="number">{formatShare(row.pooledShare)}</td>
                  <td className="number">{formatShare(row.runAveragedShare)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="research__note">
          The pooled share is the type&apos;s part of all qualifications across runs. The
          run-averaged share is the mean over runs of its part of each run&apos;s qualifications,
          where a run that qualified no one counts as zero.
        </p>
      </section>
    </div>
  );
}

/** What the agents are, by their true type, and which types qualify. */
export function StrategiesView() {
  return (
    <ResearchLayout view="strategies" title="Strategy distribution" load={loadSummary}>
      {(summary) => <Strategies summary={summary} />}
    </ResearchLayout>
  );
}
