# Interface Contracts — Initial

All shared interfaces live in `packages/contracts`. Validate runtime inputs with Zod. Prefer discriminated unions and explicit error types.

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
