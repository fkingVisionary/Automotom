import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { authRequests, expectClean } from "./support/actions.js";
import { startStack, type Stack } from "./support/stack.js";

// Sign-in throttling as the supervisor meets it, against the real API (five
// failed attempts per account and client in fifteen minutes). The file has
// its own stack, because it locks the account out.

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 120_000);

afterAll(async () => {
  await stack.dispose();
});

const LOGIN = "POST /api/v1/auth/login";

describe("too many sign-in attempts", () => {
  it("close the form until the time the API gave, even for the right password, and nothing is sent meanwhile", async () => {
    const visit = await stack.visit();
    try {
      const { page } = visit;
      // The API's answers, read on their way to the page.
      const answers: { status: number; retryAfter: string | undefined }[] = [];
      await page.route("**/api/v1/auth/login", async (route) => {
        const response = await route.fetch();
        answers.push({ status: response.status(), retryAfter: response.headers()["retry-after"] });
        await route.fulfill({ response });
      });
      await page.clock.install();
      await page.goto("/");
      await page.getByRole("heading", { name: "Sign in" }).waitFor();
      const attempt = async (password: string): Promise<void> => {
        await page.getByLabel("Email address").fill(stack.supervisor.email);
        await page.getByLabel("Password").fill(password);
        await page.getByRole("button", { name: "Sign in" }).click();
      };

      for (let count = 1; count <= 5; count += 1) {
        await attempt(`wrong-password-number-${String(count)}`);
        await page.getByText("The email address or password is incorrect.").waitFor();
        await expect.poll(() => answers.length).toBe(count);
      }
      expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401, 401]);

      // The sixth attempt is refused, although the password is the right one.
      await attempt(stack.supervisor.password);
      const notice = page.getByRole("alert");
      await page.getByText("Too many sign-in attempts.").waitFor();
      expect(answers[5]?.status).toBe(429);
      const retryAfter = Number(answers[5]?.retryAfter);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(15 * 60);
      expect(await notice.innerText()).toMatch(/You can try again at \d{2}:\d{2}\./);
      expect(await page.getByRole("heading", { name: "Overview" }).count()).toBe(0);

      // The form is closed: the button says so, and neither a click nor Enter sends anything.
      const button = page.getByRole("button", { name: "Sign in" });
      expect(await button.getAttribute("aria-disabled")).toBe("true");
      const sent = authRequests(visit).filter((request) => request === LOGIN).length;
      expect(sent).toBe(6);
      await page.getByLabel("Password").fill(stack.supervisor.password);
      // Forced: the button is marked unavailable, which a person can still click.
      await button.click({ force: true });
      await page.getByLabel("Password").press("Enter");
      await page.waitForTimeout(300);
      expect(authRequests(visit).filter((request) => request === LOGIN)).toHaveLength(6);

      // When the time the API gave has come, the form opens again, without the page having asked.
      const before = authRequests(visit).length;
      await page.clock.fastForward((retryAfter + 5) * 1000);
      await notice.waitFor({ state: "detached" });
      expect(await button.getAttribute("aria-disabled")).toBeNull();
      expect(authRequests(visit)).toHaveLength(before);

      // None of what was typed is in the API's logs.
      const logs = stack.api.logs().join("\n");
      expect(logs).not.toContain("wrong-password-number");
      expect(logs).not.toContain(stack.supervisor.password);
      expect(logs).not.toContain(stack.supervisor.email);
      expectClean(visit);
    } finally {
      await visit.close();
    }
  }, 90_000);
});
