import type { ResearchDataSet } from "@ecosystem/contracts";
import { useRef, type ReactNode } from "react";

import { Button } from "../ui/Button.js";
import { FailureExplanation, Notice } from "../ui/Notice.js";
import { PageHeading } from "../ui/PageHeading.js";
import { StatusBadge } from "../ui/StatusBadge.js";

import { DATA_SOURCE_LABELS } from "./labels.js";
import { RESEARCH_FRAGMENTS, type ResearchView } from "./routes.js";
import { useResearch, type ResearchLoad } from "./useResearch.js";

// What every research view has: its heading, the views' navigation, and its
// data, which says where its figures come from before anything else.

const VIEWS: readonly { readonly view: Exclude<ResearchView, "agent">; readonly label: string }[] =
  [
    { view: "summary", label: "Summary" },
    { view: "agents", label: "Agents" },
    { view: "evidence", label: "Evidence" },
    { view: "population", label: "Population" },
    { view: "strategies", label: "Strategies" },
    { view: "lineage", label: "Lineage" },
    { view: "experiments", label: "Experiments" },
    { view: "events", label: "Events and failures" },
  ];

function ResearchNav({ current }: { readonly current: ResearchView }) {
  // An agent's page belongs to the agents.
  const section = current === "agent" ? "agents" : current;
  return (
    <nav className="research-nav" aria-label="Research views">
      <ul>
        {VIEWS.map(({ view, label }) => (
          <li key={view}>
            <a href={RESEARCH_FRAGMENTS[view]} aria-current={section === view ? "page" : undefined}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Says where the figures come from: on every view, above them. */
export function DataSourceNotice({ dataSet }: { readonly dataSet: ResearchDataSet }) {
  const label = DATA_SOURCE_LABELS[dataSet.source];
  if (dataSet.source === "simulation") {
    // A real run: which engine, which run, how far, and the hash replay checks.
    return (
      <div className="data-source data-source--simulation" role="note">
        <StatusBadge tone="unknown" label={label.badge} />
        <p>
          {label.explanation} Engine <span className="data-source__version">{dataSet.version}</span>
          , run <span className="data-source__version">{dataSet.run.id}</span>,{" "}
          {dataSet.run.complete
            ? "complete"
            : "incomplete: the record stops before the run's end; read again to see whether it has advanced"}
          . Record hash{" "}
          <span className="data-source__version">{dataSet.run.contentSha256.slice(0, 16)}</span>.
        </p>
      </div>
    );
  }
  return (
    <div className="data-source" role="note">
      <StatusBadge tone="warning" label={label.badge} />
      <p>
        {label.explanation} Data set:{" "}
        <span className="data-source__version">{dataSet.version}</span>.
      </p>
    </div>
  );
}

export interface ResearchLayoutProps<TData> {
  readonly view: ResearchView;
  readonly title: string;
  readonly load: ResearchLoad<TData>;
  /** What to say when the API has no such thing (404), instead of the general explanation. */
  readonly notFound?: string;
  readonly children: (data: TData) => ReactNode;
}

export function ResearchLayout<TData extends { readonly dataSet: ResearchDataSet }>({
  view,
  title,
  load,
  notFound,
  children,
}: ResearchLayoutProps<TData>) {
  const { state, retry } = useResearch(load);
  // "Try again" goes away with its notice: the focus goes to the heading
  // first, which stays, so a keyboard user is never left nowhere on the page.
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <PageHeading ref={heading}>{title}</PageHeading>
      <ResearchNav current={view} />
      {state.status === "loading" ? (
        <p className="research__loading" role="status">
          Loading the research data…
        </p>
      ) : null}
      {state.status === "failed" ? (
        state.failure.kind === "refused" &&
        state.failure.code === "NOT_FOUND" &&
        notFound !== undefined ? (
          <Notice kind="error" title={notFound}>
            <p>
              <a href={RESEARCH_FRAGMENTS.agents}>See every agent</a>
            </p>
          </Notice>
        ) : (
          <Notice kind="error" title="The research data could not be loaded.">
            <FailureExplanation failure={state.failure} />
            <Button
              onPress={() => {
                heading.current?.focus();
                retry();
              }}
            >
              Try again
            </Button>
          </Notice>
        )
      ) : null}
      {state.status === "loaded" ? (
        <>
          <DataSourceNotice dataSet={state.data.dataSet} />
          {children(state.data)}
        </>
      ) : null}
    </>
  );
}
