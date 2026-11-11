import type { Page } from "playwright";
import { expect } from "vitest";

import type { Stack, Visit } from "./stack.js";

// What the end-to-end tests do and check again and again.

/** Opens the app and signs in as the supervisor, by the form. */
export async function signIn(visit: Visit, stack: Stack, page: Page = visit.page): Promise<void> {
  await page.goto("/");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await page.getByLabel("Email address").fill(stack.supervisor.email);
  await page.getByLabel("Password").fill(stack.supervisor.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
}

/** The requests that use the session (everything under /api/v1/auth/), as "METHOD /path". */
export function authRequests(visit: Visit): string[] {
  return visit.apiRequests().filter((request) => request.includes("/api/v1/auth/"));
}

/** No uncaught error, no policy violation, and nothing written to the console by the app. */
export function expectClean(visit: Visit): void {
  expect(visit.observed.errors).toEqual([]);
  expect(visit.observed.violations).toEqual([]);
  expect(visit.appConsole()).toEqual([]);
}

export interface SessionRow {
  readonly revoked: boolean;
  readonly reason: string | null;
  /** When the session was last used, as the database has it. */
  readonly lastSeenAt: string;
}

/** The sessions in the database, oldest first. */
export function sessionRows(stack: Stack): Promise<SessionRow[]> {
  return stack.database.query<{ revoked: boolean; reason: string | null; lastSeenAt: string }>(
    `select revoked_at is not null as revoked, revocation_reason as reason,
            last_seen_at::text as "lastSeenAt"
       from sessions order by created_at`,
  );
}

/** Ends every live session on the server, as its idle limit would. Nothing tells the browser. */
export async function expireSessions(stack: Stack): Promise<void> {
  await stack.database.query(
    "update sessions set last_seen_at = now() - interval '2 hours' where revoked_at is null",
  );
}

/**
 * The CSRF token of the browser's session, asked of the API with the
 * browser's own cookie. Tests need it to check that it appears nowhere. The
 * request is the test's, not the page's, so it is not among the page's requests.
 */
export async function csrfTokenOf(visit: Visit): Promise<string> {
  const sessionToken = await visit.sessionToken();
  const response = await visit.context.request.get("/api/v1/auth/session", {
    // Given by hand: outside a browser, a Secure cookie is not sent over http, even to this machine.
    headers: { cookie: `__Host-ecosystem-session=${sessionToken ?? ""}` },
  });
  const body = (await response.json()) as { data?: { csrfToken?: string } };
  const token = body.data?.csrfToken;
  if (response.status() !== 200 || token === undefined) {
    throw new Error("The browser has no session to read the CSRF token of.");
  }
  return token;
}
