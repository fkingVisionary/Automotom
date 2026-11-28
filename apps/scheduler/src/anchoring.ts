import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Database } from "@ecosystem/database";
import {
  anchorPath,
  anchorsIn,
  checkAnchor,
  ExperimentError,
  ledgerId,
  takeAnchor,
  type AnchorCheck,
} from "@ecosystem/experiments";

// The scheduler's daily work (M3): check the evidence chain against every
// anchor already written, and write today's anchor if it is not there. An
// anchor is written once and never replaced. A broken chain, or one that
// contradicts an anchor, is never anchored: it is reported, and the day's
// anchor waits until a person has looked. Committing the anchors to git, which
// is what makes them evidence, is the operator's (docs/STATUS.md).

export type AnchoringOutcome =
  | { readonly status: "written"; readonly path: string; readonly headSequence: number }
  | { readonly status: "exists"; readonly path: string }
  | { readonly status: "broken" }
  /** An anchor file is malformed, or filed under another ledger or day than its own. */
  | { readonly status: "unreadable" }
  | {
      readonly status: "contradicted";
      readonly anchors: readonly { readonly date: string; readonly check: AnchorCheck }[];
    };

/** Checks every anchor under the root, then writes today's anchor unless it exists. */
export async function anchorToday(
  database: Database,
  root: string,
  now: Date,
): Promise<AnchoringOutcome> {
  const ledger = await ledgerId(database);
  let anchors;
  try {
    anchors = anchorsIn(root, ledger);
  } catch (error) {
    if (error instanceof ExperimentError && error.kind === "invalid") {
      return { status: "unreadable" };
    }
    throw error;
  }
  const checks = [];
  for (const anchor of anchors) {
    checks.push({ date: anchor.date, check: await checkAnchor(database, anchor) });
  }
  if (checks.some(({ check }) => check.status !== "consistent")) {
    return { status: "contradicted", anchors: checks };
  }
  let anchor;
  try {
    anchor = await takeAnchor(database, now);
  } catch (error) {
    if (error instanceof ExperimentError && error.kind === "conflict") {
      return { status: "broken" };
    }
    throw error;
  }
  const path = anchorPath(anchor);
  const target = resolve(root, path);
  if (existsSync(target)) {
    return { status: "exists", path };
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(anchor, null, 2)}\n`, { flag: "wx" });
  return { status: "written", path, headSequence: anchor.headSequence };
}

/** The next time of day (UTC, "HH:MM") strictly after now. */
export function nextRun(now: Date, at: string): Date {
  const [hours, minutes] = at.split(":").map(Number);
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hours, minutes),
  );
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}
