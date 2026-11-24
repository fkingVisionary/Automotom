import type {
  ResearchAgentDetail,
  ResearchAgentList,
  ResearchEventList,
  ResearchExperimentList,
  ResearchSummary,
} from "@ecosystem/contracts";

/**
 * What the research dashboard reads, one method per API route. Every answer
 * says where its figures come from (`dataSet`). Two implementations: the
 * fixed mock data set (the default, synchronous), and one run record of
 * R-A1's engine, read from its file on every call (asynchronous).
 */
export interface ResearchReadModel {
  readonly summary: () => ResearchSummary | Promise<ResearchSummary>;
  readonly agents: () => ResearchAgentList | Promise<ResearchAgentList>;
  /** One agent, or undefined when the run shown has no agent with this id. */
  readonly agent: (
    agentId: string,
  ) => ResearchAgentDetail | undefined | Promise<ResearchAgentDetail | undefined>;
  readonly experiments: () => ResearchExperimentList | Promise<ResearchExperimentList>;
  readonly events: () => ResearchEventList | Promise<ResearchEventList>;
}

/** A read model whose answers are ready at once, such as the fixed mock data set. */
export interface SynchronousResearchReadModel extends ResearchReadModel {
  readonly summary: () => ResearchSummary;
  readonly agents: () => ResearchAgentList;
  readonly agent: (agentId: string) => ResearchAgentDetail | undefined;
  readonly experiments: () => ResearchExperimentList;
  readonly events: () => ResearchEventList;
}
