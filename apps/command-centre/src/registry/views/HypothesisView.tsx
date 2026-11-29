import type { HypothesisDetail, HypothesisTestResult } from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount } from "../../research/format.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import {
  CHALLENGE_LABELS,
  claimText,
  dossierHeadline,
  FAMILY_LABELS,
  HYPOTHESIS_DECISION_LABELS,
  HYPOTHESIS_DECISION_TONES,
  STRUCTURAL_FLAG_LABELS,
  TEST_STAGE_LABELS,
} from "../hypothesis-labels.js";
import { RegistryLayout } from "../layout.js";
import { agentFragment, mandateFragment, REGISTRY_FRAGMENTS } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

const fixed = (value: number | null, digits = 3): string =>
  value === null ? "None" : value.toFixed(digits);

const share = (value: number | null): string =>
  value === null ? "None" : `${(value * 100).toFixed(1)}%`;

/** What a test found, in one line: its statistics, its challenge, its count or its power check. */
function finding(test: HypothesisTestResult): string {
  if (test.challenge !== null) {
    const compared =
      test.challenge.compared === null
        ? ""
        : `; ${formatCount(test.challenge.disagreed ?? 0)} of ${formatCount(test.challenge.compared)} lots disagreed`;
    return `${CHALLENGE_LABELS[test.challenge.kind]}: ${test.challenge.refuted ? "refuted" : "not refuted"} (${test.challenge.reason}${compared})`;
  }
  if (test.power !== null) {
    const minimum =
      test.power.minimumLots === null
        ? "no minimum"
        : `${formatCount(test.power.minimumLots)} lots needed`;
    // Under "known-rest-v1" (V17) a thin-competition claim's check reports its rest of country.
    const rest =
      test.power.rest === undefined || test.power.rest === null
        ? ""
        : `; rest of country ${test.power.rest.known ? "known" : "not known"}: ${test.power.rest.countries
            .map(
              (entry) =>
                `${entry.country} ${formatCount(entry.restLots)} lots outside the claim against ${formatCount(entry.claimLots)} in it`,
            )
            .join(", ")}`;
    return `${test.power.testable ? "Testable" : "Not testable"}: ${minimum}, ${test.power.expectedLots.toFixed(0)} expected (${test.power.reason})${rest}`;
  }
  if (test.count !== null) {
    return `${formatCount(test.count.eligible)} eligible lots from ${formatCount(test.count.buyers)} buyers; ${share(test.count.missingShare)} without a bid count${test.count.sourceChanged ? "; the source changed" : ""}`;
  }
  if (test.thin !== null) {
    return `${formatCount(test.thin.singles)} of ${formatCount(test.thin.lots)} lots drew one bid (${share(test.thin.share)} against ${share(test.thin.rest)}); excess ${fixed(test.thin.excess)}, 80% lower bound ${fixed(test.thin.lower80)}; p = ${fixed(test.thin.pValue, 4)}`;
  }
  if (test.premium !== null) {
    return `${formatCount(test.premium.singleLots)} single-bid against ${formatCount(test.premium.multiLots)} multi-bid lots; difference in mean log ratio ${fixed(test.premium.difference)}, 80% lower bound ${fixed(test.premium.lower80)}; p = ${fixed(test.premium.pValue, 4)}`;
  }
  return "No statistic";
}

function Claim({ hypothesis }: { readonly hypothesis: HypothesisDetail }) {
  return (
    <section className="panel" aria-labelledby="hypothesis-claim-heading">
      <h2 id="hypothesis-claim-heading">Claim</h2>
      <dl className="facts">
        <div>
          <dt>Claim</dt>
          <dd>{claimText(hypothesis.claim)}</dd>
        </div>
        <div>
          <dt>Family</dt>
          <dd>{FAMILY_LABELS[hypothesis.claim.family]}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            {hypothesis.status === null ? (
              "Registered; nothing decided yet"
            ) : (
              <StatusBadge
                tone={HYPOTHESIS_DECISION_TONES[hypothesis.status]}
                label={HYPOTHESIS_DECISION_LABELS[hypothesis.status]}
              />
            )}
          </dd>
        </div>
        <div>
          <dt>Proposed by</dt>
          <dd>
            <a href={agentFragment(hypothesis.proposer.agentId)}>{hypothesis.proposer.agentSlug}</a>
            {`, ${hypothesis.proposer.generator} generator, generation ${formatCount(hypothesis.generation)}`}
          </dd>
        </div>
        <div>
          <dt>Registered</dt>
          <dd>{formatDateAndTime(hypothesis.registeredAt)}</dd>
        </div>
        <div>
          <dt>Held-out data</dt>
          <dd>
            {hypothesis.forwardOnly
              ? "Qualifies only forward: the proposing model's training may cover the held-out window"
              : "Never shown to its proposer"}
          </dd>
        </div>
        <div>
          <dt>Information set</dt>
          <dd>
            <code className="registry__hash">{hypothesis.informationHash}</code>
          </dd>
        </div>
        <div>
          <dt>Claim hash</dt>
          <dd>
            <code className="registry__hash">{hypothesis.claimHash}</code>
          </dd>
        </div>
      </dl>
      {hypothesis.rationale === "" ? null : (
        <p className="research__note">{`The proposer's rationale, as it gave it: ${hypothesis.rationale}`}</p>
      )}
    </section>
  );
}

function Dossier({ hypothesis }: { readonly hypothesis: HypothesisDetail }) {
  const { dossier } = hypothesis;
  return (
    <section className="panel" aria-labelledby="hypothesis-dossier-heading">
      <h2 id="hypothesis-dossier-heading">Dossier</h2>
      {dossier === null ? (
        <p className="research__note">
          None: a dossier is written for a thin-competition claim once its power check is held.
        </p>
      ) : (
        <>
          <p>{dossierHeadline(dossier)}</p>
          <dl className="facts">
            <div>
              <dt>Review</dt>
              <dd>
                {dossier.eligibleForReview
                  ? "Eligible for a person's review: thin competition is forward-validated. Whether to act is the owner's decision, outside Environment A."
                  : "Not eligible for review: thin competition is not forward-validated."}
              </dd>
            </div>
            <div>
              <dt>Lots in the held-out window</dt>
              <dd>{formatCount(dossier.contestability.lots)}</dd>
            </div>
            <div>
              <dt>Top supplier's share per buyer</dt>
              <dd>{share(dossier.contestability.topSupplierShare)}</dd>
            </div>
            <div>
              <dt>Open procedures</dt>
              <dd>{share(dossier.contestability.openProcedureShare)}</dd>
            </div>
            <div>
              <dt>Median lots per notice</dt>
              <dd>{fixed(dossier.contestability.medianLotsPerNotice, 1)}</dd>
            </div>
            <div>
              <dt>Buyers</dt>
              <dd>{formatCount(dossier.contestability.buyers)}</dd>
            </div>
            <div>
              <dt>Signs of structural thin competition</dt>
              <dd>
                {dossier.contestability.structuralFlags.length === 0
                  ? "None found"
                  : dossier.contestability.structuralFlags
                      .map((flag) => STRUCTURAL_FLAG_LABELS[flag])
                      .join("; ")}
              </dd>
            </div>
          </dl>
          <p className="research__note">
            Contestability is described, never validated. Suppliers are matched by TED's
            identifiers, which are inconsistent across notices, and winners are recorded per notice,
            not per lot.
          </p>
        </>
      )}
    </section>
  );
}

function Tests({ hypothesis }: { readonly hypothesis: HypothesisDetail }) {
  return (
    <section className="panel panel--wide" aria-labelledby="hypothesis-tests-heading">
      <h2 id="hypothesis-tests-heading">Tests</h2>
      <p className="research__note">
        Only results counted, verified by another login and backed by recorded evidence.
      </p>
      {hypothesis.tests.length === 0 ? (
        <p className="research__note">None yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">The claim's tests, in order</caption>
            <thead>
              <tr>
                <th scope="col">Test</th>
                <th scope="col">Window</th>
                <th scope="col">Finding</th>
              </tr>
            </thead>
            <tbody>
              {hypothesis.tests.map((test) => (
                <tr key={`${test.stage}-${test.agentId}-${String(test.unit)}`}>
                  <th scope="row">{TEST_STAGE_LABELS[test.stage]}</th>
                  <td>{test.window}</td>
                  <td>{finding(test)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Decisions({ hypothesis }: { readonly hypothesis: HypothesisDetail }) {
  return (
    <section className="panel panel--wide" aria-labelledby="hypothesis-decisions-heading">
      <h2 id="hypothesis-decisions-heading">Decisions</h2>
      <p className="research__note">
        Recorded by an evaluation login under the mandate's declared rules, one way only.
      </p>
      {hypothesis.decisions.length === 0 ? (
        <p className="research__note">None yet.</p>
      ) : (
        <ol aria-label="The claim's decisions, oldest first">
          {hypothesis.decisions.map((decision) => (
            <li key={decision.id}>
              {`${formatDateAndTime(decision.recordedAt)}: ${HYPOTHESIS_DECISION_LABELS[decision.kind]}`}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * One registered claim (M5): its information set, its tests, its decisions
 * and its dossier, from the ledger. A claim is a statement about bid counts
 * and prices; nothing here calls it an opportunity or grants any authority.
 */
export function HypothesisView({ hypothesisId }: { readonly hypothesisId: string }) {
  const load = useCallback<RegistryLoad<HypothesisDetail>>(
    (api, signal) => api.hypothesis(hypothesisId, signal),
    [hypothesisId],
  );
  return (
    <RegistryLayout
      title="Hypothesis"
      load={load}
      notFound={{
        title: "The ledger has no hypothesis with this identifier.",
        href: REGISTRY_FRAGMENTS.mandates,
        link: "Back to the mandates",
      }}
    >
      {(hypothesis) => (
        <>
          <p className="research__lead">
            {`${claimText(hypothesis.claim)}: research only, in Environment A. `}
            <a href={mandateFragment(hypothesis.mandateId)}>Its mandate</a>
          </p>
          <div className="research-grid">
            <Claim hypothesis={hypothesis} />
            <Dossier hypothesis={hypothesis} />
            <Tests hypothesis={hypothesis} />
            <Decisions hypothesis={hypothesis} />
          </div>
        </>
      )}
    </RegistryLayout>
  );
}
