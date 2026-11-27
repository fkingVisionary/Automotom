import { NotFoundPage } from "../shell/pages/NotFoundPage.js";
import { useFragment } from "../shell/router.js";

import { registryLocationOf, type RegistryLocation } from "./routes.js";
import { ActivityView } from "./views/ActivityView.js";
import { AgentsView } from "./views/AgentsView.js";
import { AgentView } from "./views/AgentView.js";
import { StrategiesView } from "./views/StrategiesView.js";
import { StrategyView } from "./views/StrategyView.js";

function View({ location }: { readonly location: RegistryLocation }) {
  switch (location.view) {
    case "agents":
      return <AgentsView />;
    case "agent":
      return <AgentView agentId={location.agentId} />;
    case "strategies":
      return <StrategiesView />;
    case "strategy":
      return <StrategyView strategyId={location.strategyId} />;
    case "activity":
      return <ActivityView />;
  }
}

/**
 * The agent and strategy registry (M1) and the audit trail, from the
 * database. Each view is a page of its own: a new fragment mounts it afresh,
 * so its heading takes the focus and it reads its data again.
 */
export function RegistryPage() {
  const fragment = useFragment();
  const location = registryLocationOf(fragment);
  if (location === undefined) {
    return <NotFoundPage />;
  }
  return <View key={fragment} location={location} />;
}
