import type { ResearchEvent, ResearchEventList } from "@ecosystem/contracts";
import { useState } from "react";

import { Button } from "../../ui/Button.js";
import { formatCount } from "../format.js";
import { ResearchLayout } from "../layout.js";
import { EventTable } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadEvents: ResearchLoad<ResearchEventList> = (api, signal) => api.researchEvents(signal);

const FILTERS = {
  all: { label: "Every event", keep: () => true },
  failures: { label: "Failures", keep: (event: ResearchEvent) => event.kind === "run-failed" },
  operator: {
    label: "Operator actions",
    keep: (event: ResearchEvent) => event.actor === "operator",
  },
} as const;

type Filter = keyof typeof FILTERS;

function isFilter(value: string): value is Filter {
  return Object.hasOwn(FILTERS, value);
}

function Events({ list }: { readonly list: ResearchEventList }) {
  const [filter, setFilter] = useState<Filter>("all");
  const shown = list.events.filter(FILTERS[filter].keep);
  return (
    <div className="research-grid">
      <section className="panel panel--wide" aria-labelledby="controls-heading">
        <h2 id="controls-heading">Controls</h2>
        <p>
          {list.dataSet.source === "mock"
            ? "These act on a running engine, and no engine runs: the figures are mock data. They are shown where they will be, and cannot be used."
            : "These would act on a running engine. The dashboard only reads a run record, so nothing here can change a run: they are shown where they will be, and cannot be used."}
        </p>
        <div className="actions">
          <Button unavailable>Pause the experiment</Button>
          <Button unavailable>Resume</Button>
          <Button unavailable>Stop a run</Button>
          <Button unavailable>Suspend an agent</Button>
        </div>
      </section>
      <section className="panel panel--wide" aria-labelledby="events-heading">
        <h2 id="events-heading">
          The newest {formatCount(list.events.length)} of {formatCount(list.total)} events
        </h2>
        <p>
          Every event of run {formatCount(list.run)} of {list.experimentId}
          {list.dataSet.source === "mock"
            ? ", and the failures of its other runs."
            : ", its only run."}
        </p>
        <div className="filters">
          <label>
            Show
            <select
              value={filter}
              onChange={(event) => {
                setFilter(isFilter(event.target.value) ? event.target.value : "all");
              }}
            >
              {(Object.keys(FILTERS) as Filter[]).map((key) => (
                <option key={key} value={key}>
                  {FILTERS[key].label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {/* As on the agents view: one region, there from the start, says what the filter leaves. */}
        <p role="status" className={shown.length === 0 ? undefined : "visually-hidden"}>
          {shown.length === 0
            ? "None of the listed events is of this kind."
            : `${formatCount(shown.length)} of the ${formatCount(list.events.length)} listed events shown.`}
        </p>
        {shown.length === 0 ? null : <EventTable events={shown} label={FILTERS[filter].label} />}
      </section>
    </div>
  );
}

/** What happened, newest first: verdicts, operator actions and failures. */
export function EventsView() {
  return (
    <ResearchLayout view="events" title="Events and failures" load={loadEvents}>
      {(list) => <Events list={list} />}
    </ResearchLayout>
  );
}
