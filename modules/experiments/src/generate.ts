import type {
  HypothesisGenerateSpecification,
  HypothesisMandateContent,
  ProposalsResult,
  SourceFetch,
} from "@ecosystem/contracts";
import {
  literatureGenerate,
  modelGenerate,
  refinementProposals,
  ResearchError,
  scannerProposals,
  calendar,
  SHRINKAGE_LOTS,
  type DayLots,
} from "@ecosystem/research";

import { callLog } from "./calls.js";

// A generator's run (M5): its proposals from exactly the information its
// specification gives it, which the database checked lies in the
// exploration window (migration 0019). The literature proposer reads
// OpenAlex and the model proposer reads the model provider, each through the
// recording gateway; a verification replays their recorded calls. The
// model's answer is untrusted data, parsed strictly into claims, never acted on.

/** Runs one generator over the exploration window's days. */
export async function generateProposals(
  specification: HypothesisGenerateSpecification,
  mandate: HypothesisMandateContent,
  exploration: readonly DayLots[],
  fetch: SourceFetch,
): Promise<ProposalsResult> {
  const member = specification.members[0];
  if (member?.strategy.kind !== "hypothesis-generator-v1") {
    throw new ResearchError("not-a-generator", "A generator's run is a proposer's.");
  }
  const parameters = member.strategy.parameters;
  const rows = exploration.flatMap((day) => day.lots);
  const slice = { cpvDivisions: mandate.data.cpvDivisions, countries: mandate.data.countries };
  const minimumLots = mandate.data.minimumLotsToScan;
  const log = callLog(fetch);
  const recorded: SourceFetch = async (request) => {
    // Every call is the gateway's: reserved, recorded and, in a verification, replayed.
    const body = await log.call(request);
    return { status: 200, body };
  };
  let proposals: ProposalsResult["proposals"];
  let unparsed = 0;
  switch (parameters.generator) {
    case "scanner":
      proposals = scannerProposals(rows, {
        ...slice,
        proposals: parameters.proposals,
        minimumLots,
        kappa: SHRINKAGE_LOTS,
      });
      break;
    case "literature":
      proposals = (
        await literatureGenerate(recorded, {
          ...slice,
          rows,
          resultsPerTemplate: parameters.resultsPerTemplate,
          proposals: parameters.proposals,
          minimumLots,
          // Works published before the confirmation window opens, never about it.
          publishedBy: calendar.dateOf(
            calendar.dayNumber(mandate.data.windows.confirmation.from) - 1,
          ),
        })
      ).proposals;
      break;
    case "model": {
      const answer = await modelGenerate(recorded, {
        ...slice,
        rows,
        model: parameters.model.model,
        maxTokens: parameters.maxTokens,
        proposals: parameters.proposals,
        tableRows: parameters.tableRows,
        minimumLots,
      });
      proposals = answer.proposals;
      unparsed = answer.unparsed;
      break;
    }
    case "refinement":
      proposals = refinementProposals(specification.information.shown, {
        ...slice,
        method: parameters.method,
        proposals: parameters.proposals,
        rows,
        minimumLots,
      });
      break;
  }
  return {
    kind: "hypothesis-proposals",
    unit: 0,
    engineVersion: specification.engineVersion,
    agentId: member.agentId,
    generator: parameters.generator,
    calls: log.calls,
    proposals,
    unparsed,
  };
}
