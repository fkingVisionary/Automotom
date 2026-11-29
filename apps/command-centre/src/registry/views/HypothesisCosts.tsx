import type { HypothesisCosts, Resources } from "@ecosystem/contracts";

import { formatCount } from "../../research/format.js";
import { COST_ACTIVITY_LABELS, COST_STAGE_LABELS } from "../hypothesis-labels.js";

// Criterion 12 (V17): what a hypothesis mandate's research consumed, as the
// ledger records it. Dollars are only what priced providers were reserved;
// the operational measures are shown beside them, so that $0 never reads as
// costing nothing.

const DECIMAL = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** Dollars to four places; a spend too small to show is never shown as $0.0000. */
const dollars = (usd: number): string =>
  usd > 0 && usd < 0.00005 ? "under $0.0001" : `$${usd.toFixed(4)}`;
const megabytes = (bytes: number): string => `${DECIMAL.format(bytes / 1_000_000)} MB`;
const seconds = (milliseconds: number): string => `${DECIMAL.format(milliseconds / 1000)} s`;
const average = (value: number): string => DECIMAL.format(value);

/** One row's figures: dollars, calls, data, source time, attempts, worker time. */
function Figures({
  resources,
  count,
}: {
  readonly resources: Resources;
  readonly count: (value: number) => string;
}) {
  return (
    <>
      <td className="number">{dollars(resources.usd)}</td>
      <td className="number">{count(resources.calls)}</td>
      <td className="number">{megabytes(resources.bytes)}</td>
      <td className="number">{seconds(resources.sourceMilliseconds)}</td>
      <td className="number">{count(resources.attempts)}</td>
      <td className="number">{seconds(resources.workerMilliseconds)}</td>
    </>
  );
}

function FigureHeadings() {
  return (
    <>
      <th scope="col" className="number">
        Dollars
      </th>
      <th scope="col" className="number">
        Provider calls
      </th>
      <th scope="col" className="number">
        Data received
      </th>
      <th scope="col" className="number">
        Source time
      </th>
      <th scope="col" className="number">
        Worker attempts
      </th>
      <th scope="col" className="number">
        Worker time
      </th>
    </>
  );
}

export function HypothesisCostTables({ costs }: { readonly costs: HypothesisCosts }) {
  const { total } = costs;
  return (
    <>
      <h3>Research costs</h3>
      <p className="research__note">
        {total.pricedCalls === 0
          ? "No priced provider has been called, so the dollars are $0. That is not zero cost: the provider calls, data, source time, worker attempts and worker time are what the research consumed."
          : `${formatCount(total.pricedCalls)} priced provider calls were reserved ${dollars(total.usd)} against the budget. The provider calls, data, source time, worker attempts and worker time are what the research consumed besides.`}
      </p>
      <p className="research__note">
        {`In all: ${formatCount(total.calls)} provider calls (${formatCount(total.failedCalls)} without an answer, ${formatCount(total.refusedCalls)} answered with an error), ${megabytes(total.bytes)} received, ${formatCount(total.experiments)} experiments and ${formatCount(total.attempts)} worker attempts, counted and verifying.`}
      </p>
      <div className="table-scroll">
        <table className="data-table">
          <caption>
            Per hypothesis reaching each stage: everything consumed up to and including that stage,
            divided by the hypotheses that reached it
          </caption>
          <thead>
            <tr>
              <th scope="col">Stage</th>
              <th scope="col" className="number">
                Hypotheses
              </th>
              <FigureHeadings />
            </tr>
          </thead>
          <tbody>
            {costs.stages.map((entry) => (
              <tr key={entry.stage}>
                <th scope="row">{COST_STAGE_LABELS[entry.stage]}</th>
                <td className="number">{formatCount(entry.hypotheses)}</td>
                {entry.perHypothesis === null ? (
                  <td colSpan={6}>None has reached this stage</td>
                ) : (
                  <Figures resources={entry.perHypothesis} count={average} />
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {costs.activities.length === 0 ? (
        <p className="research__note">No experiment has run yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <caption>By activity, as the ledger records it</caption>
            <thead>
              <tr>
                <th scope="col">Activity</th>
                <th scope="col">Serves</th>
                <th scope="col" className="number">
                  Experiments
                </th>
                <FigureHeadings />
              </tr>
            </thead>
            <tbody>
              {costs.activities.map((entry) => (
                <tr key={entry.activity}>
                  <th scope="row">{COST_ACTIVITY_LABELS[entry.activity]}</th>
                  <td>{entry.stage === null ? "No stage" : COST_STAGE_LABELS[entry.stage]}</td>
                  <td className="number">{formatCount(entry.resources.experiments)}</td>
                  <Figures resources={entry.resources} count={formatCount} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td />
                <td className="number">{formatCount(total.experiments)}</td>
                <Figures resources={total} count={formatCount} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
