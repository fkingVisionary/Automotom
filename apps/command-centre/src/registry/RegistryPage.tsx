import { NotFoundPage } from "../shell/pages/NotFoundPage.js";
import { useFragment } from "../shell/router.js";

import { registryLocationOf, type RegistryLocation } from "./routes.js";
import { ActivityView } from "./views/ActivityView.js";
import { AgentsView } from "./views/AgentsView.js";
import { AgentView } from "./views/AgentView.js";
import { EvaluationView } from "./views/EvaluationView.js";
import { ExperimentsView } from "./views/ExperimentsView.js";
import { ExperimentView } from "./views/ExperimentView.js";
import { HypothesisView } from "./views/HypothesisView.js";
import { MandatesView } from "./views/MandatesView.js";
import { MandateView } from "./views/MandateView.js";
import { ResearchEvaluationView } from "./views/ResearchEvaluationView.js";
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
    case "experiments":
      return <ExperimentsView />;
    case "experiment":
      return <ExperimentView experimentId={location.experimentId} />;
    case "evaluation":
      return <EvaluationView evaluationId={location.evaluationId} />;
    case "mandates":
      return <MandatesView />;
    case "mandate":
      return <MandateView mandateId={location.mandateId} />;
    case "research-evaluation":
      return <ResearchEvaluationView evaluationId={location.evaluationId} />;
    case "hypothesis":
      return <HypothesisView hypothesisId={location.hypothesisId} />;
  }
}

/**
 * The agent and strategy registry (M1), the research ledger's experiments
 * (M2) and evaluations (M3), research mandates and their loop (M4), the
 * hypotheses of hypothesis research (M5), and the audit trail, from the database. Each view is a page of its own: a new fragment mounts it afresh,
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
