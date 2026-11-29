import { canonicalClaim, type Claim, type HypothesisFamily } from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { chooseForward, claimPatterns, type Powered } from "./documents.js";

// The diversity of the forward predictions (V17, "distinct-patterns-v1"): a
// pattern is a family with a country and a CPV division; two claims sharing
// one are of one underlying pattern, and only the first in the registered
// order is chosen. Without the rule the K first are, as Phase A's were.

const claim = (family: HypothesisFamily, cells: [string, string][]): Claim =>
  canonicalClaim({
    family,
    cells: cells.map(([cpvGroup, country]) => ({ cpvGroup, country, procedure: "open" })),
  });

let serial = 0;
function candidate(
  family: HypothesisFamily,
  cells: [string, string][],
  confirmPValue: number,
  ordinal?: number,
): Powered {
  serial += 1;
  const id = String(serial).padStart(12, "0");
  return {
    hypothesisId: `00000000-0000-4000-8000-${id}`,
    claimHash: id.padStart(64, "0"),
    family,
    ordinal: ordinal ?? serial,
    claim: claim(family, cells),
    confirmPValue,
    // chooseForward reads no power figure: the candidates are already testable.
    power: { testable: true } as Powered["power"],
  };
}

const forward = {
  predictions: 3,
  familywise: 0.05,
  power: 0.8,
  floorLots: 30,
  floorBuyers: 5,
  weeks: 8,
  extendedWeeks: 16,
  maxMissingShare: 0.2,
  eligibility: "known-rest-v1" as const,
};
const distinct = { ...forward, selection: "distinct-patterns-v1" as const };
const ids = (chosen: readonly Powered[]): string[] => chosen.map((entry) => entry.hypothesisId);

describe("a claim's patterns", () => {
  it("are its family with each cell's country and CPV division, distinct and sorted", () => {
    expect(
      claimPatterns(
        "thin-competition",
        claim("thin-competition", [
          ["722", "DEU"],
          ["721", "DEU"],
          ["453", "AUT"],
          ["722", "POL"],
        ]),
      ),
    ).toEqual(["thin-competition|AUT|45", "thin-competition|DEU|72", "thin-competition|POL|72"]);
    expect(claimPatterns("premium", claim("premium", [["722", "DEU"]]))).toEqual([
      "premium|DEU|72",
    ]);
  });
});

describe("the choice of the forward predictions", () => {
  it("takes the K smallest p-values, ties by registration order, without the rule", () => {
    const a = candidate("thin-competition", [["722", "DEU"]], 0.001, 5);
    const b = candidate("thin-competition", [["721", "DEU"]], 0.001, 2);
    const c = candidate(
      "thin-competition",
      [
        ["722", "DEU"],
        ["453", "AUT"],
      ],
      0.0001,
    );
    const d = candidate("thin-competition", [["331", "FRA"]], 0.01);
    expect(ids(chooseForward([a, b, c, d], forward))).toEqual(ids([c, b, a]));
  });

  it("passes over a claim sharing a family, country and CPV division with one chosen", () => {
    const first = candidate("thin-competition", [["722", "DEU"]], 0.0001);
    // One division (72), one country, one family: the same pattern, passed over.
    const sameDivision = candidate("thin-competition", [["721", "DEU"]], 0.0002);
    // A second cell overlapping the first claim's: passed over too.
    const overlapping = candidate(
      "thin-competition",
      [
        ["453", "AUT"],
        ["722", "DEU"],
      ],
      0.0003,
    );
    // Another country, another division, another family: each a different pattern.
    const otherCountry = candidate("thin-competition", [["722", "POL"]], 0.0004);
    const otherDivision = candidate("thin-competition", [["453", "DEU"]], 0.0005);
    const otherFamily = candidate("premium", [["722", "DEU"]], 0.0006);
    const all = [otherFamily, otherDivision, otherCountry, overlapping, sameDivision, first];
    expect(ids(chooseForward(all, distinct))).toEqual(ids([first, otherCountry, otherDivision]));
    expect(ids(chooseForward(all, { ...distinct, predictions: 10 }))).toEqual(
      ids([first, otherCountry, otherDivision, otherFamily]),
    );
    // Without the rule the overlapping claims are taken, as Phase A's were.
    expect(ids(chooseForward(all, forward))).toEqual(ids([first, sameDivision, overlapping]));
  });

  it("chooses fewer than K when the patterns run out, and none from none", () => {
    const one = candidate("thin-competition", [["722", "DEU"]], 0.001);
    const two = candidate("thin-competition", [["723", "DEU"]], 0.002);
    expect(ids(chooseForward([one, two], distinct))).toEqual(ids([one]));
    expect(chooseForward([], distinct)).toEqual([]);
  });

  it("passes over a claim by its earliest-ranked conflict, never by one passed over", () => {
    // b is passed over for a; c overlaps only b, so it is chosen.
    const a = candidate("thin-competition", [["722", "DEU"]], 0.001);
    const b = candidate(
      "thin-competition",
      [
        ["722", "DEU"],
        ["331", "FRA"],
      ],
      0.002,
    );
    const c = candidate("thin-competition", [["331", "FRA"]], 0.003);
    expect(ids(chooseForward([c, b, a], distinct))).toEqual(ids([a, c]));
  });
});
