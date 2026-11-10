import { useServices, useSystemStatus } from "../services.js";
import { Reference } from "../ui/Notice.js";
import { StatusBadge } from "../ui/StatusBadge.js";
import { formatTimeWithSeconds } from "../ui/time.js";

import { livenessView, readinessView, type StatusView } from "./model.js";
import type { Probe } from "./monitor.js";

function lastChecked(probe: Probe<unknown>): string {
  if (probe.checkedAt === undefined) {
    return "Not checked yet";
  }
  return `Checked at ${formatTimeWithSeconds(probe.checkedAt)}`;
}

function StatusRow({
  name,
  question,
  view,
  probe,
}: {
  readonly name: string;
  readonly question: string;
  readonly view: StatusView;
  readonly probe: Probe<unknown>;
}) {
  return (
    <div className="status-row">
      <dt>
        {name}
        <span className="status-row__question">{question}</span>
      </dt>
      <dd>
        <StatusBadge tone={view.tone} label={view.label} />
        <p>{view.detail}</p>
        <Reference requestId={view.requestId} />
        <p className="status-row__checked">{lastChecked(probe)}</p>
      </dd>
    </div>
  );
}

/**
 * The API's liveness and readiness, each with its own answer, and the checks
 * behind readiness.
 */
export function SystemStatusPanel() {
  const { monitor } = useServices();
  const status = useSystemStatus();
  const liveness = livenessView(status.liveness);
  const readiness = readinessView(status.readiness);
  const checking = status.liveness.checking || status.readiness.checking;

  return (
    <section className="panel" aria-labelledby="system-status-heading">
      <div className="panel__header">
        <h2 id="system-status-heading">System status</h2>
        <button
          type="button"
          className="button"
          disabled={checking}
          onClick={() => {
            monitor.checkNow();
          }}
        >
          {checking ? "Checking…" : "Check again"}
        </button>
      </div>
      <dl className="status-list" aria-live="polite">
        <StatusRow
          name="API liveness"
          question="Is the API process running?"
          view={liveness}
          probe={status.liveness}
        />
        <StatusRow
          name="API readiness"
          question="Can the API serve requests?"
          view={readiness}
          probe={status.readiness}
        />
        {readiness.checks.map((check) => (
          <div className="status-row status-row--check" key={check.name}>
            <dt>
              {check.name}
              <span className="status-row__question">Checked by the API for readiness</span>
            </dt>
            <dd>
              <StatusBadge tone={check.tone} label={check.label} />
              <p>{check.detail}</p>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Liveness and readiness as two badges, for the header and the screens outside the shell. */
export function SystemStatusSummary() {
  const status = useSystemStatus();
  const liveness = livenessView(status.liveness);
  const readiness = readinessView(status.readiness);

  return (
    <dl className="status-summary" aria-label="System status">
      <div>
        <dt>API liveness</dt>
        <dd>
          <StatusBadge tone={liveness.tone} label={liveness.label} />
        </dd>
      </div>
      <div>
        <dt>API readiness</dt>
        <dd>
          <StatusBadge tone={readiness.tone} label={readiness.label} />
        </dd>
      </div>
    </dl>
  );
}
