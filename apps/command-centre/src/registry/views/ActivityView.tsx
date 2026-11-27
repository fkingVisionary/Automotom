import type { AuditPage, AuditRecord } from "@ecosystem/contracts";
import { useCallback, useRef, useState } from "react";

import { formatCount } from "../../research/format.js";
import { Button } from "../../ui/Button.js";
import { PageHeading } from "../../ui/PageHeading.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import { ACTOR_LABELS, OUTCOME_LABELS, OUTCOME_TONES } from "../labels.js";
import { Data } from "../layout.js";
import { agentFragment, strategyFragment } from "../routes.js";
import { useRegistry, type RegistryLoad } from "../useRegistry.js";

/** The record's resource, linked when the command centre has a page for it. */
function Resource({ record }: { readonly record: AuditRecord }) {
  if (record.resourceId === null) {
    return <>{record.resourceType}</>;
  }
  switch (record.resourceType) {
    case "agent":
      return <a href={agentFragment(record.resourceId)}>Agent</a>;
    case "strategy":
      return <a href={strategyFragment(record.resourceId)}>Strategy</a>;
    default:
      return <>{record.resourceType}</>;
  }
}

function AuditTable({ page }: { readonly page: AuditPage }) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <caption className="visually-hidden">Audit records, newest first</caption>
        <thead>
          <tr>
            <th scope="col" className="number">
              No.
            </th>
            <th scope="col">Action</th>
            <th scope="col">Outcome</th>
            <th scope="col">Actor</th>
            <th scope="col">Resource</th>
            <th scope="col">When</th>
          </tr>
        </thead>
        <tbody>
          {page.records.map((record) => (
            <tr key={record.id}>
              <td className="number">{formatCount(record.sequence)}</td>
              <th scope="row">
                <code>{record.action}</code>
              </th>
              <td>
                <StatusBadge
                  tone={OUTCOME_TONES[record.outcome]}
                  label={OUTCOME_LABELS[record.outcome]}
                />
              </td>
              <td>{ACTOR_LABELS[record.actorType]}</td>
              <td>
                <Resource record={record} />
              </td>
              <td>{formatDateAndTime(record.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The audit trail: what was done, by whom, with what outcome; newest first. */
export function ActivityView() {
  const heading = useRef<HTMLHeadingElement>(null);
  const section = useRef<HTMLHeadingElement>(null);
  // The cursors of the pages before this one, so "Newer records" can go back.
  const [cursors, setCursors] = useState<readonly (number | undefined)[]>([undefined]);
  const before = cursors.at(-1);
  const load = useCallback<RegistryLoad<AuditPage>>(
    (api, signal) => api.auditPage(before, signal),
    [before],
  );
  const { state, retry } = useRegistry(load);
  return (
    <>
      <PageHeading ref={heading}>Activity</PageHeading>
      <p className="research__note" role="note">
        The audit trail is append-only: the database refuses to change or delete a record. Sign-ins,
        sign-outs and every change to the registry are recorded, and so are refused sign-ins and
        refused lifecycle transitions.
      </p>
      <section className="panel panel--wide" aria-labelledby="activity-heading">
        <h2 id="activity-heading" tabIndex={-1} ref={section}>
          Audit records
        </h2>
        <Data state={state} retry={retry} heading={heading}>
          {(page) => (
            <>
              {page.records.length === 0 ? (
                <p role="status">
                  {cursors.length > 1 ? "No older records." : "No activity is recorded yet."}
                </p>
              ) : (
                <AuditTable page={page} />
              )}
              <div className="pager">
                {cursors.length > 1 ? (
                  <Button
                    onPress={() => {
                      // The button goes while the page is read: the focus goes to the section first.
                      section.current?.focus();
                      setCursors((previous) => previous.slice(0, -1));
                    }}
                  >
                    Newer records
                  </Button>
                ) : null}
                {page.nextBefore === null ? null : (
                  <Button
                    onPress={() => {
                      const next = page.nextBefore;
                      if (next !== null) {
                        section.current?.focus();
                        setCursors((previous) => [...previous, next]);
                      }
                    }}
                  >
                    Older records
                  </Button>
                )}
              </div>
            </>
          )}
        </Data>
      </section>
    </>
  );
}
