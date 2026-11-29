import type {
  MandateContent,
  MandateDetail,
  MandateList,
  ResearchEvaluationDetail,
} from "@ecosystem/contracts";

// The command centre's tests' own research mandate (M4): one mandate whose
// loop explored three strategies, validated one, and retired two. In the
// product these records come from the database through the API.

export const MANDATE_ID = "6c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a10";
export const MANDATE_HASH = "a".repeat(64);
export const EXPLORER_ID = "6c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a11";
export const VALIDATOR_ID = "6c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a12";
export const BASELINE_ID = "6c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a13";
export const RETIRED_ID = "6c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a14";
const AGENT = (n: number): string => `7c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(10 + n)}`;
const VERSION = (n: number): string => `8c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(10 + n)}`;
const EXPERIMENT = (n: number): string => `9c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(10 + n)}`;
export const RESEARCH_EVALUATION_ID = "5c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a10";
const ATTEMPT = "4c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a10";
const VERIFICATION = "4c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a11";

const question = (id: string, topic: string, anchor: number) => ({
  id,
  label: `Does ${topic} survive costs?`,
  topic: [topic],
  anchor: { openalexId: `W${String(anchor)}`, title: `${topic} anchor` },
});

const PARAMETERS = {
  provider: "openalex",
  terms: "topic-and-costs",
  field: "title-and-abstract",
  fromYear: 1995,
  articlesOnly: true,
  sort: "citations",
  resultsPerQuestion: 25,
  lexicon: "costs-narrow-v1",
} as const;

const BASELINE = {
  ...PARAMETERS,
  terms: "topic",
  field: "full",
  fromYear: null,
  sort: "relevance",
} as const;

export const MANDATE_CONTENT: MandateContent = {
  name: "anomalies-after-costs-v1",
  objective: {
    statement: "Map the published evidence on whether equity anomalies survive trading costs.",
    domain: "empirical asset pricing",
    exploration: [question("momentum", "momentum", 2125520394)],
    validation: [
      question("value", "value premium", 2166215547),
      question("size", "size effect", 2116347131),
      question("accruals", "accruals anomaly", 1596216439),
      question("drift", "earnings drift", 2044758379),
    ],
  },
  methods: {
    kinds: ["literature-search-v1"],
    space: {
      provider: ["openalex"],
      terms: ["topic", "topic-and-costs"],
      field: ["title-and-abstract"],
      fromYear: [1995],
      articlesOnly: [true],
      sort: ["citations"],
      resultsPerQuestion: [25],
      lexicon: ["costs-narrow-v1"],
    },
    baseline: BASELINE,
  },
  providers: [{ name: "openalex", pricePerCallUsd: 0 }],
  population: {
    initial: 2,
    maxActive: 2,
    maxAgents: 2,
    maxGenerations: 1,
    variationsPerEligible: 0,
    replaceRetired: false,
  },
  budget: { totalCalls: 100, perAgentCalls: 20, perGenerationCalls: 100, maxCostUsd: 0 },
  evaluation: {
    procedure: "eae-research-evidence-v1",
    minimumPassages: 5,
    minimumWorks: 20,
    objective: { metric: "anchor-citation-precision", threshold: 0.5 },
    validation: { alpha: 0.1, maxValidations: 1, criticalWins: 4 },
  },
  duration: { hours: 6 },
  authority: { reservedToOwner: ["activate", "resume", "amend"], environment: "A" },
};

const member = (
  n: number,
  id: string,
  role: "explorer" | "validator" | "baseline",
  changes: Partial<MandateDetail["members"][number]> = {},
): MandateDetail["members"][number] => ({
  id,
  agentId: AGENT(n),
  agentSlug: `m-aaaaaaaa-${role === "explorer" ? "e" : role === "validator" ? "v" : "base"}0${String(n)}`,
  agentStatus: "researching",
  role,
  generation: 0,
  parentMemberId: null,
  strategyVersionId: VERSION(n),
  strategyContentHash: "b".repeat(64),
  parameters: role === "baseline" ? BASELINE : PARAMETERS,
  experimentId: EXPERIMENT(n),
  units: role === "explorer" ? 1 : 4,
  completed: role === "explorer" ? 1 : 4,
  failed: 0,
  verified: role === "explorer" ? 1 : 4,
  calls: role === "explorer" ? 2 : 8,
  latestDecision: null,
  createdAt: "2026-11-29T01:00:00.000Z",
  ...changes,
});

export const MANDATE_SUMMARY: MandateList["mandates"][number] = {
  id: MANDATE_ID,
  name: "anomalies-after-costs-v1",
  version: 1,
  status: "completed",
  contentHash: MANDATE_HASH,
  objective: MANDATE_CONTENT.objective.statement,
  registeredAt: "2026-11-29T00:50:00.000Z",
  activatedAt: "2026-11-29T00:55:00.000Z",
  expiresAt: "2026-11-29T06:55:00.000Z",
  endedAt: "2026-11-29T02:00:00.000Z",
  members: 4,
  activeMembers: 0,
  calls: 20,
  costUsd: 0,
};

export const MANDATE_LIST: MandateList = { mandates: [MANDATE_SUMMARY] };

/** The explorer's evaluation, as the mandate lists it. */
const ELIGIBLE: MandateDetail["evaluations"][number] = {
  id: RESEARCH_EVALUATION_ID,
  sequence: 1,
  memberId: EXPLORER_ID,
  agentId: AGENT(1),
  phase: "exploration",
  decision: "eligible-for-investigation",
  meanPrecision: 0.64,
  passages: 7,
  works: 25,
  explored: 1,
  retiredAgent: false,
  evaluator: "eae_evaluator",
  recordedAt: "2026-11-29T01:10:00.000Z",
};

export const MANDATE_DETAIL: MandateDetail = {
  ...MANDATE_SUMMARY,
  content: MANDATE_CONTENT,
  endReason: "The mandate's work is done.",
  budget: {
    totalCalls: 20,
    limit: 100,
    costUsd: 0,
    maxCostUsd: 0,
    perGeneration: [{ generation: 0, calls: 20 }],
    failedCalls: 1,
  },
  population: [{ generation: 0, explorers: 2, active: 0, retired: 1 }],
  members: [
    member(1, EXPLORER_ID, "explorer", { latestDecision: "eligible-for-investigation" }),
    member(4, RETIRED_ID, "explorer", {
      agentStatus: "retired",
      latestDecision: "objective-not-met",
      parameters: { ...PARAMETERS, terms: "topic" },
    }),
    member(3, BASELINE_ID, "baseline"),
    member(2, VALIDATOR_ID, "validator", {
      parentMemberId: EXPLORER_ID,
      strategyVersionId: VERSION(1),
      latestDecision: "validated",
    }),
  ],
  evaluations: [
    ELIGIBLE,
    {
      id: "5c1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a11",
      sequence: 2,
      memberId: RETIRED_ID,
      agentId: AGENT(4),
      phase: "exploration",
      decision: "objective-not-met",
      meanPrecision: 0.2,
      passages: 6,
      works: 25,
      explored: 2,
      retiredAgent: true,
      evaluator: "eae_evaluator",
      recordedAt: "2026-11-29T01:11:00.000Z",
    },
  ],
  events: [
    {
      sequence: 1,
      kind: "activated",
      memberId: null,
      details: {},
      recordedBy: "eae_owner",
      recordedAt: "2026-11-29T00:55:00.000Z",
    },
    {
      sequence: 2,
      kind: "selected-for-validation",
      memberId: EXPLORER_ID,
      details: { explored: 2, selection: 1, strategyVersionId: VERSION(1) },
      recordedBy: "eae_api",
      recordedAt: "2026-11-29T01:12:00.000Z",
    },
  ],
  attention: [{ memberId: RETIRED_ID, reason: "unit-failed:provider-failed" }],
};

export const RESEARCH_EVALUATION_DETAIL: ResearchEvaluationDetail = {
  ...ELIGIBLE,
  document: {
    kind: "research-evaluation",
    procedure: "eae-research-evidence-v1",
    mandate: { id: MANDATE_ID, contentHash: MANDATE_HASH },
    member: { id: EXPLORER_ID, role: "explorer", generation: 0 },
    agent: {
      id: AGENT(1),
      slug: "m-aaaaaaaa-e01",
      strategyVersionId: VERSION(1),
      strategyContentHash: "b".repeat(64),
    },
    experiment: { id: EXPERIMENT(1), specificationHash: "c".repeat(64) },
    phase: "exploration",
    inputHash: "d".repeat(64),
    inputs: [
      {
        attemptId: ATTEMPT,
        unitIndex: 0,
        question: "momentum",
        resultHash: "e".repeat(64),
        verificationAttemptId: VERIFICATION,
      },
    ],
    baselineInputs: [],
    findings: [],
    metrics: {
      units: 1,
      completed: 1,
      verified: 1,
      passages: 7,
      works: 25,
      meanPrecision: 0.64,
      perQuestion: [{ question: "momentum", precision: 0.64, baselinePrecision: null }],
      wins: null,
      criticalWins: null,
      explored: 1,
      validationSlots: 1,
      calls: 2,
      costUsd: 0,
    },
    decision: "eligible-for-investigation",
    rationale:
      "Exploration met the objective: an exploratory finding worth investigating, not a qualification.",
  },
  evidence: [
    {
      question: "momentum",
      works: [
        { id: "W2", title: "Momentum and costs", year: 2004, citesAnchor: true },
        { id: "W3", title: "Trading frictions", year: 2010, citesAnchor: false },
      ],
      passages: [
        {
          workId: "W2",
          text: "Momentum profits remain significant after transaction costs.",
          stance: "survives",
        },
      ],
      findings: { survives: 1, eliminated: 0, unclear: 0, shareSurvives: 1 },
    },
  ],
};
