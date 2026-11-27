import { REGISTRY_FRAGMENTS } from "../../registry/routes.js";
import type { SignedInState } from "../../session/controller.js";
import { SystemStatusPanel } from "../../status/SystemStatus.js";
import { PageHeading } from "../../ui/PageHeading.js";
import { formatDateAndTime } from "../../ui/time.js";

/** The dashboard: what the system is doing now. */
export function OverviewPage({ state }: { readonly state: SignedInState }) {
  return (
    <>
      <PageHeading>Overview</PageHeading>
      <div className="dashboard">
        <SystemStatusPanel />

        <section className="panel" aria-labelledby="session-heading">
          <h2 id="session-heading">Your session</h2>
          <dl className="facts">
            <div>
              <dt>Signed in as</dt>
              <dd>{state.user.displayName}</dd>
            </div>
            <div>
              <dt>Ends if not used by</dt>
              <dd>{formatDateAndTime(state.session.idleExpiresAt)}</dd>
            </div>
            <div>
              <dt>Ends in any case at</dt>
              <dd>{formatDateAndTime(state.session.expiresAt)}</dd>
            </div>
          </dl>
        </section>

        <section className="panel" aria-labelledby="agents-heading">
          <h2 id="agents-heading">Agents</h2>
          <p>
            The registry holds research agents, each with an immutable identity, a versioned
            strategy, its lineage and its lifecycle. Agents carry no authority and no claim on
            capital.
          </p>
          <ul className="links">
            <li>
              <a href={REGISTRY_FRAGMENTS.agents}>The agent registry</a>
            </li>
            <li>
              <a href={REGISTRY_FRAGMENTS.strategies}>The strategy registry</a>
            </li>
          </ul>
        </section>

        <section className="panel" aria-labelledby="activity-heading">
          <h2 id="activity-heading">Activity</h2>
          <p>
            Sign-ins, sign-outs and every change to the registry are recorded in an append-only
            audit trail, and so are refused sign-ins and refused lifecycle transitions.
          </p>
          <ul className="links">
            <li>
              <a href={REGISTRY_FRAGMENTS.activity}>The audit trail</a>
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}
