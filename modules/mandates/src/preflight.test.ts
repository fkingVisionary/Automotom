import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  forwardScoringDates,
  parseRegistrationFile,
  readRegistrationFile,
  RegistrationFileError,
  scoringState,
} from "./preflight.js";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

describe("M5 Phase B's scoring dates, from its committed registration", () => {
  const file = readRegistrationFile(repoRoot, "research/m5/forward-registration.json");
  const dates = forwardScoringDates(file);

  it("opens scoring on 25 January 2027 and extended predictions on 22 March 2027", () => {
    expect(file.mandate.name).toBe("eae-procurement-competition-v1");
    expect(file.registrations).toHaveLength(10);
    expect(dates).toEqual({
      windowFrom: "2026-11-30",
      windowTo: "2027-01-24",
      extendedTo: "2027-03-21",
      scoringOpens: "2027-01-25",
      extendedScoringOpens: "2027-03-22",
    });
  });

  it("refuses scoring on every day before the window closes, and only then allows it", () => {
    for (const today of ["2026-11-29", "2026-11-30", "2027-01-01", "2027-01-24"]) {
      expect(scoringState(today, dates)).toBe("refused-window-open");
    }
    expect(scoringState("2027-01-25", dates)).toBe("window-closed");
    expect(scoringState("2027-03-21", dates)).toBe("window-closed");
    expect(scoringState("2027-03-22", dates)).toBe("extension-closed");
  });
});

describe("a registration file", () => {
  const valid = readRegistrationFile(repoRoot, "research/m5/forward-registration.json");

  it("is refused unless shaped as a forward registration, with a fixed message", () => {
    const base = {
      mandate: valid.mandate,
      recordedAt: valid.recordedAt,
      documentHash: valid.documentHash,
      document: valid.document,
      claims: [],
    };
    const broken: unknown[] = [
      null,
      [],
      { ...base, mandate: { ...valid.mandate, id: "" } },
      { ...base, documentHash: "D133" },
      { ...base, document: { ...valid.document, kind: "forward-scoring" } },
      { ...base, document: { ...valid.document, registrations: [] } },
      { ...base, document: { ...valid.document, registrations: [{ hypothesisId: "x" }] } },
    ];
    for (const value of broken) {
      expect(() => parseRegistrationFile(value)).toThrow(RegistrationFileError);
      expect(() => parseRegistrationFile(value)).toThrow(
        "The registration file is not a forward registration.",
      );
    }
    expect(parseRegistrationFile(base).registrations).toHaveLength(10);
  });
});
