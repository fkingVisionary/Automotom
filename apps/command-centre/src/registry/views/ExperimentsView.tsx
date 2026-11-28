import type { ExperimentList } from "@ecosystem/contracts";

import { formatCount } from "../../research/format.js";
import { formatDateAndTime } from "../../ui/time.js";
import { PURPOSE_LABELS } from "../evaluation-labels.js";
import { RegistryLayout } from "../layout.js";
import { experimentFragment } from "../routes.js";
import type { RegistryLoad } from "../useRegistry.js";

const load: RegistryLoad<ExperimentList> = (api, signal) => api.experiments(signal);

/** Every experiment in the ledger, newest first, with its progress. */
export function ExperimentsView() {
  return (
    <RegistryLayout title="Experiments" load={load}>
      {({ experiments }) =>
        experiments.length === 0 ? (
          <p className="research__note">The ledger has no experiments yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <caption className="visually-hidden">Experiments, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Experiment</th>
                  <th scope="col">Purpose</th>
                  <th scope="col">Methodology</th>
                  <th scope="col" className="number">
                    Units
                  </th>
                  <th scope="col" className="number">
                    Completed
                  </th>
                  <th scope="col">Registered</th>
                </tr>
              </thead>
              <tbody>
                {experiments.map((experiment) => (
                  <tr key={experiment.id}>
                    <th scope="row">
                      <a href={experimentFragment(experiment.id)}>{experiment.slug}</a>
                    </th>
                    <td>{PURPOSE_LABELS[experiment.purpose]}</td>
                    <td>
                      <code>{experiment.methodology}</code>
                    </td>
                    <td className="number">{formatCount(experiment.unitCount)}</td>
                    <td className="number">{formatCount(experiment.progress.completed)}</td>
                    <td>{formatDateAndTime(experiment.createdAt)}</td>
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
