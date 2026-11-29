import type {
  HypothesisRegister,
  MandateContent,
  MandateDetail,
  MandateMember,
} from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount } from "../../research/format.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import {
  CHALLENGE_LABELS,
  claimText,
  HYPOTHESIS_DECISION_LABELS,
  HYPOTHESIS_DECISION_TONES,
  HYPOTHESIS_STAGE_LABELS,
} from "../hypothesis-labels.js";
import { Data, RegistryLayout } from "../layout.js";
import {
  attentionLabel,
  EVENT_LABELS,
  MANDATE_STATUS_LABELS,
  MANDATE_STATUS_TONES,
  RESEARCH_DECISION_LABELS,
  RESEARCH_DECISION_TONES,
  ROLE_LABELS,
} from "../mandate-labels.js";
import {
  agentFragment,
  experimentFragment,
  hypothesisFragment,
  REGISTRY_FRAGMENTS,
  researchEvaluationFragment,
} from "../routes.js";
import { useRegistry, type RegistryLoad } from "../useRegistry.js";
import { HypothesisCostTables } from "./HypothesisCosts.js";

/** A literature mandate's detail (M4); a hypothesis mandate's (M5) has its own register. */
type LiteratureMandate = MandateDetail & { readonly content: MandateContent };

const isLiterature = (mandate: MandateDetail): mandate is LiteratureMandate =>
  !("kind" in mandate.content);

const precision = (value: number | null): string => (value === null ? "None" : value.toFixed(3));

/** A member's method in words: a literature search's parameters, or a hypothesis mandate's role. */
function methodOf(member: MandateMember): string {
  const parameters = member.parameters;
  if ("source" in parameters) {
    return `Reads TED award notices: CPV ${parameters.cpvDivisions.join(", ")}, ${parameters.countries === null ? "every country" : parameters.countries.join(", ")}`;
  }
  if ("generator" in parameters) {
    return parameters.generator === "refinement"
      ? `Refines the ${parameters.base} generator's surviving claims (${parameters.method})`
      : `Proposes claims: ${parameters.generator} generator, at most ${String(parameters.proposals)}`;
  }
  if ("challenge" in parameters) {
    return `Challenges claims it did not propose: ${CHALLENGE_LABELS[parameters.challenge]}`;
  }
  return [
    parameters.provider,
    parameters.terms,
    parameters.field,
    parameters.fromYear === null ? "any year" : `from ${String(parameters.fromYear)}`,
    parameters.sort,
    `${String(parameters.resultsPerQuestion)} per question`,
    parameters.lexicon,
  ].join(", ");
}

function Summary({ mandate }: { readonly mandate: LiteratureMandate }) {
  const { content } = mandate;
  return (
    <section className="panel" aria-labelledby="mandate-summary-heading">
      <h2 id="mandate-summary-heading">Mandate</h2>
      <dl className="facts">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge
              tone={MANDATE_STATUS_TONES[mandate.status]}
              label={MANDATE_STATUS_LABELS[mandate.status]}
            />
            {mandate.endReason === null ? null : `: ${mandate.endReason}`}
          </dd>
        </div>
        <div>
          <dt>Objective</dt>
          <dd>{content.objective.statement}</dd>
        </div>
        <div>
          <dt>Questions</dt>
          <dd>
            {`${formatCount(content.objective.exploration.length)} to explore on, ${formatCount(content.objective.validation.length)} held out for validation`}
          </dd>
        </div>
        <div>
          <dt>Objective's measure</dt>
          <dd>
            {`Mean share of retrieved works citing the question's founding study, at least ${content.evaluation.objective.threshold.toFixed(2)}`}
          </dd>
        </div>
        <div>
          <dt>Validation</dt>
          <dd>
            {`Beat the baseline on ${formatCount(content.evaluation.validation.criticalWins)} of ${formatCount(content.objective.validation.length)} held-out questions; ${formatCount(content.evaluation.validation.maxValidations)} validation slots at family-wise level ${String(content.evaluation.validation.alpha)}`}
          </dd>
        </div>
        <div>
          <dt>Activated</dt>
          <dd>
            {mandate.activatedAt === null ? "Not yet" : formatDateAndTime(mandate.activatedAt)}
          </dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>
            {mandate.expiresAt === null ? "Not active" : formatDateAndTime(mandate.expiresAt)}
          </dd>
        </div>
        <div>
          <dt>Reserved to the owner</dt>
          <dd>{content.authority.reservedToOwner.join(", ")}</dd>
        </div>
        <div>
          <dt>Content hash</dt>
          <dd>
            <code className="registry__hash">{mandate.contentHash}</code>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function HypothesisSummary({ mandate }: { readonly mandate: MandateDetail }) {
  return (
    <section className="panel" aria-labelledby="mandate-summary-heading">
      <h2 id="mandate-summary-heading">Mandate</h2>
      <dl className="facts">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge
              tone={MANDATE_STATUS_TONES[mandate.status]}
              label={MANDATE_STATUS_LABELS[mandate.status]}
            />
            {mandate.endReason === null ? null : `: ${mandate.endReason}`}
          </dd>
        </div>
        <div>
          <dt>Objective</dt>
          <dd>{mandate.objective}</dd>
        </div>
        <div>
          <dt>Kind</dt>
          <dd>Hypothesis research on public procurement records</dd>
        </div>
      </dl>
    </section>
  );
}

function Budget({ mandate }: { readonly mandate: LiteratureMandate }) {
  const { budget, content } = mandate;
  return (
    <section className="panel" aria-labelledby="mandate-budget-heading">
      <h2 id="mandate-budget-heading">Budget</h2>
      <dl className="facts">
        <div>
          <dt>Provider calls</dt>
          <dd>{`${formatCount(budget.totalCalls)} of ${formatCount(budget.limit)}`}</dd>
        </div>
        <div>
          <dt>Failed calls</dt>
          <dd>{formatCount(budget.failedCalls)}</dd>
        </div>
        <div>
          <dt>Cost</dt>
          <dd>{`$${budget.costUsd.toFixed(4)} of $${budget.maxCostUsd.toFixed(2)}`}</dd>
        </div>
        <div>
          <dt>Per agent</dt>
          <dd>{`at most ${formatCount(content.budget.perAgentCalls)} calls`}</dd>
        </div>
        {budget.perGeneration.map((entry) => (
          <div key={entry.generation}>
            <dt>{`Generation ${formatCount(entry.generation)}`}</dt>
            <dd>{`${formatCount(entry.calls)} of ${formatCount(content.budget.perGenerationCalls)} calls`}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Population({ mandate }: { readonly mandate: LiteratureMandate }) {
  const { population } = mandate.content;
  return (
    <section className="panel" aria-labelledby="mandate-population-heading">
      <h2 id="mandate-population-heading">Population</h2>
      <p className="research__note">
        {`At most ${formatCount(population.maxActive)} explorers researching at once, ${formatCount(population.maxAgents)} in all, over ${formatCount(population.maxGenerations)} generations.`}
      </p>
      <dl className="facts">
        {mandate.population.map((entry) => (
          <div key={entry.generation}>
            <dt>{`Generation ${formatCount(entry.generation)}`}</dt>
            <dd>
              {`${formatCount(entry.explorers)} explorers: ${formatCount(entry.active)} researching, ${formatCount(entry.retired)} retired`}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Register({ mandateId }: { readonly mandateId: string }) {
  const load = useCallback<RegistryLoad<HypothesisRegister>>(
    (api, signal) => api.hypothesisRegister(mandateId, signal),
    [mandateId],
  );
  const { state, retry } = useRegistry(load);
  return (
    <section className="panel panel--wide" aria-labelledby="mandate-register-heading">
      <h2 id="mandate-register-heading">Hypothesis register</h2>
      <Data state={state} retry={retry}>
        {(register) => (
          <>
            <p className="research__note">{HYPOTHESIS_STAGE_LABELS[register.stage]}</p>
            <dl className="facts">
              <div>
                <dt>Registered</dt>
                <dd>{`${formatCount(register.counters.registered)} of at most ${formatCount(register.budget.hypotheses)}`}</dd>
              </div>
              <div>
                <dt>Nominated</dt>
                <dd>
                  {`${formatCount(register.counters.nominated)}; at most ${formatCount(register.budget.nominations["thin-competition"])} thin-competition and ${formatCount(register.budget.nominations.premium)} premium`}
                </dd>
              </div>
              <div>
                <dt>Confirmed</dt>
                <dd>{formatCount(register.counters.confirmed)}</dd>
              </div>
              <div>
                <dt>Refuted</dt>
                <dd>{formatCount(register.counters.refuted)}</dd>
              </div>
              <div>
                <dt>Forward predictions</dt>
                <dd>{`${formatCount(register.counters.forwardRegistered)} of at most ${formatCount(register.budget.forward)}`}</dd>
              </div>
              <div>
                <dt>Forward-validated</dt>
                <dd>{formatCount(register.counters.forwardValidated)}</dd>
              </div>
            </dl>
            <HypothesisCostTables costs={register.costs} />
            {register.hypotheses.length === 0 ? (
              <p className="research__note">No hypothesis is registered yet.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <caption className="visually-hidden">The mandate's registered hypotheses</caption>
                  <thead>
                    <tr>
                      <th scope="col">Claim</th>
                      <th scope="col">Proposer</th>
                      <th scope="col" className="number">
                        Generation
                      </th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {register.hypotheses.map((hypothesis) => (
                      <tr key={hypothesis.id}>
                        <th scope="row">
                          <a href={hypothesisFragment(hypothesis.id)}>
                            {claimText(hypothesis.claim)}
                          </a>
                        </th>
                        <td>
                          {`${hypothesis.proposer.agentSlug} (${hypothesis.proposer.generator})`}
                          {hypothesis.forwardOnly ? ", forward only" : null}
                        </td>
                        <td className="number">{formatCount(hypothesis.generation)}</td>
                        <td>
                          {hypothesis.status === null ? (
                            "Registered"
                          ) : (
                            <StatusBadge
                              tone={HYPOTHESIS_DECISION_TONES[hypothesis.status]}
                              label={HYPOTHESIS_DECISION_LABELS[hypothesis.status]}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Data>
    </section>
  );
}

function Attention({ mandate }: { readonly mandate: MandateDetail }) {
  const slug = (memberId: string | null): string =>
    mandate.members.find((member) => member.id === memberId)?.agentSlug ?? "The mandate";
  return (
    <section className="panel panel--wide" aria-labelledby="mandate-attention-heading">
      <h2 id="mandate-attention-heading">Needs a person</h2>
      {mandate.attention.length === 0 ? (
        <p className="research__note">Nothing: the loop is not waiting for anyone.</p>
      ) : (
        <ul aria-label="Work waiting for a person">
          {mandate.attention.map((entry, index) => (
            <li key={index}>{`${slug(entry.memberId)}: ${attentionLabel(entry.reason)}`}</li>
          ))}
        </ul>
      )}
      <p className="research__note">
        Only the owner activates, resumes, extends or changes a mandate (pnpm mandate). A supervisor
        may pause or end one through the API.
      </p>
    </section>
  );
}

function Members({ mandate }: { readonly mandate: MandateDetail }) {
  const slug = (memberId: string | null): string =>
    mandate.members.find((member) => member.id === memberId)?.agentSlug ?? "";
  return (
    <section className="panel panel--wide" aria-labelledby="mandate-members-heading">
      <h2 id="mandate-members-heading">Agents and lineage</h2>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">The mandate's agents, in order of creation</caption>
          <thead>
            <tr>
              <th scope="col">Agent</th>
              <th scope="col">Role</th>
              <th scope="col" className="number">
                Generation
              </th>
              <th scope="col">Parent</th>
              <th scope="col">Method</th>
              <th scope="col">Status</th>
              <th scope="col" className="number">
                Units verified
              </th>
              <th scope="col" className="number">
                Calls
              </th>
              <th scope="col">Decision</th>
            </tr>
          </thead>
          <tbody>
            {mandate.members.map((member) => (
              <tr key={member.id}>
                <th scope="row">
                  <a href={agentFragment(member.agentId)}>{member.agentSlug}</a>
                </th>
                <td>{ROLE_LABELS[member.role]}</td>
                <td className="number">{formatCount(member.generation)}</td>
                <td>{member.parentMemberId === null ? "None" : slug(member.parentMemberId)}</td>
                <td>{methodOf(member)}</td>
                <td>{member.agentStatus}</td>
                <td className="number">
                  {member.experimentId === null ? (
                    "Not started"
                  ) : (
                    <a href={experimentFragment(member.experimentId)}>
                      {`${formatCount(member.verified)} of ${formatCount(member.units)}`}
                    </a>
                  )}
                </td>
                <td className="number">{formatCount(member.calls)}</td>
                <td>
                  {member.latestDecision === null ? (
                    member.role === "baseline" ? (
                      "A reference, never evaluated"
                    ) : (
                      "Not yet"
                    )
                  ) : (
                    <StatusBadge
                      tone={RESEARCH_DECISION_TONES[member.latestDecision]}
                      label={RESEARCH_DECISION_LABELS[member.latestDecision]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Evaluations({ mandate }: { readonly mandate: MandateDetail }) {
  const slug = (memberId: string): string =>
    mandate.members.find((member) => member.id === memberId)?.agentSlug ?? "";
  return (
    <section className="panel panel--wide" aria-labelledby="mandate-evaluations-heading">
      <h2 id="mandate-evaluations-heading">Evaluations</h2>
      <p className="research__note">
        Recorded by the evaluation service, never by an agent. Eligible for investigation is an
        exploratory finding; only validation on held-out questions shows repeatable value.
      </p>
      {mandate.evaluations.length === 0 ? (
        <p className="research__note">None yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">The mandate's research evaluations</caption>
            <thead>
              <tr>
                <th scope="col">Evaluation</th>
                <th scope="col">Agent</th>
                <th scope="col">Phase</th>
                <th scope="col">Decision</th>
                <th scope="col" className="number">
                  Mean precision
                </th>
                <th scope="col" className="number">
                  Passages
                </th>
                <th scope="col" className="number">
                  Strategies explored
                </th>
              </tr>
            </thead>
            <tbody>
              {mandate.evaluations.map((evaluation) => (
                <tr key={evaluation.id}>
                  <th scope="row">
                    <a href={researchEvaluationFragment(evaluation.id)}>
                      {formatCount(evaluation.sequence)}
                    </a>
                  </th>
                  <td>
                    {slug(evaluation.memberId)}
                    {evaluation.retiredAgent ? ", retired by it" : null}
                  </td>
                  <td>{evaluation.phase}</td>
                  <td>
                    <StatusBadge
                      tone={RESEARCH_DECISION_TONES[evaluation.decision]}
                      label={RESEARCH_DECISION_LABELS[evaluation.decision]}
                    />
                  </td>
                  <td className="number">{precision(evaluation.meanPrecision)}</td>
                  <td className="number">{formatCount(evaluation.passages)}</td>
                  <td className="number">{formatCount(evaluation.explored)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function History({ mandate }: { readonly mandate: MandateDetail }) {
  const slug = (memberId: string | null): string | null =>
    memberId === null
      ? null
      : (mandate.members.find((member) => member.id === memberId)?.agentSlug ?? null);
  return (
    <section className="panel panel--wide" aria-labelledby="mandate-history-heading">
      <h2 id="mandate-history-heading">What the loop did</h2>
      <ol aria-label="The mandate's events, oldest first">
        {mandate.events.map((event) => {
          const explored = (event.details as { explored?: unknown } | null)?.explored;
          return (
            <li key={event.sequence}>
              {`${formatDateAndTime(event.recordedAt)}: ${EVENT_LABELS[event.kind]}`}
              {slug(event.memberId) === null ? null : `, ${String(slug(event.memberId))}`}
              {typeof explored === "number"
                ? ` (after ${formatCount(explored)} strategies explored)`
                : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * One research mandate: what its loop created, researched, spent and
 * decided, from the ledger. Nothing on it grants or changes authority.
 */
export function MandateView({ mandateId }: { readonly mandateId: string }) {
  const load = useCallback<RegistryLoad<MandateDetail>>(
    (api, signal) => api.mandate(mandateId, signal),
    [mandateId],
  );
  return (
    <RegistryLayout
      title="Mandate"
      load={load}
      notFound={{
        title: "The ledger has no mandate with this identifier.",
        href: REGISTRY_FRAGMENTS.mandates,
        link: "Back to the mandates",
      }}
    >
      {(mandate) => (
        <>
          <p className="research__lead">
            {`${mandate.name}: research only, in Environment A. Its findings carry no authority and no claim on capital.`}
          </p>
          {isLiterature(mandate) ? (
            <div className="research-grid">
              <Summary mandate={mandate} />
              <Budget mandate={mandate} />
              <Population mandate={mandate} />
              <Attention mandate={mandate} />
              <Members mandate={mandate} />
              <Evaluations mandate={mandate} />
              <History mandate={mandate} />
            </div>
          ) : (
            <div className="research-grid">
              <HypothesisSummary mandate={mandate} />
              <Register mandateId={mandate.id} />
              <Attention mandate={mandate} />
              <Members mandate={mandate} />
              <History mandate={mandate} />
            </div>
          )}
        </>
      )}
    </RegistryLayout>
  );
}
