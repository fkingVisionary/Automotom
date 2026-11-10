import { describe, expect, it } from "vitest";

import { describeSeedFailure, SeedError } from "./seeding.js";
import { seeds } from "./seeds/index.js";

describe("describeSeedFailure", () => {
  it.each([
    [{ kind: "duplicate-name", name: "agents" } as const, /"agents".*unique/],
    [
      { kind: "schema-not-current", state: "pending", pending: 2 } as const,
      /pending \(2 pending\).*pnpm db:migrate/,
    ],
    [
      { kind: "schema-not-current", state: "diverged", pending: 0 } as const,
      /diverged\. Run pnpm db:migrate/,
    ],
    [
      { kind: "failed", name: "agents", code: "23505" } as const,
      /"agents" failed \(SQLSTATE 23505\).*rolled back/,
    ],
  ])("explains %j and what to do", (failure, message) => {
    expect(describeSeedFailure(failure)).toMatch(message);
    const error = new SeedError(failure);
    expect(error.name).toBe("SeedError");
    expect(error.failure).toEqual(failure);
  });
});

describe("the shipped seeds", () => {
  it("have unique names", () => {
    expect(new Set(seeds.map((seed) => seed.name)).size).toBe(seeds.length);
  });
});
