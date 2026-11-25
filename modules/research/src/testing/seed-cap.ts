import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { Random } from "../engine/random.js";

// Guard 5 of the ordinary tier (G2, A3): a runtime cap on registered seeds,
// with no change to the engine. seed-cap-setup.ts wraps the engine's
// createRandom with capRegisteredSeeds() in the ordinary projects only (never
// in the research tier). A stream seeded with a registered seed may then make
// at most 16 calls of next32, uniform or normal in all: the known-answer draws
// make at most 5 on any one stream, and a single agent's 756-day run needs at
// least 1,512. A wrapper cannot count the next32 calls that uniform and normal
// make internally, so it counts calls of all three.
//
// The registered seeds are read from the ledger of completed registrations,
// which must equal the constant of commands.ts (commands.test.ts, test (e)).
// They are not imported from commands.ts, which imports the engine's generator
// that this module wraps.

/** The most calls a stream seeded with a registered seed may make in the ordinary tier. */
export const SEED_CAP = 16;

const LEDGER_FILE = fileURLToPath(
  new URL("../../../../research/r-a1/ledger/completed-runs.sha256", import.meta.url),
);

let capped: Set<string> | undefined;

function cappedSeeds(): Set<string> {
  capped ??= new Set(
    readFileSync(LEDGER_FILE, "utf8")
      .split("\n")
      .filter((line) => line.startsWith("seed "))
      .map((line) => line.slice("seed ".length)),
  );
  return capped;
}

/** Whether streams of this seed are capped. */
export function isCapped(seed: string): boolean {
  return cappedSeeds().has(seed);
}

/** For the cap's own test: caps a test seed as if it were registered. */
export function capSeed(seed: string): void {
  cappedSeeds().add(seed);
}

/** createRandom, with the cap on every stream seeded with a registered seed. */
export function capRegisteredSeeds(create: (seed: string) => Random): (seed: string) => Random {
  return (seed) => {
    const random = create(seed);
    if (!isCapped(seed)) {
      return random;
    }
    let calls = 0;
    const count = (): void => {
      calls += 1;
      if (calls > SEED_CAP) {
        throw new Error(
          "The ordinary tier drew from a registered seed beyond the known-answer draws (G2, guard 5).",
        );
      }
    };
    return {
      next32: () => {
        count();
        return random.next32();
      },
      uniform: () => {
        count();
        return random.uniform();
      },
      normal: () => {
        count();
        return random.normal();
      },
    };
  };
}
