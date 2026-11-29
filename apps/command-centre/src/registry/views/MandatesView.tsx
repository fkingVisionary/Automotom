import type { MandateList } from "@ecosystem/contracts";

import { formatCount } from "../../research/format.js";
import { StatusBadge } from "../../ui/StatusBadge.js";
import { formatDateAndTime } from "../../ui/time.js";
import { RegistryLayout } from "../layout.js";
import { MANDATE_STATUS_LABELS, MANDATE_STATUS_TONES } from "../mandate-labels.js";
import { mandateFragment } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

const load: RegistryLoad<MandateList> = (api, signal) => api.mandates(signal);

/** Every research mandate, newest first: what each is for, and what its loop has spent. */
export function MandatesView() {
  return (
    <RegistryLayout title="Mandates" load={load}>
      {({ mandates }) =>
        mandates.length === 0 ? (
          <p className="research__note">
            No mandate is registered. The owner registers and activates one (pnpm mandate).
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="visually-hidden">Research mandates, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Mandate</th>
                  <th scope="col">Status</th>
                  <th scope="col">Objective</th>
                  <th scope="col" className="number">
                    Agents
                  </th>
                  <th scope="col" className="number">
                    Researching
                  </th>
                  <th scope="col" className="number">
                    Provider calls
                  </th>
                  <th scope="col">Expires</th>
                </tr>
              </thead>
              <tbody>
                {mandates.map((mandate) => (
                  <tr key={mandate.id}>
                    <th scope="row">
                      <a href={mandateFragment(mandate.id)}>{mandate.name}</a>
                    </th>
                    <td>
                      <StatusBadge
                        tone={MANDATE_STATUS_TONES[mandate.status]}
                        label={MANDATE_STATUS_LABELS[mandate.status]}
                      />
                    </td>
                    <td>{mandate.objective}</td>
                    <td className="number">{formatCount(mandate.members)}</td>
                    <td className="number">{formatCount(mandate.activeMembers)}</td>
                    <td className="number">{formatCount(mandate.calls)}</td>
                    <td>
                      {mandate.expiresAt === null
                        ? "Not active"
                        : formatDateAndTime(mandate.expiresAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </RegistryLayout>
  );
}
