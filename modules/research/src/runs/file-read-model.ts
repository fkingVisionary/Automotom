import { readFile } from "node:fs/promises";

import { setLogPolicy } from "@ecosystem/logging";

import type { ResearchReadModel } from "../read-model.js";

import { answersFor, type RunAnswers } from "./answers.js";
import { replay, runRecordSchema } from "./record.js";

// The research dashboard over one run record (P7r): read only. The record is
// read again on every call, so while its agent runs (`run-agent --pace-ms`),
// each read shows the day the agent has reached. Nothing is cached, nothing
// is written. A record is shown only if it replays identically from its
// specification, so the dashboard never shows days, events or an outcome the
// engine did not produce, nor a hash that is not the record's. Its provenance
// (commit, pre-registration) is shown as recorded: `pnpm research:replay`
// checks it.

/** The run record could not be read or is not one; the message is fixed text. */
export class RunRecordUnavailableError extends Error {
  static {
    setLogPolicy(this, { category: "internal", safeMessage: true });
  }

  constructor() {
    super(
      "The run record could not be read, is not a valid run record, or does not replay from its specification.",
    );
  }
}

async function load(path: string): Promise<RunAnswers> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new RunRecordUnavailableError();
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RunRecordUnavailableError();
  }
  const parsed = runRecordSchema.safeParse(value);
  if (!parsed.success || !replay(parsed.data).identical) {
    throw new RunRecordUnavailableError();
  }
  return answersFor(parsed.data);
}

/** A read model that answers from the run record at `path`, read on every call. */
export function createRunFileReadModel(path: string): ResearchReadModel {
  return {
    summary: async () => (await load(path)).summary,
    agents: async () => (await load(path)).agents,
    agent: async (agentId) => {
      const answers = await load(path);
      return answers.agent.agent.id === agentId ? answers.agent : undefined;
    },
    experiments: async () => (await load(path)).experiments,
    events: async () => (await load(path)).events,
  };
}
