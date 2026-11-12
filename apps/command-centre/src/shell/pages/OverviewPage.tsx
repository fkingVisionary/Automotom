import type { SignedInState } from "../../session/controller.js";
import { SystemStatusPanel } from "../../status/SystemStatus.js";
import { EmptyState } from "../../ui/EmptyState.js";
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
          <EmptyState title="No agents yet" icon="agents">
            This release cannot create or run agents. When agents exist, they are listed here.
          </EmptyState>
        </section>

        <section className="panel" aria-labelledby="activity-heading">
          <h2 id="activity-heading">Recent activity</h2>
          <EmptyState title="Nothing recorded yet" icon="activity">
            Activity appears here once the audit log exists.
          </EmptyState>
        </section>
      </div>
    </>
  );
}
