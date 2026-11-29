import type {
  Claim,
  Contestability,
  Dossier,
  HypothesisDecisionKind,
  LotRow,
} from "@ecosystem/contracts";

import { inClaim } from "./hypothesis-statistics.js";
import { wilson } from "./literature.js";

/** A day's lot rows (the shape of the tests' day units, declared here to keep the import one way). */
interface Day {
  readonly date: string;
  readonly lots: readonly LotRow[];
}

// The economic evidence of a cell (M5; docs/M5_SPECIFICATION.md, 5.3):
// three separate claims, none implying the next. Contestability (C) is
// described with indicators only: no test can show that a new bid would win.
// The dossier states each claim as it stands, in a fixed form, always ending
// with what is not established; it computes no label meaning opportunity, and
// a cell is eligible for a person's review only when thin competition is
// forward-validated. Pure.

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/**
 * Contestability indicators of a claim's cells in the confirmation window
 * (5.3 C): the share of lots won by a supplier with no earlier award from
 * that buyer in the data (exploration and confirmation, all cells of the
 * slice), with its 95% interval; the top supplier's share of each buyer's
 * lots, averaged over buyers; the share of open procedures; the median lots
 * per notice; distinct buyers; and the signs that thin competition is
 * structural. Supplier identity is a hashed identifier as TED gives it:
 * names and national identifiers are inconsistent, and every indicator
 * carries that uncertainty.
 */
export function contestability(
  exploration: readonly Day[],
  confirmation: readonly Day[],
  claim: Claim,
): Contestability {
  const seen = new Map<string, Set<string>>();
  const days = [...exploration, ...confirmation].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
  const confirmationDates = new Set(confirmation.map((day) => day.date));
  const claimRows: LotRow[] = [];
  let considered = 0;
  let fresh = 0;
  for (const day of days) {
    const today: [string, string[]][] = [];
    for (const row of day.lots) {
      const buyer = row[6];
      if (confirmationDates.has(day.date) && inClaim(row, claim)) {
        claimRows.push(row);
        if (buyer !== null && row[7].length > 0) {
          considered += 1;
          const earlier = seen.get(buyer);
          if (earlier === undefined || row[7].every((winner) => !earlier.has(winner))) {
            fresh += 1;
          }
        }
      }
      if (buyer !== null) {
        today.push([buyer, row[7]]);
      }
    }
    // A day's awards become history only after the day: suppliers awarded the same day are not earlier.
    for (const [buyer, winners] of today) {
      const set = seen.get(buyer) ?? new Set<string>();
      for (const winner of winners) {
        set.add(winner);
      }
      seen.set(buyer, set);
    }
  }
  const byBuyer = new Map<string, Map<string, number>>();
  for (const row of claimRows) {
    if (row[6] === null) {
      continue;
    }
    const winners = byBuyer.get(row[6]) ?? new Map<string, number>();
    for (const winner of row[7]) {
      winners.set(winner, (winners.get(winner) ?? 0) + 1);
    }
    byBuyer.set(row[6], winners);
  }
  const topShares = [...byBuyer.entries()]
    .map(([buyer, winners]) => {
      const lots = claimRows.filter((row) => row[6] === buyer && row[7].length > 0).length;
      const top = Math.max(0, ...winners.values());
      return lots === 0 ? null : Math.min(1, top / lots);
    })
    .filter((share): share is number => share !== null);
  const newSupplierShare = considered === 0 ? null : fresh / considered;
  const topSupplierShare =
    topShares.length === 0 ? null : topShares.reduce((a, b) => a + b, 0) / topShares.length;
  const openProcedureShare =
    claimRows.length === 0
      ? null
      : claimRows.filter((row) => row[3] === "open").length / claimRows.length;
  const buyers = byBuyer.size;
  const structuralFlags: Contestability["structuralFlags"] = [];
  if (openProcedureShare !== null && openProcedureShare < 0.5) {
    structuralFlags.push("non-open-procedure");
  }
  if (topSupplierShare !== null && topSupplierShare >= 0.5) {
    structuralFlags.push("dominant-supplier");
  }
  if (newSupplierShare !== null && newSupplierShare < 0.05) {
    structuralFlags.push("no-new-entrants");
  }
  if (buyers < 5) {
    structuralFlags.push("few-buyers");
  }
  return {
    lots: claimRows.length,
    newSupplierShare,
    newSupplierInterval: considered === 0 ? null : [...wilson(fresh, considered)],
    topSupplierShare,
    openProcedureShare,
    medianLotsPerNotice: median(claimRows.map((row) => row[8])),
    buyers,
    structuralFlags,
  };
}

/**
 * A claim's status in its dossier, from its latest decision (5.3, "Labels").
 * A model's claim whose training may cover C qualifies only forward (5.1):
 * passing on C is not a confirmation for it.
 */
export function claimStatus(
  latest: HypothesisDecisionKind | null,
  registered: boolean,
  forwardOnly = false,
): Dossier["thinCompetition"] {
  if (!registered) {
    return "not-tested";
  }
  if (forwardOnly && (latest === "confirmed" || latest === "not-forward-testable")) {
    return "confirmed-forward-only";
  }
  switch (latest) {
    case "forward-validated":
    case "forward-failed":
    case "incomplete":
    case "not-forward-testable":
    case "rejected":
      return latest;
    case "refuted":
    case "refuted-in-exploration":
      return "refuted";
    case "confirmed":
      return "confirmed-only";
    case "forward-registered":
    case "forward-extended":
      return "forward-pending";
    case "nominated":
      return "confirmation-pending";
    case null:
      return "not-tested";
  }
}
