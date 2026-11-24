import { RESEARCH_AGENT_STATES, type ResearchSummary } from "@ecosystem/contracts";

import { BarChart } from "../charts.js";
import {
  COUNT_RESOLUTION,
  formatCount,
  formatCountOf,
  formatEvidence,
  formatPowerOfTen,
} from "../format.js";
import { STATE_LABELS } from "../labels.js";
import { ResearchLayout } from "../layout.js";
import { STATE_SERIES } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadSummary: ResearchLoad<ResearchSummary> = (api, signal) => api.researchSummary(signal);

/** Where a positive threshold lies among the powers of ten, such as "between 10³ and 10⁴". */
function decade(threshold: number): string {
  const exponent = Math.floor(Math.log10(threshold));
  if (10 ** exponent === threshold) {
    return `exactly ${formatPowerOfTen(exponent)}`;
  }
  return `between ${formatPowerOfTen(exponent)} and ${formatPowerOfTen(exponent + 1)}`;
}

/** A band of evidence, such as "10²–10³"; the outermost bands are open. */
function bandLabel(fromLog10: number, toLog10: number, first: boolean, last: boolean): string {
  if (first) {
    return `< ${formatPowerOfTen(toLog10)}`;
  }
  if (last) {
    return `≥ ${formatPowerOfTen(fromLog10)}`;
  }
  return `${formatPowerOfTen(fromLog10)}–${formatPowerOfTen(toLog10)}`;
}

function Evidence({ summary }: { readonly summary: ResearchSummary }) {
  const { distribution, timeToVerdict, threshold } = summary.evidence;
  const bands = distribution.map((band, index) =>
    bandLabel(band.fromLog10, band.toLog10, index === 0, index === distribution.length - 1),
  );
  const qualifications = timeToVerdict.reduce((sum, band) => sum + band.qualified, 0);
  const rejections = timeToVerdict.reduce((sum, band) => sum + band.rejected, 0);
  return (
    <div className="research-grid">
      <section className="panel panel--wide" aria-labelledby="evidence-distribution-heading">
        <h2 id="evidence-distribution-heading">Evidence held now</h2>
        <p>
          An agent qualifies when its evidence (its e-value) reaches {formatEvidence(threshold)},{" "}
          {decade(threshold)}.
        </p>
        <BarChart
          text={{
            title: "Agents by evidence held, in each state",
            summary: `${formatCountOf(summary.counts.total, "agent", "agents")} by the evidence they hold, in bands of powers of ten; the threshold is ${formatEvidence(threshold)}.`,
            yTitle: "agents",
            xTitle: "evidence (e-value)",
          }}
          categories={bands}
          series={RESEARCH_AGENT_STATES.map((state) => ({
            label: STATE_LABELS[state],
            tone: STATE_SERIES[state],
            values: distribution.map((band) => band.byState[state]),
          }))}
          formatY={formatCount}
          resolution={COUNT_RESOLUTION}
          stacked
        />
      </section>
      <section className="panel panel--wide" aria-labelledby="evidence-verdicts-heading">
        <h2 id="evidence-verdicts-heading">Time to a verdict</h2>
        <BarChart
          text={{
            title: "Days from creation to qualification or rejection",
            summary: `${formatCountOf(qualifications, "qualification", "qualifications")} and ${formatCountOf(rejections, "rejection", "rejections")}, by how many days after its creation each agent reached its verdict.`,
            yTitle: "agents",
            xTitle: "days after creation",
          }}
          categories={timeToVerdict.map(
            (band) => `${formatCount(band.fromDay)}–${formatCount(band.toDay)}`,
          )}
          series={[
            {
              label: "Qualified",
              tone: "qualified",
              values: timeToVerdict.map((band) => band.qualified),
            },
            {
              label: "Rejected",
              tone: "rejected",
              values: timeToVerdict.map((band) => band.rejected),
            },
          ]}
          formatY={formatCount}
          resolution={COUNT_RESOLUTION}
        />
      </section>
    </div>
  );
}

/** How much evidence the agents hold, and how long verdicts take. */
export function EvidenceView() {
  return (
    <ResearchLayout view="evidence" title="Evidence" load={loadSummary}>
      {(summary) => <Evidence summary={summary} />}
    </ResearchLayout>
  );
}
