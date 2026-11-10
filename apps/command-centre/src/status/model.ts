import type { DatabaseReadiness, Liveness, Readiness } from "@ecosystem/contracts";

import type { ApiFailure, Unreachable } from "../api/client.js";

import type { Probe } from "./monitor.js";

// What the two health checks mean, in words. Liveness and readiness are
// different questions and are always described separately: a live API that
// is not ready (its database is down) is not the same as an API that is not
// answering at all.

/** How a status is presented: by colour, and always by its label too. */
export type Tone = "good" | "warning" | "bad" | "unknown";

export interface StatusView {
  readonly tone: Tone;
  /** A word or two: what the badge says. */
  readonly label: string;
  /** One sentence on what it means. */
  readonly detail: string;
  /** The API's request id for the answer, when there is something to report. */
  readonly requestId?: string;
}

export interface ReadinessView extends StatusView {
  /** The checks behind the answer; empty when the API gave none. */
  readonly checks: readonly CheckView[];
}

export interface CheckView extends StatusView {
  readonly name: string;
}

const CHECKING: StatusView = {
  tone: "unknown",
  label: "Checking",
  detail: "Waiting for the first answer.",
};

const NO_ANSWER: Readonly<Record<Unreachable["reason"], string>> = {
  network: "the command centre could not reach its server.",
  timeout: "the API did not answer in time.",
  gateway: "the API is not running, or cannot be reached.",
};

function unanswered(failure: ApiFailure, subject: string): StatusView {
  switch (failure.kind) {
    case "unreachable":
      return {
        tone: "bad",
        label: "No answer",
        detail: `${subject}: ${NO_ANSWER[failure.reason]}`,
      };
    case "refused":
      if (failure.code === "SERVICE_UNAVAILABLE") {
        return {
          tone: "warning",
          label: "Restarting",
          detail: `${subject}: the API is shutting down or restarting.`,
          requestId: failure.requestId,
        };
      }
      return {
        tone: "bad",
        label: "Check failed",
        detail: `${subject}: the API answered with an error instead of a result.`,
        requestId: failure.requestId,
      };
    case "unexpected":
      return {
        tone: "bad",
        label: "Check failed",
        detail: `${subject}: the answer was not one the command centre understands.`,
      };
    case "aborted":
      return CHECKING;
  }
}

/** Is the API process running and answering? */
export function livenessView(probe: Probe<Liveness>): StatusView {
  const { result } = probe;
  if (result === undefined) {
    return CHECKING;
  }
  if (result.kind === "ok") {
    return {
      tone: "good",
      label: "Live",
      detail: "The API process is running and answering.",
    };
  }
  return unanswered(result, "Liveness is unknown");
}

const DATABASE_DEGRADED: Readonly<
  Record<Extract<DatabaseReadiness, { status: "degraded" }>["reason"], string>
> = {
  "unsupported-version": "The database server's version is not a supported one.",
  "migrations-pending": "Migrations are waiting to be applied.",
  "migrations-diverged": "The applied migrations do not match this version of the API.",
};

const DATABASE_UNAVAILABLE: Readonly<
  Record<Extract<DatabaseReadiness, { status: "unavailable" }>["reason"], string>
> = {
  unreachable: "The API cannot reach the database.",
  timeout: "The database did not answer the API in time.",
};

function databaseCheck(database: DatabaseReadiness): CheckView {
  const name = "Database";
  switch (database.status) {
    case "ok":
      return {
        name,
        tone: "good",
        label: "OK",
        detail: "Reachable, on a supported version, with every migration applied.",
      };
    case "degraded":
      return {
        name,
        tone: "warning",
        label: "Degraded",
        detail: DATABASE_DEGRADED[database.reason],
      };
    case "unavailable":
      return {
        name,
        tone: "bad",
        label: "Unavailable",
        detail: DATABASE_UNAVAILABLE[database.reason],
      };
  }
}

/** Can the API serve requests? */
export function readinessView(probe: Probe<Readiness>): ReadinessView {
  const { result } = probe;
  if (result === undefined) {
    return { ...CHECKING, checks: [] };
  }
  if (result.kind !== "ok") {
    return { ...unanswered(result, "Readiness is unknown"), checks: [] };
  }
  const checks = [databaseCheck(result.data.checks.database)];
  switch (result.data.status) {
    case "ready":
      return {
        tone: "good",
        label: "Ready",
        detail: "The API can serve requests.",
        checks,
      };
    case "degraded":
      return {
        tone: "warning",
        label: "Degraded",
        detail: "The API is answering, but something it depends on needs attention.",
        checks,
      };
    case "unavailable":
      return {
        tone: "bad",
        label: "Not ready",
        detail: "The API is running, but cannot serve requests.",
        checks,
      };
  }
}
