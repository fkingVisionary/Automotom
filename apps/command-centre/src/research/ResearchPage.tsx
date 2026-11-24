import { NotFoundPage } from "../shell/pages/NotFoundPage.js";
import { useFragment } from "../shell/router.js";

import { researchLocationOf, type ResearchLocation } from "./routes.js";
import { AgentsView } from "./views/AgentsView.js";
import { AgentView } from "./views/AgentView.js";
import { EventsView } from "./views/EventsView.js";
import { EvidenceView } from "./views/EvidenceView.js";
import { ExperimentsView } from "./views/ExperimentsView.js";
import { LineageView } from "./views/LineageView.js";
import { PopulationView } from "./views/PopulationView.js";
import { StrategiesView } from "./views/StrategiesView.js";
import { SummaryView } from "./views/SummaryView.js";

function View({ location }: { readonly location: ResearchLocation }) {
  switch (location.view) {
    case "summary":
      return <SummaryView />;
    case "agents":
      return <AgentsView />;
    case "agent":
      return <AgentView agentId={location.agentId} />;
    case "evidence":
      return <EvidenceView />;
    case "population":
      return <PopulationView />;
    case "strategies":
      return <StrategiesView />;
    case "lineage":
      return <LineageView />;
    case "experiments":
      return <ExperimentsView />;
    case "events":
      return <EventsView />;
  }
}

/**
 * Environment A's research dashboard. Each view is a page of its own: a new
 * fragment mounts it afresh, so its heading takes the focus and it reads its
 * data again.
 */
export function ResearchPage() {
  const fragment = useFragment();
  const location = researchLocationOf(fragment);
  if (location === undefined) {
    return <NotFoundPage />;
  }
  return <View key={fragment} location={location} />;
}
