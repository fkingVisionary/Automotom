import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startStack, type Stack, type Visit } from "./support/stack.js";

// What the sign-in page gives away. Someone who does not have the password
// must learn nothing from it: not whether an address has an account, not
// whether an account is disabled, and not why a session ended. The API
// answers these cases identically (P0-006); these tests check that the page
// adds nothing to that, in a real browser against the real API.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

const SESSION_ROUTES = /\/api\/v1\/auth\/(login|session)$/;

/** Everything a person can read on the page, on one line (what is typed into a field is not part of it). */
function visibleText(page: Page): Promise<string> {
  return page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").trim());
}

async function setAccountStatus(status: "active" | "disabled"): Promise<void> {
  await stack.database.query("update users set status = $1 where email = $2", [
    status,
    stack.supervisor.email,
  ]);
}

interface Refusal {
  readonly status: number;
  /** The API's answer without its request id, which differs for every request. */
  readonly answer: unknown;
  readonly headers: readonly string[];
  readonly notice: string;
  readonly page: string;
}

/** Tries to sign in, expecting to be refused, and returns everything that could tell cases apart. */
async function refusedSignIn(email: string, password: string): Promise<Refusal> {
  const visit = await stack.visit();
  try {
    const { page } = visit;
    await page.goto("/");
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    // The API's answer, read on its way to the page.
    const answers: { status: number; headers: string[]; body: { requestId?: string } }[] = [];
    await page.route("**/api/v1/auth/login", async (route) => {
      const response = await route.fetch();
      answers.push({
        status: response.status(),
        headers: Object.keys(response.headers()),
        body: (await response.json()) as { requestId?: string },
      });
      await route.fulfill({ response });
    });
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    const alert = page.getByRole("alert");
    await alert.waitFor();
    expect(answers).toHaveLength(1);
    const [answer = { status: 0, headers: [], body: {} }] = answers;
    delete answer.body.requestId;

    const text = await visibleText(page);
    // The page never repeats the address that was typed, in any case.
    expect(text).not.toContain(email);
    expect(visit.observed.errors).toEqual([]);
    expect(visit.appConsole()).toEqual([]);
    return {
      status: answer.status,
      answer: answer.body,
      headers: answer.headers.sort(),
      notice: (await alert.innerText()).replace(/\s+/g, " ").trim(),
      page: text,
    };
  } finally {
    await visit.close();
  }
}

async function signIn(visit: Visit): Promise<void> {
  const { page } = visit;
  await page.goto("/");
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await page.getByLabel("Email address").fill(stack.supervisor.email);
  await page.getByLabel("Password").fill(stack.supervisor.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
}

describe("a refused sign-in", () => {
  it("looks the same for an address without an account, a wrong password and a disabled account", async () => {
    const unknownAddress = await refusedSignIn("nobody@example.test", "not-the-password-1");
    const wrongPassword = await refusedSignIn(stack.supervisor.email, "not-the-password-2");
    await setAccountStatus("disabled");
    let disabledAccount: Refusal;
    try {
      // The right password, for an account that may not sign in.
      disabledAccount = await refusedSignIn(stack.supervisor.email, stack.supervisor.password);
    } finally {
      await setAccountStatus("active");
    }

    expect(unknownAddress.status).toBe(401);
    expect(unknownAddress.answer).toMatchObject({ error: { code: "INVALID_CREDENTIALS" } });
    expect(unknownAddress.notice).toBe(
      "The email address or password is incorrect. Check both and try again.",
    );
    // Nothing distinguishes the three: not the API's answer, and not one word on the page.
    expect(wrongPassword).toStrictEqual(unknownAddress);
    expect(disabledAccount).toStrictEqual(unknownAddress);
    expect(unknownAddress.page).not.toMatch(/disabled|no account|not exist|unknown|locked/i);
  });
});

describe("a session that the API has ended", () => {
  /**
   * Signs in, lets the page reach the point where it offers to extend the
   * session, ends the session on the server in the given way, and asks the
   * page to extend it. Returns what the page then says.
   */
  async function endedBy(end: () => Promise<void>): Promise<string> {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      await page.clock.install();
      await signIn(visit);
      await page.clock.fastForward("28:30");
      const extend = page.getByRole("button", { name: "Stay signed in" });
      await extend.waitFor();

      await end();
      const refused = page.waitForResponse(
        (response) => SESSION_ROUTES.test(response.url()) && response.status() === 401,
      );
      await extend.click();
      await refused;
      await page.getByRole("heading", { name: "Sign in" }).waitFor();

      expect(visit.observed.errors).toEqual([]);
      expect(visit.appConsole()).toEqual([]);
      return await visibleText(page);
    } finally {
      await visit.close();
    }
  }

  it("is reported in the same words whether it expired, was revoked or the account was disabled", async () => {
    const expired = await endedBy(async () => {
      await stack.database.query(
        "update sessions set last_seen_at = now() - interval '2 hours' where revoked_at is null",
      );
    });
    const revoked = await endedBy(async () => {
      await stack.database.query(
        "update sessions set revoked_at = now(), revocation_reason = 'signed-out' where revoked_at is null",
      );
    });
    let disabled: string;
    try {
      disabled = await endedBy(() => setAccountStatus("disabled"));
    } finally {
      await setAccountStatus("active");
    }

    expect(expired).toContain("Your session has ended. Sign in again to continue.");
    expect(revoked).toBe(expired);
    expect(disabled).toBe(expired);
    // Neither who was signed in nor why it ended is on the page.
    expect(expired).not.toContain(stack.supervisor.email);
    expect(expired).not.toContain(stack.supervisor.displayName);
    expect(expired).not.toMatch(/disabled|revoked|expired|idle|timed out/i);
  }, 90_000);
});
