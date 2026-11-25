import { describe, expect, it } from "vitest";

import { COMPLETED_REGISTRATIONS } from "../commands.js";
import { createRandom } from "../engine/random.js";

import { capSeed, isCapped } from "./seed-cap.js";

// Guard 5's own test: the ordinary projects' setup caps registered seeds. A
// test seed is capped here in place of a registered one: no registered seed is
// drawn from.

describe("the ordinary tier's cap on registered seeds (guard 5)", () => {
  it("caps every seed of every completed registration, and no test seed", () => {
    for (const registration of COMPLETED_REGISTRATIONS) {
      for (const seed of registration.seeds) {
        expect(isCapped(seed), seed).toBe(true);
      }
    }
    expect(isCapped("r-a1/test/cap-free")).toBe(false);
  });

  it("lets a capped stream make 16 calls of next32, uniform or normal in all, and throws on the 17th", () => {
    capSeed("r-a1/test/cap");
    const random = createRandom("r-a1/test/cap");
    for (let i = 0; i < 6; i += 1) {
      random.next32();
    }
    for (let i = 0; i < 5; i += 1) {
      random.uniform();
      random.normal();
    }
    expect(() => random.next32()).toThrow(/beyond the known-answer draws/);
    // Each stream counts its own calls.
    const again = createRandom("r-a1/test/cap");
    expect(() => again.uniform()).not.toThrow();
  });

  it("leaves a test seed's stream free", () => {
    const random = createRandom("r-a1/test/cap-free");
    expect(() => {
      for (let i = 0; i < 1000; i += 1) {
        random.next32();
      }
    }).not.toThrow();
  });
});
