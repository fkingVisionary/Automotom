import { z } from "zod";

import { parse } from "../api/parse.js";

// The registry's pages, addressed by the URL's fragment: #/agents, one agent
// at #/agents/<id>, #/strategies, one strategy at #/strategies/<id>, the
// audit trail at #/activity, the research ledger's experiments at
// #/experiments and #/experiments/<id>, and one evaluation at
// #/evaluations/<id> (M3), and research mandates at #/mandates, one at
// #/mandates/<id>, and one research evaluation at #/research-evaluations/<id>
// (M4), and one hypothesis at #/hypotheses/<id> (M5; a hypothesis mandate's
// register is on its mandate's page). The table is closed, like the shell's: a
// fragment names a page exactly, or one record by a valid id, or nothing.

export const REGISTRY_FRAGMENTS = Object.freeze({
  agents: "#/agents",
  strategies: "#/strategies",
  activity: "#/activity",
  experiments: "#/experiments",
  evaluations: "#/evaluations",
  mandates: "#/mandates",
  researchEvaluations: "#/research-evaluations",
  hypotheses: "#/hypotheses",
} as const);

export type RegistryLocation =
  | { readonly section: "agents"; readonly view: "agents" }
  | { readonly section: "agents"; readonly view: "agent"; readonly agentId: string }
  | { readonly section: "strategies"; readonly view: "strategies" }
  | { readonly section: "strategies"; readonly view: "strategy"; readonly strategyId: string }
  | { readonly section: "activity"; readonly view: "activity" }
  | { readonly section: "experiments"; readonly view: "experiments" }
  | { readonly section: "experiments"; readonly view: "experiment"; readonly experimentId: string }
  | { readonly section: "experiments"; readonly view: "evaluation"; readonly evaluationId: string }
  | { readonly section: "mandates"; readonly view: "mandates" }
  | { readonly section: "mandates"; readonly view: "mandate"; readonly mandateId: string }
  | {
      readonly section: "mandates";
      readonly view: "research-evaluation";
      readonly evaluationId: string;
    }
  | { readonly section: "mandates"; readonly view: "hypothesis"; readonly hypothesisId: string };

const ID = z.uuid();

/** The registry page a fragment names, or `undefined` if it names none. */
export function registryLocationOf(fragment: string): RegistryLocation | undefined {
  if (fragment === REGISTRY_FRAGMENTS.agents) {
    return { section: "agents", view: "agents" };
  }
  if (fragment === REGISTRY_FRAGMENTS.strategies) {
    return { section: "strategies", view: "strategies" };
  }
  if (fragment === REGISTRY_FRAGMENTS.activity) {
    return { section: "activity", view: "activity" };
  }
  if (fragment === REGISTRY_FRAGMENTS.experiments) {
    return { section: "experiments", view: "experiments" };
  }
  if (fragment === REGISTRY_FRAGMENTS.mandates) {
    return { section: "mandates", view: "mandates" };
  }
  const mandateId = idAfter(fragment, `${REGISTRY_FRAGMENTS.mandates}/`);
  if (mandateId !== undefined) {
    return { section: "mandates", view: "mandate", mandateId };
  }
  const researchEvaluationId = idAfter(fragment, `${REGISTRY_FRAGMENTS.researchEvaluations}/`);
  if (researchEvaluationId !== undefined) {
    return { section: "mandates", view: "research-evaluation", evaluationId: researchEvaluationId };
  }
  const hypothesisId = idAfter(fragment, `${REGISTRY_FRAGMENTS.hypotheses}/`);
  if (hypothesisId !== undefined) {
    return { section: "mandates", view: "hypothesis", hypothesisId };
  }
  const experimentId = idAfter(fragment, `${REGISTRY_FRAGMENTS.experiments}/`);
  if (experimentId !== undefined) {
    return { section: "experiments", view: "experiment", experimentId };
  }
  const evaluationId = idAfter(fragment, `${REGISTRY_FRAGMENTS.evaluations}/`);
  if (evaluationId !== undefined) {
    return { section: "experiments", view: "evaluation", evaluationId };
  }
  const agentId = idAfter(fragment, `${REGISTRY_FRAGMENTS.agents}/`);
  if (agentId !== undefined) {
    return { section: "agents", view: "agent", agentId };
  }
  const strategyId = idAfter(fragment, `${REGISTRY_FRAGMENTS.strategies}/`);
  if (strategyId !== undefined) {
    return { section: "strategies", view: "strategy", strategyId };
  }
  return undefined;
}

function idAfter(fragment: string, prefix: string): string | undefined {
  return fragment.startsWith(prefix) ? parse(ID, fragment.slice(prefix.length)) : undefined;
}

export function agentFragment(agentId: string): string {
  return `${REGISTRY_FRAGMENTS.agents}/${agentId}`;
}

export function strategyFragment(strategyId: string): string {
  return `${REGISTRY_FRAGMENTS.strategies}/${strategyId}`;
}

export function experimentFragment(experimentId: string): string {
  return `${REGISTRY_FRAGMENTS.experiments}/${experimentId}`;
}

export function evaluationFragment(evaluationId: string): string {
  return `${REGISTRY_FRAGMENTS.evaluations}/${evaluationId}`;
}

export function mandateFragment(mandateId: string): string {
  return `${REGISTRY_FRAGMENTS.mandates}/${mandateId}`;
}

export function researchEvaluationFragment(evaluationId: string): string {
  return `${REGISTRY_FRAGMENTS.researchEvaluations}/${evaluationId}`;
}

export function hypothesisFragment(hypothesisId: string): string {
  return `${REGISTRY_FRAGMENTS.hypotheses}/${hypothesisId}`;
}
