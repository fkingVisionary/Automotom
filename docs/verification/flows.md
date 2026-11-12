# The documented flows, in Chromium

`flows.sh` runs the command centre in the two ways the READMEs describe, with the documented commands and a real PostgreSQL, and drives each in Chromium with `walk-through.mjs`. `accessibility.mjs` then measures, in the production build, what can be measured of how the pages look.

See [README.md](README.md) for how to copy the scripts out and run them, and for what `flows.sh` does to the checkout it is given.

## `flows.sh`

```bash
#!/usr/bin/env bash
# The documented ways of running the command centre, checked by hand in
# Chromium:
#   flows.sh <checkout>
#
# In the given checkout, which must be installed (`pnpm install`), it does
# what the READMEs say: a throwaway PostgreSQL 16 cluster, .env copied from
# .env.example, `pnpm db:migrate` and `pnpm auth:create-supervisor`. Then
#   (1) `pnpm dev` and `pnpm dev:command-centre`,
#   (2) `pnpm build`, the built API and `vite preview`,
# each driven in Chromium by walk-through.mjs, and
#   (3) accessibility.mjs on the production build.
# STAGES chooses the parts ("dev prod a11y" by default). It exits 1 if a
# check fails.
#
# It writes and removes .env in the checkout, stops that checkout's API and
# Vite processes, and listens on ports 3000, 5173 and PG_PORT (25447). Run it
# in a clone made for it, never in a checkout that someone is working in.
#
# It needs PostgreSQL 16 (`pg_config` on the PATH), curl, and Chromium for
# Playwright. As root, PostgreSQL runs as the `postgres` user.
set -euo pipefail

REPO="$(cd "${1:?usage: flows.sh <checkout>}" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
if [[ -e "$REPO/.env" ]]; then
  echo "$REPO/.env exists. This script writes and removes .env: run it in a clone made for it." >&2
  exit 2
fi

BIN="$(pg_config --bindir)"
PORT="${PG_PORT:-25447}"
WORK="$(mktemp -d)"
# PostgreSQL refuses to run as root.
as_postgres() { if [[ "$(id -u)" == 0 ]]; then runuser -u postgres -- "$@"; else "$@"; fi; }
if [[ "$(id -u)" == 0 ]]; then chown postgres "$WORK"; fi
# The supervisor's password, made for this run. It is never printed.
PASSWORD="flows-$(head -c 18 /dev/urandom | base64 | tr '+/' '-_')"
EMAIL="ada@example.test"
PIDS=()
# Which parts to run: dev (the development servers), prod (the production build), a11y (measured accessibility).
STAGES=" ${STAGES:-dev prod a11y} "

stop_servers() {
  for pid in "${PIDS[@]}"; do pkill -TERM -P "$pid" 2>/dev/null || true; kill -TERM "$pid" 2>/dev/null || true; done
  PIDS=()
  sleep 1
  pkill -f "$REPO/node_modules/.*vite" 2>/dev/null || true
  pkill -f "$REPO/apps/api" 2>/dev/null || true
}
cleanup() {
  stop_servers
  as_postgres "$BIN/pg_ctl" --pgdata "$WORK/data" --mode fast --wait --silent stop 2>/dev/null || true
  rm -f -- "$REPO/.env"
  rm -rf -- "$WORK"
}
trap cleanup EXIT

as_postgres "$BIN/initdb" --pgdata "$WORK/data" --username postgres --auth trust --encoding UTF8 --locale C.UTF-8 --no-instructions >/dev/null
as_postgres "$BIN/pg_ctl" --pgdata "$WORK/data" --log "$WORK/server.log" \
  --options "-c listen_addresses=127.0.0.1 -c port=$PORT -c unix_socket_directories=$WORK" --wait --silent start
as_postgres "$BIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -qc "create database ecosystem"

cd "$REPO"
# .env as the README says: copied from .env.example, with the database and the allowed origin set.
sed -e "s|^DATABASE_URL=.*|DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/ecosystem|" \
    -e "s|^API_ALLOWED_ORIGINS=.*|API_ALLOWED_ORIGINS=http://127.0.0.1:5173|" .env.example > .env

echo "== migrate, create supervisor"
pnpm --silent db:migrate | tail -1
printf '%s\n' "$PASSWORD" | pnpm --silent auth:create-supervisor --email "$EMAIL" --name "Ada Supervisor" | tail -1

wait_for() { for _ in $(seq 1 100); do curl -fs -o /dev/null "$1" && return 0; sleep 0.2; done; echo "not reachable: $1"; return 1; }

touch "$WORK/api-dev.log"
if [[ "$STAGES" == *" dev "* ]]; then
  echo "== (1) development: pnpm dev + pnpm dev:command-centre"
  pnpm --silent dev >"$WORK/api-dev.log" 2>&1 & PIDS+=($!)
  pnpm --silent dev:command-centre >"$WORK/web-dev.log" 2>&1 & PIDS+=($!)
  wait_for http://127.0.0.1:3000/api/v1/health/live
  wait_for http://127.0.0.1:5173/
  grep -E "Local|Network" "$WORK/web-dev.log" | sed 's/\x1b\[[0-9;]*m//g' || true
  REPO="$REPO" PASSWORD="$PASSWORD" node "$HERE/walk-through.mjs" development
  stop_servers
  sleep 1
fi

echo "== (2) production build: built API + vite preview"
pnpm --silent build >/dev/null
(set -a; . ./.env; set +a; NODE_ENV=production exec node apps/api/dist/main.js >"$WORK/api.log" 2>"$WORK/api.err") & API_PID=$!; PIDS+=("$API_PID")
pnpm --silent --filter @ecosystem/command-centre run preview >"$WORK/web.log" 2>&1 & PIDS+=($!)
wait_for http://127.0.0.1:3000/api/v1/health/live
wait_for http://127.0.0.1:5173/
echo "-- response headers of /"
curl -s -D - -o /dev/null http://127.0.0.1:5173/ | grep -i -E "content-security|referrer|x-frame|x-content|cross-origin|permissions" | tr -d '\r'
echo "-- unknown path: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5173/agents/1)"
if [[ "$STAGES" == *" prod "* ]]; then
  REPO="$REPO" PASSWORD="$PASSWORD" API_PID="$API_PID" PG_BIN="$BIN" PG_PORT="$PORT" node "$HERE/walk-through.mjs" production
fi
if [[ "$STAGES" == *" a11y "* ]]; then
  echo "== accessibility, measured in the production build"
  REPO="$REPO" PASSWORD="$PASSWORD" TREES="${TREES:-}" node "$HERE/accessibility.mjs"
fi

echo "== API log: secrets"
# The password, the address it belongs to, and the wrong password that walk-through.mjs tries.
for secret in "$PASSWORD" "$EMAIL" "not-the-password-of-ada"; do
  if grep -qF -- "$secret" "$WORK/api.log" "$WORK/api.err" "$WORK/api-dev.log"; then echo "LEAK: a secret is in the API logs"; exit 1; fi
done
echo "neither password nor the email address is in the API logs ($(wc -l <"$WORK/api.log") lines from the built API, $(wc -l <"$WORK/api-dev.log") from pnpm dev)"
echo "== finished"
```

## `walk-through.mjs`

```js
// Drives the running command centre at http://127.0.0.1:5173 in Chromium, as
// flows.sh starts it:
//   REPO=<checkout> PASSWORD=<the supervisor's password> node walk-through.mjs development|production
// It prints one line for each check and exits 1 if a check fails.
//
// In production mode (the real `pnpm build` output behind `vite preview`, the
// built API) it also makes the database refuse connections and freezes the
// API process, to see the page through an outage and a sign-out that cannot
// be confirmed. For that it needs API_PID, PG_BIN and PG_PORT.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const mode = process.argv[2];
const { REPO, PASSWORD: password } = process.env;
if (!REPO || !password || (mode !== "development" && mode !== "production")) {
  console.error(
    "usage: REPO=<checkout> PASSWORD=<password> node walk-through.mjs development|production",
  );
  process.exit(2);
}
// Playwright comes from the checkout under test.
const require = createRequire(`${REPO}/apps/command-centre/package.json`);
const { chromium } = require("playwright");

const ORIGIN = "http://127.0.0.1:5173";
const EMAIL = "ada@example.test";
const browser = await chromium.launch();
const log = [];
const failures = [];
const check = (name, ok, detail = "") => {
  log.push(`${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `: ${detail}`}`);
  if (!ok) failures.push(name);
};

/** A browser profile of its own, with everything the page does recorded. */
async function open({ clock = false } = {}) {
  const context = await browser.newContext({ locale: "en-GB", timezoneId: "UTC" });
  const seen = { violations: [], console: [], errors: [], auth: [] };
  await context.exposeBinding("reportViolation", (_source, violation) =>
    seen.violations.push(violation),
  );
  await context.addInitScript(() => {
    addEventListener("securitypolicyviolation", (event) => {
      globalThis.reportViolation(`${event.violatedDirective} ${event.blockedURI} ${event.sample}`);
    });
  });
  const page = await context.newPage();
  page.on("console", (message) => seen.console.push(`${message.type()}: ${message.text()}`));
  page.on("pageerror", (error) => seen.errors.push(error.message));
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/v1/auth/")) seen.auth.push(`${request.method()} ${pathname}`);
  });
  if (clock) await page.clock.install();
  return { context, page, seen };
}

const developmentNoise = (entry) =>
  mode === "development" && (/\[vite\]/.test(entry) || /React DevTools/.test(entry));
/** What the app itself wrote to the console (the browser's own notes about failed requests are not the app's). */
const appConsole = (seen) =>
  seen.console.filter(
    (entry) => !entry.startsWith("error: Failed to load resource:") && !developmentNoise(entry),
  );

async function signIn(page) {
  await page.goto(`${ORIGIN}/`);
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
}

const focused = (page) =>
  page.evaluate(
    () =>
      `${document.activeElement?.tagName} ${(document.activeElement?.textContent ?? "").trim()}`,
  );

// PostgreSQL's tools run as the postgres user when this runs as root, as in flows.sh.
const psql = [
  `${process.env.PG_BIN}/psql`,
  "-h",
  "127.0.0.1",
  "-p",
  process.env.PG_PORT,
  "-U",
  "postgres",
  "-qAtc",
];
const sql = (statement) => {
  const [command, ...args] =
    process.getuid?.() === 0 ? ["runuser", "-u", "postgres", "--", ...psql] : psql;
  return execFileSync(command, [...args, statement], { encoding: "utf8" });
};

try {
  // ---------------------------------------------------------------- the documented flow
  const { context, page, seen } = await open();
  const response = await page.goto(`${ORIGIN}/`);
  const policy = response.headers()["content-security-policy"];
  check("page loads", response.status() === 200);
  if (mode === "production") {
    check(
      "Content-Security-Policy header is sent",
      policy !== undefined &&
        policy.includes("default-src 'none'") &&
        policy.includes("require-trusted-types-for 'script'"),
      policy,
    );
    check(
      "the policy is also built into the page",
      (await response.text()).includes('http-equiv="Content-Security-Policy"'),
    );
    check("the bundle is a production build", !(await response.text()).includes("/@vite/client"));
  } else {
    check(
      "development server: no policy header (Vite's client injects styles), by design",
      policy === undefined,
    );
  }

  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  check(
    "without a session: one read of the session, and nothing of the shell in the page",
    seen.auth.join() === "GET /api/v1/auth/session" &&
      (await page.locator("nav, .identity, .dashboard").count()) === 0,
  );
  check("the sign-in heading has the keyboard focus", (await focused(page)) === "H1 Sign in");
  // Keyboard only.
  await page.keyboard.press("Tab");
  check(
    "Tab reaches the email address first",
    (await page.evaluate(() => document.activeElement?.id)) === "sign-in-email",
  );
  await page.keyboard.type(EMAIL);
  await page.keyboard.press("Tab");
  await page.keyboard.type(password);
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.getByText("Ready", { exact: true }).first().waitFor();
  check(
    "signed in with the keyboard",
    (await page.locator(".identity__name").textContent()) === "Ada Supervisor",
  );
  check("the new screen's heading has the keyboard focus", (await focused(page)) === "H1 Overview");
  check(
    "sign-in sent a login and then read the session back",
    seen.auth.slice(1).join() === "POST /api/v1/auth/login,GET /api/v1/auth/session",
  );
  const rows = await page.evaluate(() =>
    Object.fromEntries(
      Array.from(document.querySelectorAll(".status-row"), (row) => [
        row.querySelector("dt")?.firstChild?.textContent ?? "",
        row.querySelector(".badge")?.textContent ?? "",
      ]),
    ),
  );
  check(
    "API liveness and readiness are shown separately",
    rows["API liveness"] === "Live" && rows["API readiness"] === "Ready" && rows.Database === "OK",
    JSON.stringify(rows),
  );

  const cookies = await context.cookies();
  const session = cookies.find((cookie) => cookie.name === "__Host-ecosystem-session");
  check(
    "session cookie is HttpOnly, Secure, SameSite=Strict, Path=/",
    session !== undefined &&
      session.httpOnly &&
      session.secure &&
      session.sameSite === "Strict" &&
      session.path === "/",
  );
  check("scripts see no cookie", (await page.evaluate(() => document.cookie)) === "");
  check(
    "nothing in localStorage or sessionStorage",
    (await page.evaluate(() => localStorage.length + sessionStorage.length)) === 0,
  );
  check("the session token is not in the page", !(await page.content()).includes(session.value));

  // Keyboard: back to the skip link, which leads to the content; a busy button keeps the focus.
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("Shift+Tab");
  check(
    "the skip link is reachable by keyboard",
    (await focused(page)) === "BUTTON Skip to content",
  );
  await page.keyboard.press("Enter");
  check(
    "the skip link moves the focus to the content",
    (await page.evaluate(() => document.activeElement?.tagName)) === "MAIN",
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Check again" }).waitFor();
  check(
    '"Check again" keeps the keyboard focus while it checks',
    (await focused(page)) === "BUTTON Check again",
  );

  await page.reload();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  check("a reload keeps the session", true);
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("heading", { name: "Account" }).waitFor();
  await page.goto(`${ORIGIN}/#/nowhere`);
  await page.getByRole("heading", { name: "Page not found" }).waitFor();

  // CSRF: the page's own request without the session's token is refused, and changes nothing.
  const forged = await page.evaluate(async () => {
    const answer = await fetch("/api/v1/auth/logout", { method: "POST" });
    return `${answer.status} ${(await answer.json()).error?.code}`;
  });
  check(
    "a sign-out request without the CSRF token is refused",
    forged === "403 CSRF_REJECTED",
    forged,
  );
  await page.reload();
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
  check(
    "and the supervisor is still signed in",
    (await page.locator(".identity__name").count()) === 1,
  );

  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.getByText("You have signed out.").waitFor();
  const described = await page.evaluate(() => {
    const heading = document.querySelector("h1");
    return (
      document.getElementById(heading?.getAttribute("aria-describedby") ?? "")?.textContent ?? ""
    );
  });
  check(
    "signed out, and the reason is the description of the heading that has the focus",
    described.includes("You have signed out.") && (await focused(page)) === "H1 Sign in",
  );
  await page.reload();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  check(
    "after signing out, a reload shows the sign-in form",
    (await page.locator(".identity__name").count()) === 0,
  );
  await page.waitForTimeout(500);

  check(
    "nothing written to the console by the app",
    appConsole(seen).length === 0,
    JSON.stringify(appConsole(seen)),
  );
  check(
    "no secret in any console entry",
    !seen.console.some((entry) => entry.includes(password) || entry.includes(session.value)),
  );
  check("no uncaught error", seen.errors.length === 0, JSON.stringify(seen.errors));

  if (mode === "production") {
    check(
      "no Content-Security-Policy violation through the whole session",
      seen.violations.length === 0,
      JSON.stringify(seen.violations),
    );
    // The policy is enforced in this build: an injected script is refused.
    const attempts = await page.evaluate(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            const outcome = {};
            for (const [name, attempt] of Object.entries({
              eval: () => (0, eval)("1 + 1"),
              Function: () => new Function("return 1")(),
              innerHTML: () => {
                document.createElement("div").innerHTML = "<b>x</b>";
              },
              "inline script": () => {
                const script = document.createElement("script");
                script.textContent = "globalThis.injected = true";
                document.head.append(script);
              },
            })) {
              try {
                attempt();
                outcome[name] = "ran";
              } catch {
                outcome[name] = "refused";
              }
            }
            fetch("https://example.invalid/collect", { method: "POST", body: "x" }).then(
              () => resolve({ ...outcome, "fetch elsewhere": "sent" }),
              () => resolve({ ...outcome, "fetch elsewhere": "refused" }),
            );
          }, 0);
        }),
    );
    check(
      "the policy refuses eval, Function, innerHTML, inline script and requests elsewhere",
      Object.values(attempts).every((outcome) => outcome === "refused"),
      JSON.stringify(attempts),
    );
    await page.waitForTimeout(500);
    check(
      "those attempts were reported as violations",
      seen.violations.length >= 4,
      `${seen.violations.length} reports`,
    );
  }

  // The same server through another name is another origin: the API refuses it.
  const other = await context.newPage();
  await other.goto("http://localhost:5173/");
  await other.getByRole("heading", { name: "Sign in" }).waitFor();
  await other.getByLabel("Email address").fill(EMAIL);
  await other.getByLabel("Password").fill(password);
  await other.getByRole("button", { name: "Sign in" }).click();
  await other.getByText("The API does not accept sign-ins from this address.").waitFor();
  check("http://localhost:5173 (another origin): sign-in refused by the API", true);
  await context.close();

  if (mode === "production") {
    // ---------------------------------------------------------------- a wrong password, and expiry
    const timed = await open({ clock: true });
    await timed.page.goto(`${ORIGIN}/`);
    await timed.page.getByRole("heading", { name: "Sign in" }).waitFor();
    await timed.page.getByLabel("Email address").fill(EMAIL);
    await timed.page.getByLabel("Password").fill("not-the-password-of-ada");
    await timed.page.getByRole("button", { name: "Sign in" }).click();
    await timed.page.getByText("The email address or password is incorrect.").waitFor();
    check(
      "a wrong password is refused, with the one message for every refusal",
      (await timed.page.locator(".identity__name").count()) === 0,
    );
    await signIn(timed.page);

    await timed.page.clock.fastForward("28:30");
    const extend = timed.page.getByRole("button", { name: "Stay signed in" });
    await extend.waitFor();
    check(
      "the page warns before the session ends",
      (await timed.page.getByRole("alert").innerText()).includes("Your session ends at"),
    );
    const before = timed.seen.auth.length;
    await extend.click();
    await timed.page.getByRole("alert").waitFor({ state: "detached" });
    check(
      '"Stay signed in" reads the session once, and the warning goes',
      timed.seen.auth.slice(before).join() === "GET /api/v1/auth/session",
    );
    const idle = timed.seen.auth.length;
    await timed.page.clock.fastForward("31:00");
    await timed.page.getByText("Your session has expired.").waitFor();
    check(
      "left alone, the page locks at the deadline without sending anything that uses the session",
      timed.seen.auth.length === idle &&
        (await timed.page.locator("nav, .identity, .dashboard").count()) === 0,
    );
    check(
      "the sign-in heading has the focus after the lock",
      (await focused(timed.page)) === "H1 Sign in",
    );
    check(
      "expiry: nothing written to the console, no violation, no error",
      appConsole(timed.seen).length === 0 &&
        timed.seen.violations.length === 0 &&
        timed.seen.errors.length === 0,
    );
    await timed.context.close();

    // ---------------------------------------------------------------- an outage, and a sign-out that cannot be confirmed
    const outage = await open();
    await signIn(outage.page);
    await outage.page.getByText("Ready", { exact: true }).first().waitFor();
    const summary = () => outage.page.locator(".status-row .badge").allTextContents();
    sql("alter database ecosystem allow_connections false");
    sql("select pg_terminate_backend(pid) from pg_stat_activity where datname = 'ecosystem'");
    try {
      await outage.page.getByRole("button", { name: "Check again" }).click();
      await outage.page
        .locator(".status-row .badge", { hasText: "Not ready" })
        .waitFor({ timeout: 20_000 });
      check(
        "with the database away: live, not ready, database unavailable",
        (await summary()).join() === "Live,Not ready,Unavailable",
        (await summary()).join(),
      );
      check(
        "and nobody is signed out",
        (await outage.page.locator(".identity__name").count()) === 1,
      );
      await outage.page.reload();
      await outage.page
        .getByRole("heading", { name: "The command centre cannot check your session" })
        .waitFor();
      check(
        "a reload then says that the session cannot be checked: no form, no shell",
        (await outage.page.getByLabel("Password").count()) === 0 &&
          (await outage.page.locator("nav, .identity, .dashboard").count()) === 0,
      );
      // Asking again while the database is still away: one more read of the session, and the same screen.
      const asked = outage.seen.auth.length;
      await outage.page.getByRole("button", { name: "Try again" }).click();
      await outage.page.waitForResponse(
        (answer) => new URL(answer.url()).pathname === "/api/v1/auth/session",
      );
      await outage.page
        .getByRole("heading", { name: "The command centre cannot check your session" })
        .waitFor();
      await outage.page.waitForTimeout(1_000);
      check(
        '"Try again" during the outage reads the session once more, and the page still assumes nothing',
        outage.seen.auth.slice(asked).join() === "GET /api/v1/auth/session" &&
          (await outage.page.locator("nav, .identity, .dashboard").count()) === 0,
        outage.seen.auth.slice(asked).join(),
      );
    } finally {
      sql("alter database ecosystem allow_connections true");
    }
    const waited = Date.now();
    await outage.page.getByRole("heading", { name: "Overview" }).waitFor({ timeout: 60_000 });
    check(
      "when the database is back the page recovers by itself, still signed in",
      (await outage.page.locator(".identity__name").textContent()) === "Ada Supervisor",
      `after ${Math.round((Date.now() - waited) / 1000)} s`,
    );

    process.kill(Number(process.env.API_PID), "SIGSTOP");
    try {
      await outage.page.getByRole("button", { name: "Sign out" }).first().click();
      await outage.page
        .getByRole("heading", { name: "Sign-out is not confirmed" })
        .waitFor({ timeout: 40_000 });
      check(
        "a sign-out that the API does not answer is not shown as done, and the shell is gone",
        (await outage.page.getByText("You have signed out.").count()) === 0 &&
          (await outage.page.locator("nav, .identity, .dashboard").count()) === 0,
      );
    } finally {
      process.kill(Number(process.env.API_PID), "SIGCONT");
    }
    await outage.page.getByRole("button", { name: "Try signing out again" }).click();
    await outage.page.getByText("You have signed out.").waitFor({ timeout: 40_000 });
    check("trying again, once the API answers, signs out", true);
    await outage.page.reload();
    await outage.page.getByRole("heading", { name: "Sign in" }).waitFor();
    check(
      "and the session is gone: a reload shows the sign-in form",
      (await outage.page.locator(".identity__name").count()) === 0,
    );
    check(
      "outage: nothing written to the console by the app, no violation, no error",
      appConsole(outage.seen).length === 0 &&
        outage.seen.violations.length === 0 &&
        outage.seen.errors.length === 0,
      JSON.stringify([appConsole(outage.seen), outage.seen.errors]),
    );
    await outage.context.close();
  }
} catch (error) {
  check("the walk-through completed", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  console.log(log.map((line) => `-- ${line}`).join("\n"));
}
process.exit(failures.length === 0 ? 0 : 1);
```

## `accessibility.mjs`

```js
// Measures what can be measured of the command centre's accessibility, in
// Chromium, against the running production build at http://127.0.0.1:5173:
//   REPO=<checkout> PASSWORD=<the supervisor's password> node accessibility.mjs
// It prints one line for each check and exits 1 if a check fails. With
// TREES=<file> it also writes out the tree that Chromium hands to assistive
// technology, for every screen.
//
// For every screen, in the light and the dark colour scheme:
//   - the contrast of every piece of visible text against its background
//     (WCAG 2.1 SC 1.4.3, level AA: 4.5:1, or 3:1 for large text);
//   - the contrast of the boundary of each text field and of the focus ring
//     against what is next to it (SC 1.4.11: 3:1);
//   - the size of each control (WCAG 2.2 SC 2.5.8: at least 24 by 24 CSS px);
//   - no sideways scrolling at a width of 320 CSS px (SC 1.4.10);
// and once per screen the tree that Chromium hands to assistive technology.
//
// It is not a screen reader, and it does not judge wording.
import { createRequire } from "node:module";

const { REPO, PASSWORD: password, TREES } = process.env;
if (!REPO || !password) {
  console.error("usage: REPO=<checkout> PASSWORD=<password> [TREES=<file>] node accessibility.mjs");
  process.exit(2);
}
// Playwright comes from the checkout under test.
const require = createRequire(`${REPO}/apps/command-centre/package.json`);
const { chromium } = require("playwright");

const ORIGIN = "http://127.0.0.1:5173";
const EMAIL = "ada@example.test";
const browser = await chromium.launch();
const lines = [];
const failures = [];
const check = (name, ok, detail = "") => {
  lines.push(`-- ${ok ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `: ${detail}`}`);
  if (!ok) failures.push(name);
};

/** Runs in the page. */
function measure() {
  const parse = (value) => {
    const match = /^rgba?\(([^)]+)\)$/.exec(value);
    if (match === null) return undefined;
    const parts = match[1]
      .split(/[\s,/]+/)
      .filter((part) => part !== "")
      .map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
  };
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ({ r, g, b }) =>
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const ratio = (one, other) => {
    const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  };
  /** The colour behind an element: the first opaque background on the way up. */
  const behind = (element) => {
    for (let current = element; current !== null; current = current.parentElement) {
      const style = getComputedStyle(current);
      if (style.backgroundImage !== "none")
        return { unknown: `background image on ${current.tagName}` };
      const colour = parse(style.backgroundColor);
      if (colour === undefined) return { unknown: style.backgroundColor };
      if (colour.a === 1) return colour;
      if (colour.a !== 0) return { unknown: `translucent ${style.backgroundColor}` };
    }
    return { unknown: "no opaque background up to the root" };
  };
  /** Every opacity on the way up, multiplied. */
  const opacity = (element) => {
    let total = 1;
    for (let current = element; current !== null; current = current.parentElement) {
      total *= Number(getComputedStyle(current).opacity);
    }
    return total;
  };
  const blend = (over, under, alpha) => ({
    r: over.r * alpha + under.r * (1 - alpha),
    g: over.g * alpha + under.g * (1 - alpha),
    b: over.b * alpha + under.b * (1 - alpha),
    a: 1,
  });
  const label = (element) =>
    `${element.tagName.toLowerCase()}${element.className === "" ? "" : `.${String(element.className).split(/\s+/).join(".")}`} "${(element.textContent ?? "").trim().slice(0, 40)}"`;
  const visible = (element) => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    if (element.closest(".visually-hidden") !== null) return false;
    const box = element.getBoundingClientRect();
    // What waits off the screen (the skip link, until it has the focus) is not painted.
    return box.width > 0 && box.height > 0 && box.right > 0;
  };

  const text = [];
  const unknown = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.textContent ?? "").trim() === "") continue;
    const element = node.parentElement;
    if (element === null || seen.has(element) || !visible(element)) continue;
    seen.add(element);
    const style = getComputedStyle(element);
    const colour = parse(style.color);
    const background = behind(element);
    if (colour === undefined || "unknown" in background) {
      unknown.push(`${label(element)}: ${colour === undefined ? style.color : background.unknown}`);
      continue;
    }
    // A control that is marked as unavailable is drawn fainter on purpose; it is measured, and listed apart.
    const inactive = element.closest('[aria-disabled="true"], :disabled') !== null;
    const alpha = colour.a * opacity(element);
    const drawn = alpha === 1 ? colour : blend(colour, background, alpha);
    const size = Number.parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    text.push({
      what: label(element),
      ratio: ratio(drawn, background),
      needed: large ? 3 : 4.5,
      inactive,
    });
  }

  // Text fields: the typed text, and the boundary of the field against what surrounds it.
  const fields = [];
  for (const input of document.querySelectorAll("input, select, textarea")) {
    if (!visible(input)) continue;
    const style = getComputedStyle(input);
    const fill = behind(input);
    const around =
      input.parentElement === null ? { unknown: "no parent" } : behind(input.parentElement);
    const border = parse(style.borderTopColor);
    const typed = parse(style.color);
    if ("unknown" in fill || "unknown" in around || border === undefined || typed === undefined) {
      unknown.push(`${label(input)}: field colours`);
      continue;
    }
    fields.push({
      what: `input#${input.id}`,
      text: ratio(typed, fill),
      // The boundary can be seen if the border or the fill stands out from the surroundings.
      boundary: Math.max(
        Number.parseFloat(style.borderTopWidth) > 0 ? ratio(border, around) : 1,
        ratio(fill, around),
      ),
    });
  }

  // Controls: their size. A control smaller than 24 by 24 CSS px passes if a circle of 24 px across,
  // centred on it, touches no other control and no other such circle (SC 2.5.8, "spacing").
  const controls = Array.from(
    document.querySelectorAll("a[href], button, input, select, textarea, [tabindex='0']"),
  )
    .filter((control) => visible(control))
    .map((control) => {
      const box = control.getBoundingClientRect();
      return {
        control,
        box,
        small: box.width < 24 || box.height < 24,
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      };
    });
  const circleMeetsBox = (one, box) => {
    const dx = Math.max(box.left - one.x, 0, one.x - box.right);
    const dy = Math.max(box.top - one.y, 0, one.y - box.bottom);
    return Math.hypot(dx, dy) < 12;
  };
  const targets = controls.map((one) => ({
    what: label(one.control),
    width: Math.round(one.box.width * 10) / 10,
    height: Math.round(one.box.height * 10) / 10,
    small: one.small,
    crowded:
      one.small &&
      controls.some(
        (other) =>
          other !== one &&
          (other.small
            ? Math.hypot(other.x - one.x, other.y - one.y) < 24
            : circleMeetsBox(one, other.box)),
      ),
  }));

  return {
    text,
    unknown,
    fields,
    targets,
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    language: document.documentElement.lang,
    title: document.title,
    headings: Array.from(document.querySelectorAll("h1"), (heading) =>
      (heading.textContent ?? "").trim(),
    ),
    landmarks: Array.from(
      document.querySelectorAll("main, nav, header, [role=banner], [role=navigation]"),
      (element) => element.tagName.toLowerCase(),
    ),
  };
}

/** Runs in the page: the focus ring of the element that has the focus, against what is behind it. */
function focusRing() {
  const parse = (value) => {
    const match = /^rgba?\(([^)]+)\)$/.exec(value);
    if (match === null) return undefined;
    const parts = match[1]
      .split(/[\s,/]+/)
      .filter((part) => part !== "")
      .map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
  };
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ({ r, g, b }) =>
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const element = document.activeElement;
  if (element === null || element === document.body) return { left: true };
  const key = Array.from(document.querySelectorAll("*")).indexOf(element);
  const style = getComputedStyle(element);
  const ring = parse(style.outlineColor);
  const what = `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}"`;
  // The ring is drawn outside the element (outline-offset). What is painted there is not always
  // the parent's background: an element can lie over something else, as the skip link does.
  // So the colour is read where the ring is, in the middle of each side that is on the screen.
  const box = element.getBoundingClientRect();
  const out = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth) / 2;
  const points = [
    [box.left - out, box.top + box.height / 2],
    [box.right + out, box.top + box.height / 2],
    [box.left + box.width / 2, box.top - out],
    [box.left + box.width / 2, box.bottom + out],
  ].filter(([x, y]) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight);
  const behind = ([x, y]) => {
    // From the top of what is painted at this point down to the first opaque colour.
    for (const under of document.elementsFromPoint(x, y)) {
      if (under === element || element.contains(under)) continue;
      const painted = getComputedStyle(under);
      if (painted.backgroundImage !== "none") return undefined;
      const colour = parse(painted.backgroundColor);
      if (colour === undefined) return undefined;
      if (colour.a === 1) return colour;
      if (colour.a !== 0) return undefined;
    }
    return undefined;
  };
  const backgrounds = points.map(behind);
  if (ring === undefined || backgrounds.length === 0 || backgrounds.includes(undefined))
    return { key, what, style: style.outlineStyle, width: 0, ratio: 0 };
  // The side where the ring stands out least decides.
  const ratios = backgrounds.map((background) => {
    const [high, low] = [luminance(ring), luminance(background)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05);
  });
  return {
    key,
    what,
    style: style.outlineStyle,
    width: Number.parseFloat(style.outlineWidth),
    ratio: Math.min(...ratios),
  };
}

/**
 * Waits for every colour that is fading from one value to another, so that a fade
 * is measured where it ends. Changing the colour scheme starts such fades.
 */
async function settled(page) {
  await page.evaluate(async () => {
    const fading = document
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition);
    await Promise.all(fading.map((animation) => animation.finished.catch(() => undefined)));
  });
}

/** What a function that runs in the page finds, once the page is at rest. */
async function read(page, inPage) {
  await settled(page);
  return page.evaluate(inPage);
}

const worst = {
  text: Infinity,
  textWhere: "",
  field: Infinity,
  boundary: Infinity,
  ring: Infinity,
  stops: 0,
};
const inactiveSeen = [];
const smallSeen = new Set();
const trees = [];

/** Measures the screen that is showing, in both colour schemes and at two widths. */
async function audit(page, screen, { tree = true } = {}) {
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    const result = await read(page, measure);
    const active = result.text.filter((entry) => !entry.inactive);
    const failing = active.filter((entry) => entry.ratio < entry.needed);
    const lowest = active.reduce((low, entry) => (entry.ratio < low.ratio ? entry : low), {
      ratio: Infinity,
      what: "",
    });
    if (lowest.ratio < worst.text)
      Object.assign(worst, {
        text: lowest.ratio,
        textWhere: `${screen}, ${scheme}: ${lowest.what}`,
      });
    for (const entry of result.text.filter((item) => item.inactive)) {
      inactiveSeen.push(`${screen}, ${scheme}: ${entry.what} ${entry.ratio.toFixed(2)}:1`);
    }
    check(
      `${screen} (${scheme}): text contrast, ${String(active.length)} pieces of text, lowest ${lowest.ratio.toFixed(2)}:1`,
      failing.length === 0 && result.unknown.length === 0 && active.length > 0,
      [
        ...failing.map(
          (entry) => `${entry.what} ${entry.ratio.toFixed(2)}:1 < ${String(entry.needed)}:1`,
        ),
        ...result.unknown,
      ].join("; "),
    );
    for (const field of result.fields) {
      worst.field = Math.min(worst.field, field.text);
      worst.boundary = Math.min(worst.boundary, field.boundary);
      check(
        `${screen} (${scheme}): ${field.what} typed text ${field.text.toFixed(2)}:1, boundary ${field.boundary.toFixed(2)}:1`,
        field.text >= 4.5 && field.boundary >= 3,
      );
    }
    if (scheme === "light") {
      const small = result.targets.filter((target) => target.small);
      const crowded = small.filter((target) => target.crowded);
      for (const target of small)
        smallSeen.add(`${target.what} ${String(target.width)}x${String(target.height)}`);
      check(
        `${screen}: ${String(result.targets.length)} controls, each at least 24 by 24 CSS px or clear of every other control (${String(small.length)} smaller)`,
        crowded.length === 0,
        crowded
          .map((target) => `${target.what} ${String(target.width)}x${String(target.height)}`)
          .join("; "),
      );
      check(
        `${screen}: one h1 ("${result.headings.join('", "')}"), a main landmark, a language and a title`,
        result.headings.length === 1 &&
          result.landmarks.includes("main") &&
          result.language === "en" &&
          result.title !== "",
        `lang="${result.language}" title="${result.title}" landmarks=${result.landmarks.join(",")}`,
      );
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  // Reflow: at 320 CSS px wide nothing scrolls sideways.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  const narrow = await read(page, measure);
  check(
    `${screen}: no sideways scrolling at 320 CSS px`,
    narrow.sideways <= 0,
    `${String(narrow.sideways)} px`,
  );
  await page.setViewportSize(size);
  if (tree) trees.push(`## ${screen}\n${await page.locator("body").ariaSnapshot()}`);
}

/** Tabs through the page and measures the focus ring on every stop. */
async function rings(page, screen) {
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    // Start from the top: Tab until the focus leaves the page, so that the next Tab enters it at its first stop.
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press("Tab");
      if ((await read(page, focusRing)).left === true) break;
    }
    const stops = [];
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press("Tab");
      const ring = await read(page, focusRing);
      // After the last stop the focus leaves the page.
      if (ring.left === true || stops.some((stop) => stop.key === ring.key)) break;
      stops.push(ring);
    }
    const weak = stops.filter(
      (stop) => stop.style === "none" || !(stop.width >= 2) || !(stop.ratio >= 3),
    );
    for (const stop of stops) worst.ring = Math.min(worst.ring, stop.ratio);
    worst.stops += stops.length;
    check(
      `${screen} (${scheme}): ${String(stops.length)} keyboard stops (${stops.map((stop) => stop.what).join(", ")}), each with a focus ring of at least 2 px and 3:1`,
      stops.length > 0 && weak.length === 0,
      weak
        .map(
          (stop) =>
            `${stop.what} ${String(stop.style)} ${String(stop.width)}px ${Number(stop.ratio ?? 0).toFixed(2)}:1`,
        )
        .join("; "),
    );
  }
  await page.emulateMedia({ colorScheme: "light" });
}

async function open({ clock = false } = {}) {
  const context = await browser.newContext({
    locale: "en-GB",
    timezoneId: "UTC",
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  if (clock) await page.clock.install();
  return { context, page };
}

async function signIn(page) {
  await page.goto(`${ORIGIN}/`);
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.getByText("Ready", { exact: true }).first().waitFor();
}

try {
  const { context, page } = await open({ clock: true });

  await page.goto(`${ORIGIN}/`);
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await audit(page, "sign-in page");
  await rings(page, "sign-in page");

  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByLabel("Password").fill("not-the-password-of-ada");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("The email address or password is incorrect.").waitFor();
  await audit(page, "sign-in page, refused");

  await signIn(page);
  await audit(page, "overview");
  await rings(page, "overview");
  // With the focus, the skip link is on the screen.
  await page.getByRole("button", { name: "Skip to content" }).focus();
  await audit(page, "overview, skip link showing", { tree: false });
  await page.getByRole("heading", { name: "Overview" }).focus();

  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("heading", { name: "Account" }).waitFor();
  await audit(page, "account page");
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.getByRole("button", { name: "Cancel" }).waitFor();
  await audit(page, "account page, asking to confirm");
  await rings(page, "account page, asking to confirm");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`${ORIGIN}/#/nowhere`);
  await page.getByRole("heading", { name: "Page not found" }).waitFor();
  await audit(page, "page not found");

  // The warning before the session ends.
  await page.goto(`${ORIGIN}/#/`);
  await page.getByRole("heading", { name: "Overview" }).waitFor();
  await page.clock.fastForward("28:30");
  await page.getByRole("button", { name: "Stay signed in" }).waitFor();
  await audit(page, "overview, session about to end");

  // The status rows when the API does not answer (only its two public health routes are cut off, in this page).
  await page.route("**/api/v1/health/**", (route) => route.abort());
  await page.getByRole("button", { name: "Check again" }).click();
  await page.locator(".status-row .badge", { hasText: "Live" }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Check again" }).waitFor();
  await audit(page, "overview, API not answering");
  await page.unroute("**/api/v1/health/**");

  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.getByText("You have signed out.").waitFor();
  await audit(page, "sign-in page, after signing out");
  await context.close();

  // The screens for a session that cannot be checked, and a sign-out that is not confirmed.
  const cut = await open();
  await cut.page.route("**/api/v1/auth/session", (route) => route.abort());
  await cut.page.goto(`${ORIGIN}/`);
  await cut.page
    .getByRole("heading", { name: "The command centre cannot check your session" })
    .waitFor();
  await audit(cut.page, "cannot check the session");
  await rings(cut.page, "cannot check the session");
  await cut.page.unroute("**/api/v1/auth/session");
  await signIn(cut.page);
  await cut.page.route("**/api/v1/auth/logout", (route) => route.abort());
  await cut.page.getByRole("button", { name: "Sign out" }).first().click();
  await cut.page.getByRole("heading", { name: "Sign-out is not confirmed" }).waitFor();
  await audit(cut.page, "sign-out not confirmed");
  await cut.page.unroute("**/api/v1/auth/logout");
  await cut.page.getByRole("button", { name: "Try signing out again" }).click();
  await cut.page.getByText("You have signed out.").waitFor();
  await cut.context.close();

  // Text at twice the size (SC 1.4.4): nothing is cut off sideways at 200% zoom of a 1280 px window.
  const zoomed = await browser.newContext({
    viewport: { width: 640, height: 400 },
    locale: "en-GB",
    timezoneId: "UTC",
  });
  const zoomedPage = await zoomed.newPage();
  await signIn(zoomedPage);
  const sideways = await zoomedPage.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(
    "overview at 640 CSS px wide (a 1280 px window at 200%): no sideways scrolling",
    sideways <= 0,
    `${String(sideways)} px`,
  );
  await zoomedPage.getByRole("button", { name: "Sign out" }).first().click();
  await zoomedPage.getByText("You have signed out.").waitFor();
  await zoomed.close();
} catch (error) {
  check("the measurement completed", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
}

console.log(lines.join("\n"));
console.log(
  `-- summary: lowest text contrast ${worst.text.toFixed(2)}:1 (${worst.textWhere}); typed text in fields at least ${worst.field.toFixed(2)}:1; ` +
    `field boundaries at least ${worst.boundary.toFixed(2)}:1; focus rings at least ${worst.ring.toFixed(2)}:1 over ${String(worst.stops)} keyboard stops`,
);
if (smallSeen.size > 0)
  console.log(
    `-- controls smaller than 24 by 24 CSS px, each clear of every other control: ${[...smallSeen].join("; ")}`,
  );
if (inactiveSeen.length > 0)
  console.log(
    `-- controls drawn as unavailable (not counted, measured): ${inactiveSeen.join("; ")}`,
  );
if (TREES) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(TREES, `${trees.join("\n\n")}\n`);
  console.log(`-- accessibility trees of ${String(trees.length)} screens written`);
}
process.exit(failures.length === 0 ? 0 : 1);
```
