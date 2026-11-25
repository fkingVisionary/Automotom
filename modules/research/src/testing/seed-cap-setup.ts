import { vi } from "vitest";

import type * as RandomModule from "../engine/random.js";

// The ordinary projects' setup (vitest.config.ts, unit and integration; never
// the research tier): guard 5, the cap on registered seeds (seed-cap.ts). It
// wraps the engine's exported createRandom through module mocking, with no
// change to the engine.
vi.mock("../engine/random.js", async (importOriginal) => {
  const original = await importOriginal<typeof RandomModule>();
  const { capRegisteredSeeds } = await import("./seed-cap.js");
  return { ...original, createRandom: capRegisteredSeeds(original.createRandom) };
});
