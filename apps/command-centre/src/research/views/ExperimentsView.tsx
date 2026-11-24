import type { ResearchExperimentList } from "@ecosystem/contracts";

import { ResearchLayout } from "../layout.js";
import { ExperimentFacts } from "../shared.js";
import type { ResearchLoad } from "../useResearch.js";

const loadExperiments: ResearchLoad<ResearchExperimentList> = (api, signal) =>
  api.researchExperiments(signal);

/** The experiments: what each is, how far it has gone, and how to reproduce it. */
export function ExperimentsView() {
  return (
    <ResearchLayout view="experiments" title="Experiments" load={loadExperiments}>
      {({ experiments, dataSet }) => (
        <div className="research-grid">
          {experiments.map((experiment) => (
            <section
              key={experiment.id}
              className="panel"
              aria-labelledby={`experiment-${experiment.id}-heading`}
            >
              <h2 id={`experiment-${experiment.id}-heading`}>
                {experiment.name} ({experiment.id})
              </h2>
              <ExperimentFacts experiment={experiment} source={dataSet.source} />
            </section>
          ))}
        </div>
      )}
    </ResearchLayout>
  );
}
