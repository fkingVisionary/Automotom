import type {
  ResearchAgentDetail,
  ResearchAgentList,
  ResearchEventList,
  ResearchExperimentList,
  ResearchSummary,
} from "@ecosystem/contracts";

/**
 * What the research dashboard reads, one method per API route. Every answer
 * says where its figures come from (`dataSet`). The only implementation is
 * the fixed mock data set; an engine would be another, once it is
 * separately authorized.
 */
export interface ResearchReadModel {
  readonly summary: () => ResearchSummary;
  readonly agents: () => ResearchAgentList;
  /** One agent, or undefined when the run shown has no agent with this id. */
  readonly agent: (agentId: string) => ResearchAgentDetail | undefined;
  readonly experiments: () => ResearchExperimentList;
  readonly events: () => ResearchEventList;
}
