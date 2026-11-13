// The findings that are about wording only. Each check reads the documents in this repository as
// they are and records whether the wording that the finding names is still there. No document is
// changed by this model: where the wording is present, the correction is listed in RESULTS.md for
// the supervisor. A check that starts to fail means the documents changed, and the result must be
// classified again.

import { readFileSync } from "node:fs";

const doc = (name: string): string =>
  readFileSync(new URL(`../../../docs/${name}`, import.meta.url), "utf8");
const DESIGN = doc("OPPORTUNITY_DISCOVERY.md");
const SCHEMA = doc("DATABASE_SCHEMA.md");
const INTERFACES = doc("INTERFACES.md");

const line = (text: string, start: string): string =>
  text.split("\n").find((l) => l.startsWith(start)) ?? "";

export interface Check {
  finding: string;
  what: string;
  present: boolean;
  test: () => boolean;
}

export const CHECKS: Check[] = [
  {
    finding: "M1",
    what: "S15 names an `out-of-date` challenge where the service raises `situation-gone`",
    present: true,
    test: () => line(DESIGN, "| S15 ").includes("`out-of-date` challenge"),
  },
  {
    finding: "M3",
    what: '11.4 qualifies again "on the latest snapshot"',
    present: true,
    test: () =>
      DESIGN.includes(
        "the service qualifies it again (T6) if the scored conditions still pass on the latest snapshot",
      ),
  },
  {
    finding: "M3",
    what: 'IF decideProposal speaks of "that version on that snapshot"',
    present: true,
    test: () =>
      INTERFACES.includes("for that version on that") &&
      INTERFACES.includes("decideProposal(input"),
  },
  {
    finding: "M8",
    what: '16.4, Phase 5: "an approval decision that makes the ledger reserve"',
    present: true,
    test: () => DESIGN.includes("an approval decision that makes the ledger reserve"),
  },
  {
    finding: "M9",
    what: 'DS: "Any other merge is confirmed from the start" (decides OD-32)',
    present: true,
    test: () => SCHEMA.includes("Any other merge is confirmed from the"),
  },
  {
    finding: "F-16",
    what: 'context diagram: "reserve, on an approval"',
    present: true,
    test: () => DESIGN.includes('GOV -- "reserve, on an approval" --> LED'),
  },
  {
    finding: "F-16",
    what: 'investigation row of 13.6: "A budget reserved by the ledger on the approval"',
    present: true,
    test: () => DESIGN.includes("A budget reserved by the ledger on the approval"),
  },
  {
    finding: "L6",
    what: "12.9 preamble: a folded check does not see what was committed during the wait, without the exception for the locked row's own columns",
    present: true,
    test: () =>
      DESIGN.includes("a check folded into the locking statement does not;") &&
      !DESIGN.includes("own latest columns"),
  },
  {
    finding: "L2, F-17",
    what: '12.9 lock order: "These operations take their locks in one order" with two named exceptions only',
    present: true,
    test: () =>
      DESIGN.includes("These operations take their locks in one order") &&
      DESIGN.includes("Two known exceptions to this order"),
  },
  {
    finding: "F6",
    what: "DS holds: a provisional hold ends by a person or by its own agent, without the second unrelated verifier where policy allows",
    present: true,
    test: () =>
      SCHEMA.includes(
        "until a person confirms or releases it, or the agent that placed it withdraws it.",
      ),
  },
  {
    finding: "F6",
    what: "S11 does not mention the auditor's withdrawal of its own holds",
    present: true,
    test: () => !line(DESIGN, "| S11 ").includes("withdraw"),
  },
  {
    finding: "F7",
    what: 'DS: refuted "by the records of two unrelated verifiers" without "where policy allows"',
    present: false,
    test: () =>
      SCHEMA.includes("two unrelated verifiers") && !SCHEMA.includes("where policy allows (OD-30)"),
  },
  {
    finding: "F4",
    what: '15.6: a refused investigation reservation "falls short of decision 1" without the condition on OD-33 and OD-34',
    present: false,
    test: () => DESIGN.includes("falls short of decision 1"),
  },
  {
    finding: "F-10",
    what: 'S17: "at no moment"',
    present: false,
    test: () => line(DESIGN, "| S17 ").includes("at no moment"),
  },
];
