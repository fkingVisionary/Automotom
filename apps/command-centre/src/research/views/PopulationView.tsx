import type { ResearchSummary } from "@ecosystem/contracts";

import { BarChart } from "../charts.js";
import { COUNT_RESOLUTION, formatCount, formatCountOf } from "../format.js";
import { ResearchLayout } from "../layout.js";
import { Tile } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadSummary: ResearchLoad<ResearchSummary> = (api, signal) => api.researchSummary(signal);

function Population({ summary }: { readonly summary: ResearchSummary }) {
  const { changes } = summary;
  const total = (key: "created" | "qualified" | "rejected" | "retired"): number =>
    changes.reduce((sum, period) => sum + period[key], 0);
  return (
    <div className="research-grid">
      <section className="panel panel--wide" aria-labelledby="population-totals-heading">
        <h2 id="population-totals-heading">Since the start of run {formatCount(summary.run)}</h2>
        <dl className="tiles">
          <Tile term="Created" value={total("created")} />
          <Tile term="Qualified" value={total("qualified")} />
          <Tile term="Rejected" value={total("rejected")} />
          <Tile term="Retired" value={total("retired")} />
        </dl>
      </section>
      <section className="panel panel--wide" aria-labelledby="population-changes-heading">
        <h2 id="population-changes-heading">Changes in each period</h2>
        <BarChart
          text={{
            title: "Agents created, qualified, rejected and retired in each period",
            summary: `In ${formatCountOf(changes.length, "period", "periods")}: ${formatCountOf(total("created"), "agent", "agents")} created, ${formatCount(total("qualified"))} qualified, ${formatCount(total("rejected"))} rejected and ${formatCount(total("retired"))} retired.`,
            yTitle: "agents",
            xTitle: "simulated days",
          }}
          categories={changes.map(
            (period) => `${formatCount(period.fromDay)}–${formatCount(period.toDay)}`,
          )}
          series={[
            { label: "Created", tone: "created", values: changes.map((period) => period.created) },
            {
              label: "Qualified",
              tone: "qualified",
              values: changes.map((period) => period.qualified),
            },
            {
              label: "Rejected",
              tone: "rejected",
              values: changes.map((period) => period.rejected),
            },
            {
              label: "Retired",
              tone: "retired",
              values: changes.map((period) => period.retired),
            },
          ]}
          formatY={formatCount}
          resolution={COUNT_RESOLUTION}
        />
      </section>
    </div>
  );
}

/** How the population changed, period by period. */
export function PopulationView() {
  return (
    <ResearchLayout view="population" title="Population changes" load={loadSummary}>
      {(summary) => <Population summary={summary} />}
    </ResearchLayout>
  );
}
