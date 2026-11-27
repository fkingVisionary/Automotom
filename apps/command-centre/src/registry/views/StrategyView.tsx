import { STRATEGY_KINDS, type StrategyDetail, type StrategyVersion } from "@ecosystem/contracts";
import { useCallback } from "react";

import { formatCount, formatCountOf } from "../../research/format.js";
import { formatDateAndTime } from "../../ui/time.js";
import { EXECUTOR_LABELS } from "../labels.js";
import { RegistryLayout } from "../layout.js";
import { REGISTRY_FRAGMENTS } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

function Version({
  version,
  versions,
}: {
  readonly version: StrategyVersion;
  readonly versions: readonly StrategyVersion[];
}) {
  const kind = STRATEGY_KINDS[version.kind];
  const parent = versions.find((candidate) => candidate.id === version.parentVersionId);
  const headingId = `strategy-version-${formatCount(version.versionNumber)}-heading`;
  return (
    <section className="panel panel--wide" aria-labelledby={headingId}>
      <h2 id={headingId}>Version {formatCount(version.versionNumber)}</h2>
      <dl className="facts">
        <div>
          <dt>Kind</dt>
          <dd>
            {kind.label} (<code>{version.kind}</code>)
          </dd>
        </div>
        <div>
          <dt>What it is</dt>
          <dd>{kind.description}</dd>
        </div>
        <div>
          <dt>Executor</dt>
          <dd>{EXECUTOR_LABELS[kind.executor]}</dd>
        </div>
        <div>
          <dt>Content hash (SHA-256)</dt>
          <dd>
            <code className="registry__hash">{version.contentHash}</code>
          </dd>
        </div>
        <div>
          <dt>Derived from</dt>
          <dd>
            {version.parentVersionId === null
              ? "None: an original version"
              : parent === undefined
                ? "An earlier version"
                : `Version ${formatCount(parent.versionNumber)}`}
          </dd>
        </div>
        <div>
          <dt>Agents holding it</dt>
          <dd>{formatCountOf(version.agentCount, "agent", "agents")}</dd>
        </div>
        {version.notes === null ? null : (
          <div>
            <dt>Notes</dt>
            <dd>{version.notes}</dd>
          </div>
        )}
        <div>
          <dt>Created</dt>
          <dd>{formatDateAndTime(version.createdAt)}</dd>
        </div>
      </dl>
      <h3>Definition</h3>
      {/* Text, not HTML: the definition is rendered as its JSON, escaped by React. */}
      <pre className="registry__definition">{JSON.stringify(version.definition, null, 2)}</pre>
    </section>
  );
}

/** One strategy and every one of its versions, newest first. */
export function StrategyView({ strategyId }: { readonly strategyId: string }) {
  const load = useCallback<RegistryLoad<StrategyDetail>>(
    (api, signal) => api.strategy(strategyId, signal),
    [strategyId],
  );
  return (
    <RegistryLayout
      title="Strategy"
      load={load}
      notFound={{
        title: "The registry has no strategy with this identifier.",
        href: REGISTRY_FRAGMENTS.strategies,
        link: "Back to the strategies",
      }}
    >
      {(strategy) => (
        <>
          <p className="research__lead">
            <strong>{strategy.name}</strong> (<code>{strategy.slug}</code>):{" "}
            {formatCountOf(strategy.versionCount, "version", "versions")},{" "}
            {formatCountOf(strategy.agentCount, "agent", "agents")}.
            {strategy.description === null ? null : ` ${strategy.description}`}
          </p>
          <div className="research-grid">
            {strategy.versions.map((version) => (
              <Version key={version.id} version={version} versions={strategy.versions} />
            ))}
          </div>
        </>
      )}
    </RegistryLayout>
  );
}
