import type {
  HypothesisDetail,
  HypothesisRegister,
  HypothesisSummary,
  MandateDetail,
} from "@ecosystem/contracts";

// The command centre's tests' own hypothesis mandate (M5): one mandate whose
// loop registered three claims, confirmed one on held-out data and scored
// its forward prediction. In the product these records come from the
// database through the API.

export const HYPOTHESIS_MANDATE_ID = "6d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a10";
export const THIN_ID = "6d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a21";
export const PREMIUM_ID = "6d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a22";
export const REFUTED_ID = "6d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a23";
const MEMBER = (n: number): string => `6d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(30 + n)}`;
const AGENT = (n: number): string => `7d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(30 + n)}`;
const VERSION = (n: number): string => `8d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(30 + n)}`;
const EXPERIMENT = (n: number): string => `9d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(30 + n)}`;
const DECISION = (n: number): string => `5d1f0a62-3c4e-4d8e-9a47-5f2b1e0d9a${String(30 + n)}`;

const member = (
  n: number,
  role: "collector" | "proposer" | "challenger",
  parameters: MandateDetail["members"][number]["parameters"],
  slug: string,
): MandateDetail["members"][number] => ({
  id: MEMBER(n),
  agentId: AGENT(n),
  agentSlug: slug,
  agentStatus: "researching",
  role,
  generation: 0,
  parentMemberId: null,
  strategyVersionId: VERSION(n),
  strategyContentHash: "b".repeat(64),
  parameters,
  experimentId: EXPERIMENT(n),
  units: 3,
  completed: 3,
  failed: 0,
  verified: 3,
  calls: role === "collector" ? 120 : 0,
  latestDecision: null,
  createdAt: "2026-11-29T01:00:00.000Z",
});

export const HYPOTHESIS_MANDATE_DETAIL: MandateDetail = {
  id: HYPOTHESIS_MANDATE_ID,
  name: "eae-procurement-competition-v1",
  version: 1,
  status: "completed",
  contentHash: "a".repeat(64),
  objective: "Find cells of public procurement where competition is persistently thin.",
  registeredAt: "2026-11-29T00:50:00.000Z",
  activatedAt: "2026-11-29T00:55:00.000Z",
  expiresAt: "2027-05-01T00:55:00.000Z",
  endedAt: "2027-02-01T02:00:00.000Z",
  activeMembers: 0,
  calls: 120,
  costUsd: 0,
  // A hypothesis mandate's content is shown by its register, not read here.
  content: { kind: "hypothesis-research-v1" },
  endReason: "The mandate's work is done.",
  budget: {
    totalCalls: 120,
    limit: 3000,
    costUsd: 0,
    maxCostUsd: 5,
    perGeneration: [{ generation: 0, calls: 120 }],
    failedCalls: 0,
  },
  population: [],
  members: [
    member(
      1,
      "collector",
      { source: "ted", cpvDivisions: ["72"], countries: ["POL"] },
      "m-aaaaaaaa-collector",
    ),
    member(2, "proposer", { generator: "scanner", proposals: 8 }, "m-aaaaaaaa-proposer-scanner"),
    member(3, "challenger", { challenge: "dominant-buyer" }, "m-aaaaaaaa-challenger-dominant"),
  ],
  evaluations: [],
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
      kind: "nominations-frozen",
      memberId: null,
      details: {},
      recordedBy: "eae_evaluator",
      recordedAt: "2026-11-29T01:30:00.000Z",
    },
    {
      sequence: 3,
      kind: "forward-registration-closed",
      memberId: null,
      details: {},
      recordedBy: "eae_evaluator",
      recordedAt: "2026-11-29T02:00:00.000Z",
    },
  ],
  attention: [],
};

const proposer = {
  agentId: AGENT(2),
  agentSlug: "m-aaaaaaaa-proposer-scanner",
  generator: "scanner",
};

const CELL = { cpvGroup: "722", country: "POL", procedure: "open" } as const;

const THIN: HypothesisSummary = {
  id: THIN_ID,
  mandateId: HYPOTHESIS_MANDATE_ID,
  claim: { family: "thin-competition", cells: [CELL] },
  claimHash: "c".repeat(64),
  generation: 0,
  proposer,
  registeredAt: "2026-11-29T01:05:00.000Z",
  status: "forward-validated",
  forwardOnly: false,
};

export const HYPOTHESIS_REGISTER: HypothesisRegister = {
  mandateId: HYPOTHESIS_MANDATE_ID,
  stage: "scored",
  counters: {
    registered: 3,
    nominated: 2,
    confirmed: 1,
    refuted: 1,
    forwardRegistered: 1,
    forwardValidated: 1,
  },
  budget: { hypotheses: 30, nominations: { "thin-competition": 3, premium: 1 }, forward: 2 },
  hypotheses: [
    THIN,
    {
      ...THIN,
      id: PREMIUM_ID,
      claim: { family: "premium", cells: [CELL] },
      claimHash: "d".repeat(64),
      status: "incomplete",
    },
    {
      ...THIN,
      id: REFUTED_ID,
      claim: {
        family: "thin-competition",
        cells: [{ cpvGroup: "791", country: "CZE", procedure: "other" }],
      },
      claimHash: "e".repeat(64),
      generation: 1,
      status: "refuted-in-exploration",
      forwardOnly: true,
    },
  ],
};

const test = (
  stage: HypothesisDetail["tests"][number]["stage"],
  window: HypothesisDetail["tests"][number]["window"],
  changes: Partial<HypothesisDetail["tests"][number]>,
): HypothesisDetail["tests"][number] => ({
  kind: "hypothesis-test",
  unit: 0,
  stage,
  hypothesisId: THIN_ID,
  claimHash: "c".repeat(64),
  window,
  engineVersion: "eae-hypothesis-1",
  agentId: AGENT(1),
  thin: null,
  premium: null,
  challenge: null,
  count: null,
  power: null,
  brierSkill: null,
  ...changes,
});

const STATISTICS = {
  lots: 400,
  buyers: 30,
  singles: 248,
  missing: 4,
  share: 0.62,
  rest: 0.2,
  excess: 0.42,
  lower80: 0.36,
  lower95: 0.31,
  designEffect: 1.4,
  pValue: 0.0001,
};

export const HYPOTHESIS_DETAIL: HypothesisDetail = {
  ...THIN,
  rationale: "The cell's single-bid share exceeds its country's by a wide margin in exploration.",
  information: { data: [], results: [], shown: ["exploration"] },
  informationHash: "f".repeat(64),
  decisions: [
    {
      id: DECISION(1),
      kind: "nominated",
      recordedAt: "2026-11-29T01:30:00.000Z",
      document: {},
    },
    {
      id: DECISION(2),
      kind: "confirmed",
      recordedAt: "2026-11-29T01:40:00.000Z",
      document: {},
    },
    {
      id: DECISION(3),
      kind: "forward-registered",
      recordedAt: "2026-11-29T02:00:00.000Z",
      document: {},
    },
    {
      id: DECISION(4),
      kind: "forward-validated",
      recordedAt: "2027-02-01T02:00:00.000Z",
      document: {},
    },
  ],
  tests: [
    test("screen", "exploration", { thin: STATISTICS }),
    test("confirm", "confirmation", { thin: { ...STATISTICS, lots: 900, singles: 540 } }),
    test("challenge-confirmation", "confirmation", {
      challenge: {
        kind: "xml-rederivation",
        refuted: false,
        reason: "sources-agree",
        compared: 120,
        disagreed: 2,
      },
    }),
    test("forward-power", "confirmation", {
      power: {
        p0: 0.2,
        p1: 0.53,
        designEffect: 1.4,
        minimumLots: 53,
        minimumBuyers: 5,
        expectedLots: 140,
        expectedBuyers: 22,
        effect: null,
        testable: true,
        reason: "powered",
        rest: { known: true, countries: [{ country: "POL", claimLots: 900, restLots: 12_000 }] },
        contestability: {
          lots: 900,
          newSupplierShare: 0.18,
          newSupplierInterval: [0.15, 0.21],
          topSupplierShare: 0.42,
          openProcedureShare: 1,
          medianLotsPerNotice: 1,
          buyers: 30,
          structuralFlags: [],
        },
      },
    }),
    test("forward-count", "forward", {
      count: { eligible: 150, buyers: 24, missingShare: 0.02, sourceChanged: false },
    }),
  ],
  dossier: {
    hypothesisId: THIN_ID,
    cells: [CELL],
    thinCompetition: "forward-validated",
    premium: "incomplete",
    contestability: {
      lots: 900,
      newSupplierShare: 0.18,
      newSupplierInterval: [0.15, 0.21],
      topSupplierShare: 0.42,
      openProcedureShare: 1,
      medianLotsPerNotice: 1,
      buyers: 30,
      structuralFlags: [],
    },
    notEstablished: ["whether a new supplier would win", "at what cost"],
    eligibleForReview: true,
  },
};
