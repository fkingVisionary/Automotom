import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CSRF_HEADER } from "@ecosystem/contracts";
import { runSourceProcess, type RuntimeLogin } from "@ecosystem/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { csrfTokenOf, expectClean, signIn } from "./support/actions.js";
import { startStack, type Stack, type Visit } from "./support/stack.js";

// Experiments and evaluations (M2, M3) as they really run: the supervisor
// registers an agent and prescribes its experiment through the API, two
// worker processes (two worker logins) count and verify its runs, the
// evaluation service evaluates it as an evaluation login, and the production
// bundle in Chromium reads all of it back from the database.

const WORKER = "apps/orchestrator/src/main.ts";
const EVALUATION = "modules/evaluation/src/bin/evaluation.ts";

/** A small rule: three runs; three breaches retire (P(X >= 3) = 0.003 at 15%). */
const RULE = {
  name: "e2e-rule-v1",
  procedure: "eae-independent-runs-v1",
  rationale: "A small rule for the end-to-end tests.",
  experiment: {
    methodology: "r1-single-agent-v1",
    engineVersion: "ecosystem-engine-2",
    purpose: "confirmatory",
    runs: 3,
    resultFormat: "compact",
    parameters: { threshold: 20, qualificationBound: 10, failureBound: 10, budgetDays: 756 },
  },
  strategy: { kinds: ["synthetic-return-v1"], minimumCostPerYear: 0.25 },
  verification: { independentVerifier: true, reproduceOnEvaluation: true },
  lossBudget: { acceptableRate: 0.15, alpha: 0.05, retireAtBreaches: 3 },
  failure: { eValue: 100 },
  qualification: { eValue: 1000, positiveMeanNetPnl: true },
};

let stack: Stack;
let root: string;

beforeAll(async () => {
  stack = await startStack();
  root = mkdtempSync(join(tmpdir(), "ecosystem-e2e-rule-"));
}, 120_000);

afterAll(async () => {
  rmSync(root, { recursive: true, force: true });
  await stack.dispose();
});

async function headers(visit: Visit): Promise<Record<string, string>> {
  return {
    // Given by hand: outside a browser, a Secure cookie is not sent over http, even to this machine.
    cookie: `__Host-ecosystem-session=${(await visit.sessionToken()) ?? ""}`,
    origin: stack.origin,
    [CSRF_HEADER]: await csrfTokenOf(visit),
    "content-type": "application/json",
  };
}

async function post<TData>(visit: Visit, path: string, body: unknown): Promise<TData> {
  const response = await visit.context.request.post(path, {
    headers: await headers(visit),
    data: JSON.stringify(body),
  });
  if (response.status() !== 200) {
    throw new Error(`POST ${path} answered ${String(response.status())}.`);
  }
  return ((await response.json()) as { data: TData }).data;
}

async function get<TData>(visit: Visit, path: string): Promise<TData> {
  const response = await visit.context.request.get(path, { headers: await headers(visit) });
  return ((await response.json()) as { data: TData }).data;
}

async function run(entry: string, args: string[], login?: RuntimeLogin): Promise<string> {
  const result = await runSourceProcess({
    entry,
    args,
    database: stack.database,
    ...(login === undefined ? {} : { login }),
    env: {
      NODE_ENV: login === undefined ? "test" : "production",
      LOG_LEVEL: "warn",
      WORKER_EXIT_WHEN_IDLE: "true",
      WORKER_POLL_MILLISECONDS: "100",
    },
  });
  if (result.code !== 0) {
    throw new Error(`${entry} failed (exit ${String(result.code)}): ${result.stderr}`);
  }
  return result.stdout;
}

describe("experiments and evaluations", () => {
  it("shows the prescribed experiment, its attempts, and the evaluation the service made of it", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      // The rule, declared by its hash and registered by the owner.
      writeFileSync(join(root, "rule.json"), JSON.stringify(RULE));
      const { contentHash } = JSON.parse(
        await run(EVALUATION, ["rule-hash", "--file", join(root, "rule.json")]),
      ) as { contentHash: string };
      await run(EVALUATION, [
        "register-rule",
        "--file",
        join(root, "rule.json"),
        "--sha256",
        contentHash,
      ]);

      await signIn(visit, stack);
      const strategy = await post<{ latestVersion: { id: string } }>(visit, "/api/v1/strategies", {
        slug: "e2e-skilled",
        name: "End-to-end skilled strategy",
        definition: {
          kind: "synthetic-return-v1",
          parameters: { type: "skilled", sharpe: 6, costPerYear: 0.5 },
        },
      });
      const agent = await post<{ id: string }>(visit, "/api/v1/agents", {
        slug: "e2e-evaluated",
        name: "E2E evaluated agent",
        strategyVersionId: strategy.latestVersion.id,
      });
      await post(visit, `/api/v1/agents/${agent.id}/transitions`, {
        transition: "start-research",
      });
      const experiment = await post<{ id: string; slug: string; specificationHash: string }>(
        visit,
        "/api/v1/evaluations/experiments",
        { agentId: agent.id, ruleHash: contentHash },
      );
      await post(visit, `/api/v1/experiments/${experiment.id}/executions`, {
        specificationHash: experiment.specificationHash,
      });
      // One worker login counts the runs; another verifies them.
      await run(WORKER, [], await stack.database.runtimeLogin("worker"));
      const detail = await get<{ attempts: { id: string; role: string }[] }>(
        visit,
        `/api/v1/experiments/${experiment.id}`,
      );
      for (const attempt of detail.attempts.filter((item) => item.role === "counted")) {
        await post(visit, `/api/v1/attempts/${attempt.id}/verifications`, {});
      }
      await run(WORKER, [], await stack.database.runtimeLogin("worker"));
      const evaluated = JSON.parse(
        await run(
          EVALUATION,
          ["evaluate", "--agent", agent.id, "--rule", contentHash],
          await stack.database.runtimeLogin("evaluator"),
        ),
      ) as { evaluation: { decision: string } };
      expect(evaluated.evaluation.decision).toBe("eligible-for-review");

      // The experiments, from the navigation; then the experiment and its six attempts.
      await page.getByRole("link", { name: "Experiments", exact: true }).click();
      await page.getByRole("heading", { name: "Experiments", level: 1 }).waitFor();
      await page.getByRole("link", { name: experiment.slug }).click();
      await page.getByRole("heading", { name: "Experiment", level: 1 }).waitFor();
      const attempts = page.getByRole("region", { name: "Attempts" }).locator("tbody tr");
      await attempts.first().waitFor();
      expect(await attempts.count()).toBe(6);

      // The agent's page lists its evaluation; the evaluation's page says what it decided, and why.
      await page.goto(`${stack.origin}/#/agents/${agent.id}`);
      const evaluations = page.getByRole("region", { name: "Evaluations" });
      await evaluations.getByRole("link", { name: "Eligible for review" }).click();
      await page.getByRole("heading", { name: "Evaluation", level: 1 }).waitFor();
      const decision = page.getByRole("region", { name: "Decision" });
      await decision.waitFor();
      expect(await decision.textContent()).toContain("Eligible for review");
      expect(await decision.textContent()).toContain("Nothing is approved.");
      expect(await page.getByRole("region", { name: "The sample" }).isVisible()).toBe(true);
      expect(await page.getByRole("main").getByRole("button").count()).toBe(0);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 120_000);
});
