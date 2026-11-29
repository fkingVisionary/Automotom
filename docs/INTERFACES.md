# Interface Contracts — Initial

All shared interfaces live in `packages/contracts`. Validate runtime inputs with Zod. Prefer discriminated unions and explicit error types.

## Status of this document

As of milestone M1 (2026-11-27). The words are used as defined in [OPPORTUNITY_DISCOVERY.md](OPPORTUNITY_DISCOVERY.md), section 1.

| Section                              | Status                                                                                        |
| ------------------------------------ | --------------------------------------------------------------------------------------------- |
| Research agent registry (M1)         | **Implemented** (`packages/contracts/src/agents.ts`; see below).                              |
| Research execution and evidence (M2) | **Implemented** (`packages/contracts/src/experiments.ts`; see below).                         |
| Agent, Runtime adapter, Registry     | **Approved** for runtime agents, not implemented. Nothing of them is in `packages/contracts`. |
| Model router, Wallet adapter         | **Approved** for a later phase, not implemented.                                              |
| API envelope                         | **Implemented** (`packages/contracts/src/api.ts`), with the additions listed under it.        |
| Opportunity discovery                | **Proposed** by P0-013. Not approved. Nothing of it is in `packages/contracts`.               |

## Research agent registry (M1)

Implemented in `packages/contracts/src/agents.ts`, `modules/agents` and `apps/api/src/routes/agents.ts`; the tables are in `DATABASE_SCHEMA.md`. A research agent is a record, not a runtime: it has an immutable identity (UUID, registry number, slug), one immutable strategy version, an optional parent (its generation is the parent's plus one), and a lifecycle with the statuses `proposed`, `rejected`, `registered`, `researching`, `suspended` and `retired`. `rejected` and `retired` are terminal. Its lifecycle is narrower than the `AgentStatus` below, which is for runtime agents; `docs/DECISIONS.md` (V12) reconciles both with the EAE proposal. Every route is the supervisor's (`requireRole("supervisor")`):

| Route                                          | What it does                                                                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/strategies`                       | Every strategy, with its latest version and the agents that hold it.                                                  |
| `POST /api/v1/strategies`                      | A new strategy and its version 1. The definition is validated and hashed (SHA-256, canonical JSON).                   |
| `GET /api/v1/strategies/:strategyId`           | One strategy and every version, newest first.                                                                         |
| `POST /api/v1/strategies/:strategyId/versions` | A new version. An identical definition (the same hash) is refused.                                                    |
| `GET /api/v1/agents`                           | A page of agents in registry order, by status, strategy or parent; `after` is the cursor.                             |
| `GET /api/v1/agents/summary`                   | Counts by status and generation.                                                                                      |
| `POST /api/v1/agents`                          | One agent, `registered` or `proposed`.                                                                                |
| `POST /api/v1/agents/batch`                    | Up to 1,000 agents in one transaction.                                                                                |
| `GET /api/v1/agents/:agentId`                  | One agent, its parent and children, its latest 100 lifecycle events and their count, and the transitions allowed now. |
| `POST /api/v1/agents/:agentId/transitions`     | One lifecycle transition; an illegal one is refused with `409 CONFLICT` and audited as refused.                       |
| `GET /api/v1/audit`                            | The audit trail, newest first; `before` pages back.                                                                   |
| `GET /api/v1/system/metrics`                   | Since the process started: requests and latencies by route, memory, and the database pool.                            |

## Research execution and evidence (M2)

Implemented in `packages/contracts/src/experiments.ts`, `modules/experiments`, `apps/api/src/routes/experiments.ts` and `apps/orchestrator`; the tables are in `DATABASE_SCHEMA.md`, "Research execution ledger". An **experiment** is an immutable specification, stored as canonical JSON and identified by its SHA-256. Its methodology is `r1-single-agent-v1` (registry agents, each pinned by strategy version, content hash and parameters, run one at a time) or `r1-cohort-v1` (a drawn or registry population stepped through R1's cohort procedures). It names the engine version it runs on and the seed namespace of every rng-v1 stream it draws. Its **units** are its runs and, if asked, an evaluation over the runs' counted results. An **attempt** executes one unit: recorded `running` before the engine starts, then `completed` (with its result's hash), `failed` (with a fixed error code) or `interrupted`. It is `counted`, at most one running or completed per unit, or `verification`, a re-execution whose outcome (`matched` or `mismatched`) the database computes. Every route is the supervisor's:

| Route                                               | What it does                                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/experiments`                           | Every experiment, newest first, with its progress (units completed, running, pending, failed, blocked).                              |
| `POST /api/v1/experiments`                          | A new experiment: from researching registry agents (pinned now) or a drawn population. Refused for an agent not researching.         |
| `GET /api/v1/experiments/:experimentId`             | Its specification, progress, its evaluation's counted result, and its latest 200 attempts with their count.                          |
| `POST /api/v1/experiments/:experimentId/executions` | Queue every unit's counted execution. The body names the specification's hash; another hash, or a second request, is `409`.          |
| `POST /api/v1/experiments/:experimentId/retries`    | Queue its failed or blocked counted units again; the body names the specification's hash. Each new attempt names the one it retries. |
| `GET /api/v1/attempts/:attemptId`                   | One attempt, its result's provenance (and the result itself up to 256 KB), and its verifications.                                    |
| `POST /api/v1/attempts/:attemptId/verifications`    | Queue a verification of a completed counted platform attempt. Never for a verification or a historical record (`409`).               |
| `GET /api/v1/evidence`                              | The evidence chain, oldest first; `after` and `limit` (up to 200) page it.                                                           |
| `GET /api/v1/evidence/verification`                 | Every record's hashes and links recomputed outside the database: `intact`, `firstBroken`, the head.                                  |

Imported historical experiments (origin `imported`, purpose `historical`) are read like any other and never executed or verified. Nothing in the API executes a unit: the workers do (`apps/orchestrator`), and operators use `pnpm ledger` (`modules/experiments/README.md`).

Since M3 a single-agent strategy may declare `costPerYear` (Sharpe units a year), charged on each active day's observation and pinned into the member; a single-agent experiment may keep `compact` results (outcome, run summary and the SHA-256 of the full days, up to 400 runs a member), each the compact form of the full result its re-execution gives. A worker never claims the verification of an attempt its own login recorded.

## Evaluations (M3)

Implemented in `packages/contracts/src/evaluations.ts`, `modules/evaluation` and `apps/api/src/routes/evaluations.ts`; the tables are in `DATABASE_SCHEMA.md`, "Evaluations". A **rule** (`qualificationRuleSchema`) is versioned by name, identified by the SHA-256 of its canonical JSON, and names the procedure that applies it (`eae-independent-runs-v1`). It prescribes one experiment for each agent: one member, its runs, R1's parameters, compact results, the seed namespace `eae/<rule>/<agent>/<salt>` (16 hexadecimal digits the database draws when the experiment is inserted; the API's login cannot read the prescription until it has committed, so its runs cannot be known, or chosen, before it is final) and the slug `eae-<the rule's hash, 12>-agent-<ordinal>`. The `eae-` slugs and `eae/` namespaces are reserved: `POST /api/v1/experiments` refuses them (`400`). An **evaluation** of an agent under a rule reads only the ledger. Its document records what it read (the cited inputs, the exclusions, the findings, their hash), the statistics of a full sample, the decision and the fixed text of the clause that decided. An evaluation (`evaluationSchema`) also says which evaluation login recorded it (`evaluator`) and whether a verification recorded since mismatched a result it cites (`contradicted`); an attempt (`attemptSchema`) names the database login that recorded it (`recordedBy`). Decisions: `eligible-for-review` (a person may review the agent; nothing is approved), `retire` (the agent is retired with `loss-budget-exhausted` or `failed-evaluation`, if it is researching), `no-decision`, `insufficient-evidence`, `evidence-rejected`, `not-evaluable`. The same rule and ledger input give one evaluation, and evaluating again reproduces it. The routes are the supervisor's and read only, but for the prescription:

| Route                                   | What it does                                                                                                                                                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/evaluation-rules`          | The registered rules, with their content and hash.                                                                                                                                                                         |
| `GET /api/v1/evaluations`               | The newest 200 evaluations, of one agent with `agentId`: decision, reason, eligible runs, hashes, whether it retired the agent, whether it is contradicted since, and its evaluation login.                                |
| `GET /api/v1/evaluations/:evaluationId` | One evaluation and its document.                                                                                                                                                                                           |
| `POST /api/v1/evaluations/experiments`  | Create the experiment a rule (`ruleHash`) prescribes for an agent: `400` when the rule cannot evaluate its strategy, `409` when it exists (a rule prescribes one). Execution is still requested by its specification hash. |

No route evaluates, registers a rule, retires for an evaluation, promotes, allocates or executes live. Evaluations are made by `pnpm evaluation evaluate` as an evaluation login (`modules/evaluation/README.md`).

## Research mandates (M4)

- **Contracts** (`packages/contracts`, `mandates.ts`, `literature.ts`): `mandateContentSchema` (objective, exploration and held-out questions with their anchor works, method space and baseline, providers and prices, population, budget, evaluation thresholds and validation level, duration, the owner's reserved actions, `environment: "A"`); `literatureSearchDefinitionSchema` (`literature-search-v1`); `researchSpecificationSchema` (`research-literature-v1`); `researchUnitResultSchema`; `researchEvaluationDocumentSchema`; the read models `mandateListSchema`, `mandateDetailSchema`, `researchEvaluationDetailSchema`; `mandateActionRequestSchema` (`pause` or `terminate`, with a reason); `signTestCriticalWins`. The source port: `SourceRequest`, `SourceResponse`, `SourceFetch`.
- **Routes** (supervisors only): `GET /api/v1/mandates`, `GET /api/v1/mandates/:mandateId`, `POST /api/v1/mandates/:mandateId/actions` (pause or terminate; nothing else), `GET /api/v1/research-evaluations/:evaluationId`. No route registers, activates, resumes or changes a mandate.
- **Commands**: `pnpm mandate hash|register|activate|resume|terminate|step|show` (register, activate and resume as the tables' owner); `pnpm evaluation evaluate-research|verify-research|serve` (evaluations as an evaluation login).
- **Processes**: the scheduler runs the steward every `SCHEDULER_STEWARD_SECONDS`, as the API's role; a worker with `WORKER_RESEARCH_SOURCES=true` executes research through `@ecosystem/research-sources` (OpenAlex and Crossref only); `pnpm evaluation serve` decides what can be decided.

## Hypothesis research (M5, in progress)

`docs/M5_SPECIFICATION.md` governs. A hypothesis mandate (`kind: "hypothesis-research-v1"`) runs through the same steward, workers and evaluation service as a literature mandate; what is different is below.

- **Contracts** (`packages/contracts`, `procurement.ts`, `hypotheses.ts`): `hypothesisMandateContentSchema` (the TED slice and its exploration and confirmation windows, the two families with their nominations N, the testing budget H, q, the challenges, the placebo calibration and the forward phase's K, level, power, floors and weeks, the generators, providers, population, budget, duration, the owner's reserved actions, `environment: "A"`); `anyMandateContentSchema`; typed claims (`claimSchema`, `cellSchema`, canonical form); the three agents' strategies (`procurement-collector-v1`, `hypothesis-generator-v1`, `hypothesis-challenger-v1`); the three methodologies' specifications and results (`procurement-data-v1`, `hypothesis-generate-v1`, `hypothesis-test-v1`); `HYPOTHESIS_DECISIONS`, `HYPOTHESIS_STAGES`, `HYPOTHESIS_BATCH_KINDS`; `forwardRegistrationSchema`; `contestabilitySchema` and `dossierSchema` (fixed form: enums and numbers, the claim statuses of `CLAIM_STATUSES`, which include `forward-pending` and `confirmation-pending` so that nothing pending reads as an outcome); the read models `hypothesisRegisterSchema` and `hypothesisDetailSchema`. Since V17 the forward phase declares its eligibility rule (`eligibility: "known-rest-v1"`) and its selection rule (`selection: "distinct-patterns-v1"`), required of every mandate registered from then on; a power result may report its rest of country (`power.rest`); and the register carries its costs (`hypothesisCostsSchema`: `resourcesSchema` totals, by `COST_ACTIVITIES` and per hypothesis reaching each of `COST_STAGES`). No decision kind, status or label means opportunity, winnable or attractive.
- **Routes** (supervisors only, read-only): `GET /api/v1/mandates/:mandateId/hypotheses` (a hypothesis mandate's stage, counters against its budget, what its research consumed (criterion 12) and claims; `NOT_FOUND` for any other mandate) and `GET /api/v1/hypotheses/:hypothesisId` (one claim: its information set and hash, its held tests, its decisions with their documents, and its dossier). No route registers, nominates, decides or scores a claim: the loop does, and the evaluation login decides, under the database's rules.
- **Sources** (`adapters/research-sources`): TED's search API (`POST api.ted.europa.eu/v3/notices/search`, fixed fields, identifiers hashed, nothing else kept), TED's daily packages (`GET ted.europa.eu/packages/daily/{issue}`, XML, no DOCTYPE), and the model provider's messages endpoint (the key added by the network proxy, never by the platform).
- **Command centre**: a hypothesis mandate's page shows its register (stage, counters, its research costs per hypothesis at each stage and by activity, claims, agents and their roles), where $0 is never shown as costing nothing; `#/hypotheses/<id>` shows one claim with its tests, decisions and dossier. Nothing on either page grants authority or calls a cell an opportunity.
- **Backup and restore**: `docs/BACKUP_AND_RESTORE.md`.

## Agent

```ts
export type AgentStatus =
  | "proposed"
  | "approved"
  | "provisioning"
  | "initializing"
  | "active"
  | "idle"
  | "degraded"
  | "suspended"
  | "distressed"
  | "retiring"
  | "retired";

export interface Agent {
  id: string;
  slug: string;
  name: string;
  description?: string;
  agentType: string;
  status: AgentStatus;
  runtimeAdapter: string;
  runtimeVersion?: string;
  parentAgentId?: string;
  constitutionVersion: number;
  modelProfileId?: string;
  createdAt: string;
  updatedAt: string;
}
```

## Runtime adapter

```ts
export interface AgentRuntimeAdapter {
  readonly id: string;
  readonly version: string;
  provision(config: AgentProvisionConfig): Promise<RuntimeInstance>;
  start(instanceId: string): Promise<void>;
  pause(instanceId: string): Promise<void>;
  resume(instanceId: string): Promise<void>;
  terminate(instanceId: string): Promise<void>;
  getStatus(instanceId: string): Promise<RuntimeStatus>;
  healthCheck(instanceId: string): Promise<HealthResult>;
  collectMetrics(instanceId: string): Promise<RuntimeMetrics>;
}
```

## Registry

```ts
export interface AgentRegistry {
  create(input: CreateAgentInput): Promise<Agent>;
  get(agentId: string): Promise<Agent | null>;
  list(filters?: AgentFilters): Promise<Agent[]>;
  updateMetadata(agentId: string, input: UpdateAgentInput): Promise<Agent>;
  transitionStatus(input: LifecycleTransitionInput): Promise<Agent>;
  suspend(agentId: string, reason: string): Promise<void>;
  retire(agentId: string, reason: string): Promise<void>;
}
```

## Model router — later phase

```ts
export interface ModelRouter {
  select(request: ModelSelectionRequest): Promise<ModelSelection>;
  generate(request: ModelRequest): Promise<ModelResponse>;
  estimateCost(request: ModelRequest): Promise<CostEstimate>;
}
```

## Wallet adapter — later phase

```ts
export interface WalletAdapter {
  readonly id: string;
  readonly network: string;
  createWallet(input: CreateWalletInput): Promise<WalletReference>;
  getBalance(walletId: string): Promise<WalletBalance>;
  prepareTransaction(input: PrepareTransactionInput): Promise<PreparedTransaction>;
  submitTransaction(input: SubmitTransactionInput): Promise<SubmittedTransaction>;
  getTransaction(transactionId: string): Promise<ExternalTransaction>;
}
```

Wallet signing must be separate from agent execution. Submission requires a scoped, expiring, single-use authorization. Never return private keys or seed phrases.

## API envelope

```ts
export interface ApiResponse<T> {
  data: T;
  requestId: string;
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
  requestId: string;
}
```

Long-running operations return `202 Accepted` with an operation identifier. All write endpoints require authentication, authorization, validation and audit logging.

**Implemented beside the envelope** (`packages/contracts`), and not shown above:

- `API_ERROR_CODES`, the codes the API produces, and the shapes of the validation error (`400`) and the too-many-requests error (`429`);
- the authentication contracts: `USER_ROLES` (one role, `supervisor`), the sign-in request, the session, and the name of the CSRF header;
- the health contracts for liveness and readiness;
- `API_ROUTES`, the table of the API's routes that the API and its clients share. It holds eleven routes, all `GET` or `POST`. One has a path parameter (a research agent's id), which `routePath` fills in and encodes;
- the research dashboard's contracts (environment A, `research.ts`): the summary, the agents, one agent, the experiments and the events. Every response carries `dataSet`, which says where its figures come from: `mock`, the fixed mock data set (the default), or `simulation`, one seeded research agent's run record (R-A1, P7r), with the run's id, content hash and whether it is complete.

**Not implemented yet:** no operation is long-running, so nothing returns `202`. Audit logging arrives with P0-009; until then write endpoints are authenticated, authorised and validated, and logged, but not audited. Signing in is the one write endpoint that is public, by necessity.

## Opportunity discovery — proposed (P0-013)

**Proposed. Not approved. None of this exists in `packages/contracts` or anywhere else.** The design is in [OPPORTUNITY_DISCOVERY.md](OPPORTUNITY_DISCOVERY.md). The shapes below show what each contract carries. The Zod schemas, with limits on every text and list, are written by the increment that implements them.

Five contracts are proposed. Each has a consumer that the design names, and together they cover every transition of the lifecycle (section 12.3 of the design):

| Contract                    | Used by                                                       | Reached through                                 |
| --------------------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| `OpportunityContributions`  | Discovery, assessing and auditing agents; connectors; people  | The tool gateway for agents; the API for people |
| `OpportunityReview`         | Auditors; the economic supervisor; the human supervisor       | The same                                        |
| `OpportunitySupervision`    | The economic supervisor; the human supervisor                 | The same                                        |
| `OpportunityAdministration` | The human supervisor only                                     | The API                                         |
| `OpportunityHandover`       | Venture management, which is itself proposed and not approved | A call inside the control plane                 |

Every call is made as an authenticated principal. Four things hold for every input:

- No input has a field that names its author. Where an input names an agent, it is the subject of the call, such as the agent a hold is placed on, and never the caller.
- No input names the task the call belongs to. The gateway records the task with the call, and the service takes it from there.
- No input of the contribution contract has a field for a status, a verification level, a reliability tier, a risk class, a confirmed category, a score or a rank. The review, supervision and administration contracts carry decisions, such as the category that triage confirms or the tier that the human supervisor gives a source. Those inputs are the decisions themselves, made by whoever is permitted to make them, and are not a contributor's way round the rule.
- Every input that writes carries an idempotency key, and every such call leaves a receipt, whether it is accepted or refused.

### Shared types

```ts
/** Who acted. Set by the platform from the authenticated principal. Returned in read models. Never an input. */
export type ActorRef =
  { kind: "user"; userId: string } | { kind: "agent"; agentId: string } | { kind: "system" };

export type OpportunityStatus =
  | "discovered"
  | "submitted"
  | "under-review"
  | "needs-evidence"
  | "qualified"
  | "approved-for-investigation"
  | "approved-for-execution"
  | "active-venture"
  | "completed"
  | "rejected"
  | "expired"
  | "merged"
  | "archived";

/** What kind of statement a value is. */
export type Basis = "measured" | "derived" | "estimated";

/** How far an evidence item has been checked. Computed by the service. */
export type VerificationLevel = "claimed" | "captured" | "corroborated" | "verified";

export type EvidenceKind =
  "observation" | "document" | "third-party-statement" | "contributor-statement" | "computation";

/** An exact decimal as a string, and a currency or asset code (open decision OD-08). */
export interface Money {
  amount: string;
  currency: string;
}

export type ValueContent =
  | { type: "money"; value: Money; low?: Money; high?: Money }
  | { type: "number"; value: string; unit: string; low?: string; high?: string }
  | { type: "level"; value: 1 | 2 | 3 | 4 | 5 };

/** A calculation the service can repeat (open decision OD-09). */
export type Calculation =
  | { op: "add" | "subtract" | "multiply" | "divide" | "min" | "max"; of: Calculation[] }
  | { dimension: string }
  | { assumption: string }
  | { constant: string };

/** One value for one dimension, as a contributor states it. */
export interface ValueInput {
  /** Key of an assessment dimension. */
  dimension: string;
  content: ValueContent;
  basis: Basis;
  /** Required when the basis is "measured": evidence already recorded, or sent in the same call. */
  evidence?: { evidenceId: string; stance: "supports" | "contradicts" }[];
  /** Required when the basis is "derived". */
  calculation?: Calculation;
  /** Required when the basis is "estimated": keys of the assumptions the value rests on. */
  assumptions?: string[];
  /** What the contributor says of its own certainty, from 0 to 1. Recorded. Never used as support. */
  statedConfidence?: number;
}

export interface AssumptionInput {
  key: string;
  statement: string;
  value?: { number: string; unit: string };
}

export interface IdentifierInput {
  /** One of a constant list of kinds; "other" for anything else. */
  kind: string;
  value: string;
}

/**
 * The result of every call that writes. In a transaction that the service does not own (T8 and
 * T11), a refusal is raised as a database error, which aborts the transaction, and is returned
 * as `refused` only after the rollback: a returned value alone could not stop the owner from
 * committing (design section 12.9).
 */
export type ContributionResult<T> =
  { outcome: "accepted"; value: T } | { outcome: "refused"; refusal: Refusal };

export type Refusal =
  | { code: "invalid"; issues: ValidationIssue[] }
  | { code: "not-permitted" }
  | { code: "not-found" }
  | { code: "conflict"; with: "status" | "newer-version" | "idempotency-key" }
  /** The caller is a party to what it is trying to decide, or the rule needs a second party (section 13.5 of the design). */
  | { code: "separation-of-duties" }
  | { code: "limited"; retryAfterSeconds: number }
  | { code: "prohibited" }
  | { code: "on-hold" };

/** What a decision on an opportunity carries. */
export interface DecisionInput {
  idempotencyKey: string;
  opportunityId: string;
  /** The version of the opportunity the decision was made on. Refused if it has changed. */
  opportunityVersion: number;
  reasonCode: string;
  reason: string;
  /** The records that justify the decision, where the transition requires them. */
  basis?: { evidenceIds?: string[]; challengeId?: string };
}
```

`ValidationIssue` is the implemented type of the API envelope. Over HTTP a refusal becomes the envelope's error with the matching status; the error codes it needs beyond today's `API_ERROR_CODES` are added with the implementation.

### Contributions

```ts
export interface OpportunityContributions {
  /** Does the platform already know this? Returns only what is needed to recognise a match. */
  findMatches(query: MatchQuery): Promise<MatchSummary[]>;

  /** A lead or a full submission. The service decides whether it is new. */
  submitDiscovery(input: DiscoveryInput): Promise<ContributionResult<DiscoveryAccepted>>;

  /** The caller's own lead, while nobody else has contributed to it. */
  withdrawSubmission(input: {
    idempotencyKey: string;
    submissionId: string;
    reason: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** Evidence for or against an opportunity, or a request that the platform capture a source itself. */
  attachEvidence(input: EvidenceInput): Promise<ContributionResult<EvidenceAccepted>>;

  /** The caller's own values for dimensions, and optionally a recommendation. */
  submitAssessment(input: AssessmentInput): Promise<ContributionResult<AssessmentAccepted>>;

  /** The caller's own assessment. It stays on record, and stops counting. */
  retractAssessment(input: {
    idempotencyKey: string;
    assessmentId: string;
    reason: string;
  }): Promise<ContributionResult<{ retracted: true }>>;

  /** A dispute about an evidence item, a value, an assumption, a match, a source's use, the category or a decision. */
  raiseChallenge(input: ChallengeInput): Promise<ContributionResult<ChallengeAccepted>>;

  /** The caller's own challenge, while nobody else has acted on it. */
  withdrawChallenge(input: {
    idempotencyKey: string;
    challengeId: string;
    reason: string;
  }): Promise<ContributionResult<{ withdrawn: true }>>;

  /**
   * A proposal to pursue a qualified opportunity as a venture, or a new version of the caller's
   * own. A new version of a proposal that is approved is refused.
   */
  submitExecutionProposal(
    input: ExecutionProposalInput,
  ): Promise<ContributionResult<ProposalAccepted>>;

  /** The caller's own proposal, before it is approved. */
  withdrawExecutionProposal(input: {
    idempotencyKey: string;
    proposalId: string;
    reason: string;
  }): Promise<ContributionResult<{ withdrawn: true }>>;

  /** What the caller may see of an opportunity. Other assessors' values for a dimension are withheld until its own is recorded. */
  getOpportunity(opportunityId: string): Promise<OpportunityView | null>;

  /** Open requests for evidence that the caller may answer. */
  listEvidenceRequests(filter?: { opportunityId?: string }): Promise<EvidenceRequestView[]>;
}

export interface DiscoveryInput {
  idempotencyKey: string;
  kind: "lead" | "full";
  /** Key of the category the contributor believes applies. A claim until triage confirms it. */
  category: string;
  title: string;
  summary: string;
  recurrence: "single" | "recurring";
  identifiers: IdentifierInput[];
  /** When the contributor says it found this. Kept as a claim. */
  claimedDiscoveredAt?: string;
  /** When the contributor says the window closes. Kept as a claim: the deadline that the service acts on comes from evidence. */
  claimedExpiresAt?: string;
  /** Recorded as an assessment by the submitter. It never counts towards a gate. */
  values?: ValueInput[];
  assumptions?: AssumptionInput[];
  evidence?: NewEvidence[];
}

export interface DiscoveryAccepted {
  submissionId: string;
  opportunityId: string;
  resolution: "created" | "matched";
  /** For a match: whether this counted as an independent discovery. */
  independent?: boolean;
  status: OpportunityStatus;
  /** What a lead still lacks to be a full submission, or a full submission to pass its gate. */
  missing: string[];
  /** The submission was found suspect at intake. Its content counts for nothing until the hold is released. */
  onHold: boolean;
}

export type NewEvidence =
  | {
      capture: "by-contributor";
      /** What the contributor says the item is. A claim, which a verifier's record can correct. */
      statedKind: Exclude<EvidenceKind, "computation">;
      /** Where it came from. The service registers an unknown source itself, as unrated. */
      locator: string;
      observedAt: string;
      /** Hex SHA-256 of the content the contributor saw. */
      contentHash: string;
      excerpt?: string;
    }
  | {
      capture: "by-platform";
      /** The platform fetches this itself, through the tool gateway, and records it as a document: a copy of what was there. */
      locator: string;
    }
  | {
      capture: "computed";
      /** The source is the platform itself. */
      fromEvidenceIds: string[];
      method: string;
      contentHash: string;
      excerpt?: string;
    };

export interface EvidenceInput {
  idempotencyKey: string;
  opportunityId: string;
  evidence: NewEvidence;
  /** The open request this answers, if any. Answering a request does not close it. */
  evidenceRequestId?: string;
}

export interface AssessmentInput {
  idempotencyKey: string;
  opportunityId: string;
  kind: "qualification" | "financial" | "risk";
  values: ValueInput[];
  assumptions: AssumptionInput[];
  recommendation?: { action: "reject" | "qualify" | "investigate" | "pursue"; reasons: string };
  /** An earlier assessment by the same caller that this one replaces. */
  supersedesAssessmentId?: string;
}

export interface ChallengeInput {
  idempotencyKey: string;
  opportunityId: string;
  target:
    | { kind: "evidence"; evidenceId: string }
    | { kind: "value"; valueId: string }
    | { kind: "assumption"; assumptionId: string }
    /** That a submission, a merge or another open record belongs with this opportunity. */
    | { kind: "match"; submissionId: string }
    | { kind: "match"; mergeId: string }
    | { kind: "match"; otherOpportunityId: string }
    | { kind: "source"; sourceId: string }
    | { kind: "category" }
    | { kind: "decision"; transitionId: string };
  objection:
    | "factual-error"
    | "out-of-date"
    | "suspected-fabrication"
    | "conflict-of-interest"
    | "method"
    | "duplicate"
    | "legal-concern"
    | "situation-gone";
  /** "blocking" takes effect once a holder of the verify permission who is not a party confirms it. A legal concern blocks approval for execution at once. */
  severity: "note" | "material" | "blocking";
  statement: string;
  evidenceIds?: string[];
}

export interface ExecutionProposalInput {
  idempotencyKey: string;
  opportunityId: string;
  /** A new version of an existing proposal by the same caller. */
  proposalId?: string;
  approach: string;
  successConditions: string;
  stopConditions: string;
  /** Two amounts. They are approved separately and never added together. */
  internalBudget: Money;
  externalFunds: Money;
  durationDays: number;
  /** What the venture would need. The agents named are the ones that would be responsible, never the caller's identity. */
  requirements: { permissions: string[]; tools: string[]; responsibleAgentIds: string[] };
}
```

### Review

Every operation here is refused to a caller that is a party to the opportunity: one that has contributed anything to it, or is related to an agent that has. The human supervisor is not refused; the decision is then recorded as taken on their own authority.

```ts
export interface OpportunityReview {
  /** Confirms or corrects the category of a new opportunity, which moves it into review (T3). Who may call it is open (OD-31). */
  triage(
    input: DecisionInput & { category: string },
  ): Promise<ContributionResult<{ status: OpportunityStatus; awaitingConfirmation: boolean }>>;

  /**
   * One check of an evidence item. The input says what was checked and what was found.
   * Who checked is the caller, and is never part of the input. A confirmation raises the level
   * and nothing else: it ends no objection (design section 9.3).
   */
  verifyEvidence(input: {
    idempotencyKey: string;
    evidenceId: string;
    check: "independent-source" | "examination";
    result: "confirmed" | "refuted" | "inconclusive";
    /** Required for "independent-source": a second item, captured, from a different source that a person has rated, and from a different party. */
    corroboratingEvidenceId?: string;
    /** The kind the verifier found the item to be, where that differs from what its submitter stated. */
    kindFound?: EvidenceKind;
    note?: string;
  }): Promise<
    ContributionResult<{
      level: VerificationLevel | "refuted";
      /**
       * True when an agent's refutation would make an objection stop counting (design section
       * 13.5, rule 4). The record is kept and the level does not change until the human
       * supervisor, or where policy allows a second unrelated verifier, refutes it too.
       */
      awaitingConfirmation: boolean;
    }>
  >;

  /**
   * Confirms that a challenge blocks, escalates it to the human supervisor, or resolves it.
   * A resolution that would take an objection away, which the service decides by its effect
   * (design section 13.5, rule 4), is only proposed when an agent makes it: the challenge stays
   * open until the human supervisor decides, or where policy allows a second, unrelated holder
   * of the same permission makes the same decision with this operation. While the opportunity
   * is approved for execution, every resolution is the human supervisor's, and an agent's is
   * only proposed. Upholding a finding that the situation of such an opportunity is gone
   * withdraws the approval (T12).
   * A possible duplicate is the exception to the permission: whoever may do triage (OD-31)
   * dismisses it here, or upholds it with `merge`, at triage or whenever it is raised later.
   */
  actOnChallenge(input: {
    idempotencyKey: string;
    challengeId: string;
    action: "confirm-blocking" | "escalate" | "uphold" | "dismiss";
    /** For a conflict between evidence items that is upheld: the item that was found wrong. */
    refutedEvidenceId?: string;
    reason: string;
  }): Promise<ContributionResult<{ resolved: boolean; awaitingConfirmation: boolean }>>;

  requestEvidence(input: {
    idempotencyKey: string;
    opportunityId: string;
    dimension?: string;
    description: string;
  }): Promise<ContributionResult<{ evidenceRequestId: string }>>;

  /** Closes a request for evidence. Only whoever opened it, or the human supervisor. */
  closeEvidenceRequest(input: {
    idempotencyKey: string;
    evidenceRequestId: string;
    closure: "fulfilled" | "withdrawn";
    reason: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** T7 by a reviewer: sends a qualified opportunity back, by opening the evidence request that keeps it there. */
  returnToReview(
    input: DecisionInput & { evidenceRequest: { dimension?: string; description: string } },
  ): Promise<ContributionResult<{ status: OpportunityStatus; evidenceRequestId: string }>>;

  /**
   * Corrects the category of an opportunity after triage, for example when a challenge against
   * the category was upheld. The same people as for triage (OD-31). Refused if the correction
   * would give the new category tree a second open opportunity with the same strong identifier.
   * For an opportunity that is approved for execution: the human supervisor only. An agent's
   * correction that would make an objection stop counting (design section 13.5, rule 4) is
   * recorded and takes effect only when confirmed.
   */
  correctCategory(
    input: DecisionInput & { category: string },
  ): Promise<ContributionResult<{ status: OpportunityStatus; awaitingConfirmation: boolean }>>;

  /**
   * Revises the description of an opportunity, or the deadline that the service acts on. Each
   * change is a recorded revision. For an opportunity that is approved for execution: the
   * human supervisor only.
   */
  reviseOpportunity(
    input: DecisionInput & {
      title?: string;
      summary?: string;
      recurrence?: "single" | "recurring";
      expiresAt?: string | null;
    },
  ): Promise<ContributionResult<{ revision: number }>>;

  /** T14. */
  reject(input: DecisionInput): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** T15, with the evidence in `basis`. Refused for an opportunity that is approved for execution. */
  expire(input: DecisionInput): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** T16, with new evidence or an upheld challenge in `basis`. From `merged`, the human supervisor only. */
  reopen(input: DecisionInput): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /**
   * T17. The caller does not choose which record continues: it is the one discovered first.
   * Refused while either record is suspended by a hold. The open challenges and open requests
   * for evidence of the merged record count against the one that continues. An agent's merge
   * that would make an objection stop counting (design section 13.5, rule 4) is recorded and
   * takes effect only when confirmed.
   */
  merge(input: {
    idempotencyKey: string;
    opportunityIds: [string, string];
    reason: string;
    /** The possible duplicate this settles, if the service raised one. */
    challengeId?: string;
  }): Promise<
    ContributionResult<{
      continuingOpportunityId: string;
      mergedOpportunityId: string;
      awaitingConfirmation: boolean;
    }>
  >;

  /**
   * A submission that was attached to the wrong opportunity. `toOpportunityId` is left out to
   * make a new one. Refused while either opportunity is suspended by a hold. An agent's
   * reassignment is recorded and takes effect when the human supervisor confirms it, or where
   * policy allows a second, unrelated reviewer makes the same reassignment.
   */
  reassignSubmission(input: {
    idempotencyKey: string;
    submissionId: string;
    toOpportunityId?: string;
    reason: string;
    challengeId?: string;
  }): Promise<ContributionResult<{ opportunityId: string; awaitingConfirmation: boolean }>>;

  /**
   * A hold suspends the opportunities it touches from the moment it is placed. A hold that an
   * agent places changes no record and no score: it is provisional until the human supervisor
   * confirms it, and only then does the content of a submission, a source or an agent stop
   * counting. It does not lapse. A hold that the human supervisor places is confirmed at once.
   * The agent named is the subject, not the caller.
   */
  placeHold(input: {
    idempotencyKey: string;
    subject:
      | { kind: "opportunity"; opportunityId: string }
      | { kind: "submission"; submissionId: string }
      | { kind: "source"; sourceId: string }
      | { kind: "agent"; agentId: string };
    reasonCode: string;
    reason: string;
  }): Promise<ContributionResult<{ holdId: string; provisional: boolean }>>;

  /** The human supervisor only, for every hold. No agent can be permitted to call this. */
  confirmHold(input: {
    idempotencyKey: string;
    holdId: string;
    reason: string;
  }): Promise<ContributionResult<{ confirmed: true }>>;

  /**
   * The human supervisor releases any hold. An agent may withdraw a provisional hold that it
   * placed itself. An agent's release of a provisional hold that another agent placed is
   * recorded, and the hold stays in force until the human supervisor releases it, or where
   * policy allows a second, unrelated verifier does. No agent releases a hold that the human
   * supervisor placed or confirmed.
   */
  releaseHold(input: {
    idempotencyKey: string;
    holdId: string;
    reason: string;
  }): Promise<ContributionResult<{ released: boolean; awaitingConfirmation: boolean }>>;

  requestInvestigation(input: {
    idempotencyKey: string;
    opportunityId: string;
    questions: string;
    budgetCeiling: Money;
    deadline: string;
  }): Promise<ContributionResult<{ investigationId: string }>>;

  /** Concludes or cancels an open investigation, which returns the opportunity to `qualified` (T9). */
  closeInvestigation(input: {
    idempotencyKey: string;
    investigationId: string;
    closure: "concluded" | "cancelled";
    conclusion: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;
}
```

Platform capture is not in this contract: the service asks the tool gateway for it, and records the result as a verification with the check `platform-capture`, by the actor `system`.

### Supervision

```ts
export interface OpportunitySupervision {
  /** One published ranking view. The same result for every caller. */
  listRanked(query: { view: string; category?: string; limit: number; after?: string }): Promise<{
    viewVersion: number;
    items: RankedOpportunity[];
    next?: string;
  }>;

  /** Everything behind a score: every dimension with its basis and support, the indices, the gate. */
  explainScore(opportunityId: string, snapshotId?: string): Promise<ScoreExplanation | null>;

  /** Submissions, transitions, revisions and snapshots, in order. */
  getHistory(opportunityId: string): Promise<OpportunityHistory | null>;

  /** The proposals for one opportunity, side by side, each with its execution gate. */
  compareProposals(opportunityId: string): Promise<ProposalComparison | null>;

  /**
   * T8. At first the human supervisor only. Where policy later allows it (OD-05), the economic supervisor,
   * inside its limits. Refused for an agent that requested the investigation or is a party, beyond the
   * caller's limits, and for a restricted or unconfirmed category unless the caller is the human supervisor.
   * Refused while a blocking challenge or a request for evidence is open against the opportunity, or a
   * hold suspends it.
   * Runs in governance's database transaction, at READ COMMITTED, in which the ledger reserves
   * the budget. A refusal is raised as an error that aborts the transaction, so the reservation
   * cannot be committed. This call reserves nothing itself (design section 12.9).
   */
  decideInvestigation(input: {
    idempotencyKey: string;
    investigationId: string;
    decision: "approve" | "decline";
    reason: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** A recommendation only. Refused for an agent that is a party to the opportunity. */
  recommendProposal(input: {
    idempotencyKey: string;
    proposalId: string;
    proposalVersion: number;
    reasons: string;
  }): Promise<ContributionResult<{ approvalRequested: boolean }>>;

  /**
   * T10. The human supervisor's decision. No agent can be permitted to call this.
   * Refused if the proposal version or the score snapshot is no longer the latest,
   * if the scored conditions of the execution gate have not passed for that version on that
   * snapshot, or if a standing condition fails at that moment: a blocking challenge, a legal
   * concern or a request for evidence is open, a hold suspends the opportunity, or the
   * treasury's figure does not cover the external funds requested.
   */
  decideProposal(input: {
    idempotencyKey: string;
    proposalId: string;
    proposalVersion: number;
    scoreSnapshotId: string;
    decision: "approve" | "reject";
    /** For an approval: the date after which it lapses. Left out, the approval has no limit. Nobody else can set it. */
    validUntil?: string;
    reason: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /**
   * T12. The human supervisor only: withdraws an approval before the venture has started.
   * Nothing else withdraws one. An objection blocks an approval and leaves it recorded.
   */
  revokeApproval(input: {
    idempotencyKey: string;
    proposalId: string;
    reason: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** T6 by hand. The human supervisor only, recorded as an override. */
  qualifyByOverride(
    input: DecisionInput,
  ): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  listOutcomes(filter: {
    category?: string;
    final?: boolean;
    limit: number;
    after?: string;
  }): Promise<{
    items: OutcomeView[];
    next?: string;
  }>;
}

export interface RankedOpportunity {
  opportunityId: string;
  reference: string;
  title: string;
  category: string;
  status: OpportunityStatus;
  position: number;
  scoreSnapshotId: string;
  /** Each index with its central and conservative value, completeness and basis mix. */
  indices: IndexResult[];
  confidenceGrade: "a" | "b" | "c" | "d" | "e";
  expiresAt?: string;
}

export interface IndexResult {
  key: "return" | "capital-and-effort" | "risk" | "durability";
  central: number;
  conservative: number;
  completeness: number;
  basisMix: { measured: number; derived: number; estimated: number };
}
```

### Administration

Reference data. Only the human supervisor can call these, through the API, and no agent can be permitted to. Each call records who decided and why, and keeps what was there before.

```ts
export interface OpportunityAdministration {
  /** Adds a category, or changes one: its name, its place in the tree, whether it is restricted, prohibited or retired. */
  saveCategory(input: {
    idempotencyKey: string;
    key: string;
    parentKey?: string;
    name: string;
    description: string;
    restricted: boolean;
    status: "active" | "prohibited" | "retired";
    retentionDays?: number;
    reason: string;
  }): Promise<ContributionResult<{ categoryId: string }>>;

  /** A new version of a dimension. Earlier versions stay, for the snapshots that used them. */
  publishDimension(input: DimensionDraft): Promise<ContributionResult<{ version: number }>>;

  /** A new version of a category's scoring profile. Open opportunities are scored again under it. */
  publishScoringProfile(
    input: ScoringProfileDraft,
  ): Promise<ContributionResult<{ version: number }>>;

  publishRankingView(input: RankingViewDraft): Promise<ContributionResult<{ version: number }>>;

  /** Sets a source's reliability tier, blocks or unblocks it, and corrects the kind and the name it was registered with. */
  rateSource(input: {
    idempotencyKey: string;
    sourceId: string;
    tier: "unrated" | "low" | "medium" | "high";
    status: "active" | "blocked";
    kind?: "marketplace" | "website" | "api" | "document" | "dataset" | "person";
    name?: string;
    reason: string;
  }): Promise<ContributionResult<{ sourceId: string }>>;
}
```

### Hand-over

Used by venture management, which is part of this proposal and not of the approved architecture. It is a module of the control plane and calls the service in the process. Section 12.8 of the design explains why starting is a question and not a notification, and why an approval can be blocked without being withdrawn.

```ts
/** What stands between an approval and its use. None of these withdraws the approval. */
export type ApprovalBlock =
  | "blocking-challenge"
  | "legal-concern"
  | "evidence-request"
  | "hold"
  | "funds"
  | "gate"
  | "prohibited-category"
  | "deadline";

export interface OpportunityHandover {
  /**
   * Advice, asked before a start is attempted. It evaluates the conditions of T11 without locks,
   * changes nothing and reserves nothing, and a later act can block the approval before the start: only `confirmVentureStart`
   * decides. While the answer is "blocked", the approval stays recorded and nothing is to be
   * started, reserved or spent. "funds" means that the treasury's figure, net of what is
   * reserved, does not cover the external funds requested. "withdrawn" is only ever the human
   * supervisor's doing, or the end of the validity they gave the approval.
   */
  approvalState(query: {
    proposalId: string;
    proposalVersion: number;
  }): Promise<
    { state: "actionable" } | { state: "blocked"; by: ApprovalBlock[] } | { state: "withdrawn" }
  >;

  /**
   * T11. Runs in venture management's database transaction, after the ledger has reserved the
   * mandate in that same transaction, at READ COMMITTED. The service locks the canonical
   * opportunity and the rows of section 12.9, checks every condition of T11 at the decision time
   * on what is committed, including that reservation, and records T11. A refusal is raised as an
   * error that aborts the whole transaction, the reservation with it, so nothing is reserved for
   * a blocked approval (design sections 12.8 and 12.9). `ventureId` is the identifier the venture will have:
   * venture management creates the venture in the same transaction.
   */
  confirmVentureStart(input: {
    idempotencyKey: string;
    proposalId: string;
    proposalVersion: number;
    ventureId: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;

  /** T13 follows, once the final outcome has been computed from the ledger. */
  reportVentureEnded(input: {
    idempotencyKey: string;
    ventureId: string;
  }): Promise<ContributionResult<{ status: OpportunityStatus }>>;
}
```

`OpportunityView`, `MatchQuery`, `MatchSummary`, `EvidenceRequestView`, `EvidenceAccepted`, `AssessmentAccepted`, `ChallengeAccepted`, `ProposalAccepted`, `ScoreExplanation`, `OpportunityHistory`, `ProposalComparison` and `OutcomeView` are read models and receipts. `DimensionDraft`, `ScoringProfileDraft` and `RankingViewDraft` carry the columns of the tables they publish to. Their fields follow from the design and are fixed with the implementation.

Archiving (T18), expiry by deadline (T15) and the transitions that follow a score or an open objection (T4 to T7) are caused by the service, by rule. Two operations let a person or a reviewer cause one of them: `qualifyByOverride` (T6) and `returnToReview` (T7).

### Events

Written to the outbox in the same transaction as the change. They carry identifiers and enumerations only, and never text, so that an event cannot carry an instruction to whatever consumes it.

```ts
export type OpportunityEvent =
  | {
      type: "opportunity.status-changed";
      version: 1;
      opportunityId: string;
      from: OpportunityStatus | null;
      to: OpportunityStatus;
      transitionId: string;
    }
  | {
      type: "opportunity.contribution-recorded";
      version: 1;
      opportunityId: string;
      contribution: "submission" | "evidence" | "assessment" | "challenge" | "execution-proposal";
      id: string;
    }
  | {
      type: "opportunity.score-recorded";
      version: 1;
      opportunityId: string;
      scoreSnapshotId: string;
      qualificationGatePassed: boolean;
    }
  | {
      type: "opportunity.execution-gate-evaluated";
      version: 1;
      opportunityId: string;
      proposalId: string;
      proposalVersion: number;
      evaluationId: string;
      passed: boolean;
    }
  | {
      /**
       * For venture management and the human supervisor: whether an approval can be acted on.
       * "blocked" leaves the approval recorded. "withdrawn" has only two causes.
       */
      type: "opportunity.approval-state-changed";
      version: 1;
      opportunityId: string;
      proposalId: string;
      change:
        | { state: "blocked"; by: ApprovalBlock[] }
        | { state: "actionable" }
        | { state: "withdrawn"; cause: "revoked-by-the-human-supervisor" | "validity-ended" };
    }
  | {
      type: "opportunity.attention-needed";
      version: 1;
      opportunityId: string;
      reason:
        | "triage"
        | "evidence-requested"
        | "conflict"
        | "possible-duplicate"
        | "hold"
        | "confirmation-needed"
        | "decision-pending"
        | "approval-blocked"
        | "expiring";
    }
  | {
      type: "opportunity.outcome-recorded";
      version: 1;
      opportunityId: string;
      outcomeId: string;
      final: boolean;
    };
```

### What these contracts need that does not exist

None of the following is defined, here or anywhere. Each belongs to the phase named, except where the table says otherwise.

| Needed                                                                                                                        | For                                                                                   | Phase                                             |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------- |
| A principal for agents, and the gateway's way of establishing it                                                              | Every call by an agent                                                                | 1, 2                                              |
| Platform services as tools of the gateway; content delivered marked as data; capture of a source; the task passed with a call | Reaching these contracts; `capture: "by-platform"`; cost attribution                  | 2                                                 |
| Permissions beyond roles                                                                                                      | Who may call what (section 15.4 of the design)                                        | 5                                                 |
| Approval requests and decisions                                                                                               | `recommendProposal`, `decideProposal`, `decideInvestigation`                          | 5                                                 |
| A budget reservation made on an approval decision, and cost queries                                                           | `decideInvestigation`; cost per opportunity                                           | 4, 5                                              |
| Tasks and delegation                                                                                                          | The work of an investigation; the task recorded with each call                        | Not placed for tasks; assumed 2. Delegation is 6. |
| Venture management                                                                                                            | `OpportunityHandover`                                                                 | Proposed with this design. Not approved.          |
| A path parameter in `API_ROUTES`                                                                                              | Routes such as one opportunity by its identifier. Today every route has a fixed path. | With R1                                           |
