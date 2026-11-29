import {
  canonicalClaim,
  contestabilitySchema,
  type Claim,
  type LotRow,
} from "@ecosystem/contracts";
import { describe, expect, it } from "vitest";

import { claimStatus, contestability } from "./hypothesis-dossier.js";

// Contestability is described, never validated (docs/M5_SPECIFICATION.md,
// 5.3 C), and a dossier states each claim as it stands: pending is never an
// outcome, and only a forward-validated thin-competition claim is eligible
// for a person's review (that rule lives in the read model; the statuses here).

const THIN: Claim = canonicalClaim({
  family: "thin-competition",
  cells: [{ cpvGroup: "722", country: "POL", procedure: "open" }],
});

const B1 = "b".repeat(16);
const B2 = "c".repeat(16);
const S1 = "1".repeat(16);
const S2 = "2".repeat(16);
const S3 = "3".repeat(16);

let serial = 0;
function lot(
  buyer: string | null,
  winners: string[],
  options: { procedure?: "open" | "other"; cpv?: string; lots?: number } = {},
): LotRow {
  serial += 1;
  return [
    `${String(serial)}-2025`,
    "POL",
    options.cpv ?? "72200000",
    options.procedure ?? "open",
    1,
    null,
    buyer,
    winners,
    options.lots ?? 1,
  ];
}

describe("contestability", () => {
  it("counts a supplier as new to its buyer only when no earlier day saw that pair, across the slice", () => {
    const exploration = [
      // Seen in E, in another cell of the slice: still history for the buyer.
      { date: "2025-09-01", lots: [lot(B1, [S1], { cpv: "79100000" })] },
    ];
    const confirmation = [
      {
        date: "2025-10-20",
        lots: [
          lot(B1, [S1]), // not new: S1 won from B1 in E
          lot(B1, [S2]), // new
          lot(B2, [S2]), // new to B2, even though S2 won from B1 the same day
        ],
      },
      { date: "2025-10-21", lots: [lot(B1, [S2]), lot(null, [S3])] }, // S2 now known to B1; no buyer: not counted
    ];
    const result = contestabilitySchema.parse(contestability(exploration, confirmation, THIN));
    expect(result.lots).toBe(5);
    expect(result.newSupplierShare).toBeCloseTo(2 / 4, 10);
    expect(result.newSupplierInterval?.[0]).toBeLessThan(0.5);
    expect(result.newSupplierInterval?.[1]).toBeGreaterThan(0.5);
    expect(result.buyers).toBe(2);
    // B1: S2 won 2 of its 3 lots; B2: S2 won its 1 lot. Averaged: (2/3 + 1) / 2.
    expect(result.topSupplierShare).toBeCloseTo((2 / 3 + 1) / 2, 10);
    expect(result.openProcedureShare).toBe(1);
    expect(result.structuralFlags).toEqual(["dominant-supplier", "few-buyers"]);
  });

  it("reads only the confirmation window's lots of the claim, and says nothing it cannot measure", () => {
    const confirmation = [
      {
        date: "2025-11-01",
        lots: [
          lot(B1, [], { procedure: "other", lots: 3 }),
          lot(null, [], { procedure: "other", lots: 5 }),
          lot(B1, [S1], { cpv: "90100000" }), // outside the claim
        ],
      },
    ];
    const exploration = [{ date: "2025-09-02", lots: [lot(B2, [S1])] }]; // E is history, never counted
    const result = contestability(exploration, confirmation, {
      ...THIN,
      cells: [{ cpvGroup: "722", country: "POL", procedure: "other" }],
    });
    expect(result.lots).toBe(2);
    expect(result.newSupplierShare).toBeNull();
    expect(result.newSupplierInterval).toBeNull();
    expect(result.topSupplierShare).toBeNull();
    expect(result.openProcedureShare).toBe(0);
    expect(result.medianLotsPerNotice).toBe(4);
    expect(result.structuralFlags).toEqual(["non-open-procedure", "few-buyers"]);
  });

  it("gives empty indicators, not zeros, when the claim has no lot in the window", () => {
    const result = contestability([], [], THIN);
    expect(result).toEqual({
      lots: 0,
      newSupplierShare: null,
      newSupplierInterval: null,
      topSupplierShare: null,
      openProcedureShare: null,
      medianLotsPerNotice: null,
      buyers: 0,
      structuralFlags: ["few-buyers"],
    });
  });
});

describe("a claim's status in its dossier", () => {
  it("never reads a pending claim as an outcome", () => {
    expect(claimStatus("nominated", true)).toBe("confirmation-pending");
    expect(claimStatus("forward-registered", true)).toBe("forward-pending");
    expect(claimStatus("forward-extended", true)).toBe("forward-pending");
    expect(claimStatus("confirmed", true)).toBe("confirmed-only");
    expect(claimStatus(null, true)).toBe("not-tested");
    expect(claimStatus(null, false)).toBe("not-tested");
  });

  it("keeps incomplete apart from a pass or a fail, and refutation in either window as refuted", () => {
    expect(claimStatus("incomplete", true)).toBe("incomplete");
    expect(claimStatus("forward-validated", true)).toBe("forward-validated");
    expect(claimStatus("forward-failed", true)).toBe("forward-failed");
    expect(claimStatus("refuted-in-exploration", true)).toBe("refuted");
    expect(claimStatus("refuted", true)).toBe("refuted");
    expect(claimStatus("rejected", true)).toBe("rejected");
    expect(claimStatus("not-forward-testable", true)).toBe("not-forward-testable");
  });

  it("never calls a claim confirmed when its proposing model may have seen the held-out window", () => {
    expect(claimStatus("confirmed", true, true)).toBe("confirmed-forward-only");
    expect(claimStatus("not-forward-testable", true, true)).toBe("confirmed-forward-only");
    // Forward, it is tested like any other claim.
    expect(claimStatus("forward-registered", true, true)).toBe("forward-pending");
    expect(claimStatus("forward-validated", true, true)).toBe("forward-validated");
  });

  it("calls an unregistered premium claim not tested, whatever else is known", () => {
    expect(claimStatus("forward-validated", false)).toBe("not-tested");
  });
});
