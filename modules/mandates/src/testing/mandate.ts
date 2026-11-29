import {
  mandateContentSchema,
  signTestCriticalWins,
  type MandateContent,
} from "@ecosystem/contracts";

// Test-only: a small mandate with a four-strategy method space, two
// exploration questions and four held-out questions, whose fake sources
// (./sources.ts) make the cost-term, citation-ranked strategies the best.

const question = (id: string, topic: string, anchor: number) => ({
  id,
  label: `Does ${topic} survive trading costs?`,
  topic: [topic],
  anchor: { openalexId: `W${String(anchor)}`, title: `The ${topic} anchor` },
});

export function testMandate(
  name: string,
  change: (content: MandateContent) => MandateContent = (content) => content,
): MandateContent {
  const validation = [
    question("value", "value premium", 9_000_001),
    question("size", "size premium", 9_000_002),
    question("profitability", "profitability premium", 9_000_003),
    question("reversal", "short term reversal", 9_000_004),
  ];
  const content: MandateContent = {
    name,
    objective: {
      statement: "Map the published evidence on whether equity anomalies survive trading costs.",
      domain: "empirical asset pricing",
      exploration: [
        question("momentum", "momentum returns", 9_000_011),
        question("accruals", "accruals anomaly", 9_000_012),
      ],
      validation,
    },
    methods: {
      kinds: ["literature-search-v1"],
      space: {
        provider: ["openalex"],
        terms: ["topic", "topic-and-costs"],
        field: ["title-and-abstract"],
        fromYear: [null],
        articlesOnly: [true],
        sort: ["relevance", "citations"],
        resultsPerQuestion: [10],
        lexicon: ["costs-narrow-v1"],
      },
      baseline: {
        provider: "openalex",
        terms: "topic",
        field: "title-and-abstract",
        fromYear: null,
        articlesOnly: true,
        sort: "relevance",
        resultsPerQuestion: 10,
        lexicon: "costs-narrow-v1",
      },
    },
    providers: [{ name: "openalex", pricePerCallUsd: 0.001 }],
    population: {
      initial: 2,
      maxActive: 2,
      maxAgents: 4,
      maxGenerations: 2,
      variationsPerEligible: 1,
      replaceRetired: true,
    },
    budget: { totalCalls: 200, perAgentCalls: 20, perGenerationCalls: 100, maxCostUsd: 1 },
    evaluation: {
      procedure: "eae-research-evidence-v1",
      minimumPassages: 2,
      minimumWorks: 5,
      objective: { metric: "anchor-citation-precision", threshold: 0.55 },
      validation: {
        alpha: 0.2,
        maxValidations: 2,
        criticalWins: signTestCriticalWins(validation.length, 0.2 / 2),
      },
    },
    duration: { hours: 24 },
    authority: {
      reservedToOwner: ["activate", "amend", "extend-budget", "resume", "promote"],
      environment: "A",
    },
  };
  return mandateContentSchema.parse(change(content));
}
