import { RESEARCH_AGENT_STATES, type ResearchSummary } from "@ecosystem/contracts";

import { StackedAreaChart } from "../charts.js";
import { COUNT_RESOLUTION, formatCount, formatCountOf } from "../format.js";
import { STATE_LABELS } from "../labels.js";
import { ResearchLayout } from "../layout.js";
import { RESEARCH_FRAGMENTS } from "../routes.js";
import { EventTable, ExperimentFacts, STATE_SERIES, Tile } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadSummary: ResearchLoad<ResearchSummary> = (api, signal) => api.researchSummary(signal);

function Summary({ summary }: { readonly summary: ResearchSummary }) {
  const { counts, experiment } = summary;
  const today = counts.byState;
  return (
    <>
      <p className="research__lead">
        Environment A is research only. Its agents are simulated strategies whose true type is
        known, and it holds no capital. A research qualification carries no authority, eligibility
        or claim on capital.
      </p>
      <div className="research-grid">
        <section className="panel panel--wide" aria-labelledby="research-counts-heading">
          <h2 id="research-counts-heading">
            Agents in run {formatCount(summary.run)} of {experiment.name}
          </h2>
          <dl className="tiles">
            <Tile term="Total" value={counts.total} />
            <Tile term="Active" value={counts.active} />
            {RESEARCH_AGENT_STATES.map((state) => (
              <Tile key={state} term={STATE_LABELS[state]} value={today[state]} />
            ))}
          </dl>
          <p className="research__note">Active agents are those qualifying or qualified.</p>
        </section>

        <section className="panel panel--wide" aria-labelledby="research-population-heading">
          <h2 id="research-population-heading">Population</h2>
          <StackedAreaChart
            text={{
              title: "Agents in each state over time",
              summary: `By simulated day ${formatCount(experiment.day)}, ${formatCountOf(counts.total, "agent", "agents")}: ${RESEARCH_AGENT_STATES.map((state) => `${formatCount(today[state])} ${STATE_LABELS[state].toLowerCase()}`).join(", ")}.`,
              yTitle: "agents",
              xTitle: "simulated day",
            }}
            points={summary.population.map((point) => point.day)}
            series={RESEARCH_AGENT_STATES.map((state) => ({
              label: STATE_LABELS[state],
              tone: STATE_SERIES[state],
              values: summary.population.map((point) => point.byState[state]),
            }))}
            formatX={formatCount}
            formatY={formatCount}
            resolution={COUNT_RESOLUTION}
          />
        </section>

        {(window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") && (
          <section className="panel panel--wide" aria-labelledby="observations-heading">
            <h2 id="observations-heading">OSIRIS observations</h2>
            <p>Requires the local observation server on this device.</p>
            <a href="http://127.0.0.1:4357/" target="_blank" rel="noopener noreferrer">
              Open earthquake map and market control (new tab)
            </a>
          </section>
        )}

        <section className="panel panel--wide" aria-labelledby="research-recent-heading">
          <h2 id="research-recent-heading">Recent events</h2>
          <EventTable events={summary.recentEvents} label="The newest events" />
          <p>
            <a href={RESEARCH_FRAGMENTS.events}>Events and failures</a>
          </p>
        </section>

        <section className="panel panel--wide" aria-labelledby="research-experiment-heading">
          <h2 id="research-experiment-heading">{experiment.name}</h2>
          <ExperimentFacts experiment={experiment} source={summary.dataSet.source} columns />
        </section>
      </div>
    </>
  );
}

/** The research dashboard's first view: the population at a glance. */
export function SummaryView() {
  return (
    <ResearchLayout view="summary" title="Research ecosystem" load={loadSummary}>
      {(summary) => <Summary summary={summary} />}
    </ResearchLayout>
  );
}
