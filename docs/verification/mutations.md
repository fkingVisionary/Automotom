# Mutation checks

`mutations.py` plants one defect at a time in a clone of the repository, runs the tests that should notice it, and takes it out again. It holds 144 defects: the 134 of P0-007, brought up to date with the stylesheet of the visual redesign, and ten added with it. Each is a text in a file and its replacement, so entries have to be kept up to date with the code.

See [README.md](README.md) for how to copy the script out and run it.

## `mutations.py`

```python
"""Mutation checks for the command centre: each defect is planted, the tests are run, and it is taken out again.

Every planted defect must make at least one named test fail ("CAUGHT"). Usage:
  MUTATE_ROOT=<clone> python3 mutations.py            # all
  MUTATE_ROOT=<clone> python3 mutations.py S1 S5      # only these

MUTATE_ROOT is a clone of the repository made for this run, installed with
`pnpm install` and without changes of its own. Defects are planted in its
files, one at a time, so it must never be a checkout someone is working in.

Also read from the environment:
  MUTATE_RECORD  a file to write every result to, as JSON, with all failing tests
  MUTATE_DEBUG   a file to append the output of runs that failed without a failing test to
  MUTATE_UNIT_ONLY  run the unit tests only

A defect is a text in a file and its replacement. When the code changes, a
text may no longer be there: that is reported as "PATTERN NOT FOUND", never
as a catch, and the entry then has to be brought up to date.
"""

import os
import subprocess
import sys

# Run against a copy of the repository, so that a working tree never holds a defect.
ROOT = os.environ.get("MUTATE_ROOT")
if not ROOT:
    sys.exit("Set MUTATE_ROOT to a clone of the repository made for this run. See the top of this file.")
if subprocess.run(["git", "status", "--short"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip():
    sys.exit(f"{ROOT} has changes of its own. Defects are planted in a clean clone only.")
CC = "apps/command-centre"

UNIT = ["npx", "vitest", "run", "--project", "unit", CC]
DOM = ["npx", "vitest", "run", "--project", "dom"]
ARCH = ["npx", "vitest", "run", "--project", "unit", "tests/architecture/boundaries.test.ts",
        "tests/architecture/lint-config.test.ts", "tests/architecture/package-conventions.test.ts"]
E2E = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e"]
BOUNDARIES = ["pnpm", "check:boundaries"]
LINT = ["npx", "eslint", "--max-warnings", "0", CC]

E2E_CSP = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/content-security-policy"]
E2E_KEYBOARD = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/keyboard"]
E2E_BUNDLE = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/bundle"]
E2E_AUTH = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/auth-session"]
E2E_STATUS = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/system-status"]
E2E_THROTTLE = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/throttling"]
E2E_DISCLOSURE = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/sign-in-disclosure"]
ARCH_SUITE = ["npx", "vitest", "run", "--project", "unit", "tests/architecture/test-suite.test.ts"]
E2E_A11Y = ["npx", "vitest", "run", "--project", "integration", f"{CC}/e2e/accessibility"]
PORTS_TEST = ["npx", "vitest", "run", "--project", "unit", "packages/testing/src/ports.test.ts"]

FAST = [UNIT, DOM]
ALL = [UNIT, DOM, E2E]
if os.environ.get("MUTATE_UNIT_ONLY"):
    # Before the component and end-to-end tests exist: what do the unit tests alone catch?
    FAST = [UNIT]
    ALL = [UNIT]

CLIENT = f"{CC}/src/api/client.ts"
ENDPOINTS = f"{CC}/src/api/endpoints.ts"
CONTROLLER = f"{CC}/src/session/controller.ts"
DEADLINES = f"{CC}/src/session/deadlines.ts"
CHANNEL = f"{CC}/src/session/channel.ts"
MONITOR = f"{CC}/src/status/monitor.ts"
MODEL = f"{CC}/src/status/model.ts"
SERVING = f"{CC}/config/serving.ts"
APP = f"{CC}/src/App.tsx"
SIGN_IN = f"{CC}/src/shell/SignInPage.tsx"
SHELL = f"{CC}/src/shell/Shell.tsx"
ACCOUNT = f"{CC}/src/shell/pages/AccountPage.tsx"
BUTTON = f"{CC}/src/ui/Button.tsx"
STATUS_UI = f"{CC}/src/status/SystemStatus.tsx"
HEADING = f"{CC}/src/ui/PageHeading.tsx"
PARSE = f"{CC}/src/api/parse.ts"
MAIN = f"{CC}/src/main.tsx"
DEPCRUISE = ".dependency-cruiser.mjs"
ESLINT = "eslint.config.js"
STYLES = f"{CC}/src/styles.css"
PORTS = "packages/testing/src/ports.ts"
ICON = f"{CC}/src/ui/Icon.tsx"
BRAND = f"{CC}/src/ui/Brand.tsx"
NAVIGATION = f"{CC}/src/shell/navigation.ts"
INITIALS = f"{CC}/src/shell/initials.ts"

M = [
    # --- API client
    ("C1 cookies sent cross-origin", CLIENT, 'credentials: "same-origin",', 'credentials: "include",', FAST),
    ("C2 requests may leave the origin", CLIENT, 'mode: "same-origin",', 'mode: "cors",', FAST),
    ("C3 redirects followed", CLIENT, 'redirect: "error",', 'redirect: "follow",', FAST),
    ("C4 Content-Type without a body", CLIENT,
     '      const headers: Record<string, string> = { accept: "application/json" };',
     '      const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };', FAST),
    ("C5 server message passed on", CLIENT,
     "    code: envelope.error.code,\n", "    code: envelope.error.code,\n    ...({ message: envelope.error.message } as object),\n", FAST),
    ("C6 no response size limit", CLIENT, "    if (bytes > MAX_RESPONSE_BYTES) {", "    if (bytes > Infinity) {", FAST),
    ("C7 API errors read as gateway errors", CLIENT, "new Set([502, 503, 504])", "new Set([500, 502, 503, 504])", FAST),
    ("C8 timeouts reported as network errors", CLIENT,
     "        return controller.signal.reason === TIMEOUT ? TIMEOUT : NETWORK;", "        return NETWORK;", FAST),
    ("C9 CSRF token sent as a query string too", CLIENT,
     "        const response = await fetch(request.route.path, init);",
     "        const response = await fetch(request.csrfToken === undefined ? request.route.path : `${request.route.path}?csrf=${request.csrfToken}`, init);", FAST),
    ("C10 Retry-After not limited", CLIENT, "  return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);", "  return seconds;", FAST),
    ("C11 wrong response shape accepted", CLIENT,
     "    if (envelope === undefined) {\n      return { kind: \"unexpected\", status };\n    }\n    return {\n      kind: \"ok\",",
     "    if (envelope === undefined) {\n      return { kind: \"ok\", data: (body as { data: never }).data, requestId: \"\", serverTime: undefined };\n    }\n    return {\n      kind: \"ok\",", FAST),
    ("C12 any text read as the server's date", CLIENT,
     "  const time = HTTP_DATE.test(header) ? Date.parse(header) : Number.NaN;", "  const time = Date.parse(header);", FAST),
    ("C13 parse lets an exception escape", PARSE,
     "  } catch {\n    // Reading the value threw (a getter, a proxy): it does not match.\n    return undefined;\n  }",
     "  } catch (error) {\n    throw error;\n  }", FAST),
    ("Z1 Zod probes for eval under the policy", f"{CC}/src/api/no-eval.ts", "z.config({ jitless: true });", "void z;", [E2E_CSP]),
    ("Z2 the eval switch is imported too late", MAIN,
     'import "./api/no-eval.js";\n\nimport { StrictMode } from "react";', 'import { StrictMode } from "react";', [E2E_CSP]),
    # --- endpoints
    ("E1 logout without the CSRF token", ENDPOINTS,
     "        route: API_ROUTES.auth.logout,\n        data: signedOutSchema,\n        csrfToken,\n",
     "        route: API_ROUTES.auth.logout,\n        data: signedOutSchema,\n", ALL),
    ("E2 not-ready read as a failed check", ENDPOINTS,
     '      if (result.kind === "refused" && result.code === "NOT_READY") {', '      if (result.kind === "refused" && result.code === "NEVER") {', ALL),
    # --- session controller
    ("S1 the deadline asks the API instead of locking", CONTROLLER,
     '      lock(unanswered ? "locked" : "expired");', "      void probe();", FAST),
    ("S2 locks before the server's expiry", DEADLINES,
     "  const lockAt = deviceTime + remaining + LOCK_DELAY_MS;", "  const lockAt = deviceTime + remaining - 5_000;", FAST),
    ("S3 deadline measured on the device clock", DEADLINES, "endsAt - (serverTime ?? deviceTime)", "endsAt - deviceTime", FAST),
    ("S4 a failed extension signs out", CONTROLLER,
     "          transition({ ...withoutProgress(unchanged), extendFailure: result });", '          lock("ended");', FAST),
    ("S5 an unconfirmed sign-out is shown as done", CONTROLLER,
     "    unconfirmed(result);", "    lock(done);", FAST),
    ("S6 CSRF token kept in the state", CONTROLLER,
     "      user: result.data.user,\n      session,\n", "      user: result.data.user,\n      session,\n      ...({ csrfToken: result.data.csrfToken } as object),\n", FAST),
    ("S7 sign-in retried after a failure", CONTROLLER,
     "      const result = await api.login(credentials, operation.signal);",
     "      let result = await api.login(credentials, operation.signal);\n      if (result.kind === \"unreachable\") {\n        result = await api.login(credentials, operation.signal);\n      }", FAST),
    ("S8 signed in without reading the session back", CONTROLLER,
     "      const confirmed = await api.session(operation.signal);", "      const confirmed = result;", FAST),
    ("S8b another session accepted as this sign-in's result", CONTROLLER,
     "          confirmed.data.user.id === result.data.user.id &&\n          confirmed.data.csrfToken === result.data.csrfToken;",
     "          confirmed.data.user.id.length > 0;", FAST),
    ("S9 sign-in allowed in an insecure context", CONTROLLER, "      if (!isSecureContext()) {", "      if (!isSecureContext() && Date.now() < 0) {", FAST),
    ("S10 throttling ignored by the form", CONTROLLER,
     "      if (waiting !== undefined) {", "      if (waiting !== undefined && Date.now() < 0) {", FAST),
    ("S11 late answers applied", CONTROLLER,
     "    return { signal: controller.signal, current: () => !disposed && epoch === mine };",
     "    return { signal: controller.signal, current: () => !disposed && mine > 0 };", FAST),
    ("S12 another tab's sign-out ignored", CONTROLLER,
     '      if (state.status !== "signed-out") {\n        lock("signed-out-elsewhere");\n      }', "", FAST),
    ("S13 the CSRF token broadcast to other tabs", CONTROLLER,
     '          establish(confirmed);\n          channel.post("changed");', '          establish(confirmed);\n          channel.post(csrfToken as never);', FAST),
    ("S14 unlimited automatic session reads", CONTROLLER,
     "automaticProbes < MAX_AUTOMATIC_PROBES", "automaticProbes < Infinity", FAST),
    ("S15 a restored page is not re-checked", CONTROLLER,
     "    pageRestored: () => {\n      if (!disposed && !changingSession()) {", "    pageRestored: () => {\n      if (disposed) {", FAST),
    ("S16 no warning before the end", CONTROLLER,
     '    if (state.status === "signed-in" && !state.expiring && now >= deadlines.warnAt) {', '    if (state.status === "signed-in" && !state.expiring && now >= Infinity) {', FAST),
    ("S17 any refusal signs out", CONTROLLER,
     'function isRefusal(failure: ApiFailure, code: string): boolean {\n  return failure.kind === "refused" && failure.code === code;',
     'function isRefusal(failure: ApiFailure, code: string): boolean {\n  return failure.kind === "refused" && code.length > 0;', FAST),
    ("S18 a hidden page that slept is not locked on return", CONTROLLER,
     "        followDeadlines();\n        followThrottle();", "        followThrottle();", FAST),
    ("S19 other tabs told nothing on sign-out", CONTROLLER,
     '    if (result.kind === "ok") {\n      channel.post("ended");', '    if (result.kind === "ok") {', ALL),
    ("S20 channel accepts any message", CHANNEL, "        if (isSessionEvent(message.data)) {", "        if (message.data !== undefined) {", FAST),
    ("S21 an already-ended session reported as signed out everywhere", CONTROLLER,
     'const alreadyGone: SignedOutReason = everywhere ? "ended" : "signed-out";', "const alreadyGone: SignedOutReason = done;", FAST),
    ("S22 the sign-in wait forgotten when the page shows something else", CONTROLLER,
     "    const problem = because ?? throttle();", "    const problem = because;", FAST),
    ("S23 the sign-in wait never ends after the device slept", CONTROLLER,
     "        followDeadlines();\n        followThrottle();", "        followDeadlines();", FAST),
    ("S24 a disposed controller still reads the session", CONTROLLER,
     "    pageRestored: () => {\n      if (!disposed && !changingSession()) {", "    pageRestored: () => {\n      if (!changingSession()) {", FAST),
    ("S25 the wait restored after it is over", CONTROLLER,
     "    throttledUntil !== undefined && Date.now() < throttledUntil\n      ? { kind: \"throttled\", retryAt: throttledUntil }",
     "    throttledUntil !== undefined\n      ? { kind: \"throttled\", retryAt: throttledUntil }", FAST),
    ("S26 the reason is forgotten when a failed read is tried again", CONTROLLER,
     "        lock(ifAbsent.reason, ifAbsent.problem);", '        lock("not-signed-in");', FAST),
    ("S27 a cookie that was not kept goes unreported after a failed read-back", CONTROLLER,
     '          problem: { kind: "cookie-not-kept" },\n', "", FAST),
    ("S28 other tabs told that someone signed out when the session had only ended", CONTROLLER,
     '        channel.post("changed");\n        lock("ended");', '        channel.post("ended");\n        lock("ended");', FAST),
    ("S29 the page says expired although its own unanswered request may have extended the session", CONTROLLER,
     '      lock(unanswered ? "locked" : "expired");', '      lock("expired");', FAST),
    ("S30 an answered request leaves the doubt in place", CONTROLLER,
     "    unanswered = false;\n    return {", "    return {", FAST),
    ("S31 the sign-out request itself not counted as possibly extending the session", CONTROLLER,
     "    // Again, after a read that was answered: the request that follows may go unanswered.\n    unanswered = true;\n", "", FAST),
    ("S32 a deadline left to one long timer", CONTROLLER,
     "      Math.min(next - now, deadlines.lockAtSteady - steadyNow(), RECHECK_MS),", "      next - now,", FAST),
    ("S33 a device clock set back keeps the shell on screen", CONTROLLER,
     "      now >= deadlines.lockAt ||\n      steadyNow() >= deadlines.lockAtSteady\n", "      now >= deadlines.lockAt\n", FAST),
    ("S34 the wait after 429 never ends when its timer runs before the clock says so", CONTROLLER,
     "      throttleTimer = setTimeout(followThrottle, Math.min(remaining, RECHECK_MS));\n      return;",
     "      throttleTimer = setTimeout(() => {\n        if (throttledUntil !== undefined && Date.now() >= throttledUntil) {\n          followThrottle();\n        }\n      }, remaining);\n      return;", FAST),
    ("S35 the browser's cookies blamed long after the sign-in", CONTROLLER,
     "      if (ifAbsent.problemUntil !== undefined && Date.now() >= ifAbsent.problemUntil) {",
     "      if (ifAbsent.problemUntil !== undefined && Date.now() < 0) {", FAST),
    ("S36 a rate limiter's 429 treated as an unknown failure", CONTROLLER,
     '  if (failure.kind === "unexpected" && failure.status === 429) {', '  if (failure.kind === "unexpected" && failure.status === 430) {', FAST),
    ("C14 a rate limiter's Retry-After ignored", CLIENT,
     "      status,\n      ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),", "      status,", FAST),
    # --- health monitor and status
    ("M5 no recovery when only readiness was away", MONITOR,
     "      if (couldNot && canServe) {\n        recovered();\n      }", "", FAST),
    ("M1 hidden pages keep polling", MONITOR, "    if (started && visible && !disposed) {", "    if (started && !disposed) {", FAST),
    ("M2 recovery reported on the first answer", MONITOR,
     "      const wasDown = reachable === false;", "      const wasDown = reachable !== true;", FAST),
    ("M3 readiness failure shown as liveness failure", MONITOR,
     "      update({ readiness: { result, checkedAt: Date.now(), checking: false } });",
     "      update({ readiness: { result, checkedAt: Date.now(), checking: false }, ...(result.kind === \"ok\" ? {} : { liveness: { result: result as never, checkedAt: Date.now(), checking: false } }) });", FAST),
    ("M4 overlapping checks", MONITOR, "    if (disposed || inFlight !== undefined) {", "    if (disposed) {", FAST),
    ("V1 not-ready shown as ready", MODEL, '        label: "Not ready",', '        label: "Ready",', ALL),
    ("V2 liveness reported from readiness", MODEL,
     'export function livenessView(probe: Probe<Liveness>): StatusView {\n  const { result } = probe;\n  if (result === undefined) {',
     'export function livenessView(probe: Probe<Liveness>): StatusView {\n  const { result } = probe;\n  if (result === undefined || result.kind !== "ok") {', FAST),
    # --- interface
    ("U1 shell shown while sign-out is unconfirmed", APP,
     "      return <SignOutUnconfirmedScreen state={state} />;", "      return <Shell state={state as never} />;", FAST),
    ("U2 password kept in the form after submitting", SIGN_IN, '    setPassword("");\n', "", FAST),
    ("U3 the browser submits the form", SIGN_IN, "    event.preventDefault();\n", "", FAST),
    ("U4 planned sections are links", SHELL,
     '              <span className="shell__planned">\n                <Icon name={iconForPlannedSection(label)} />\n                {label}\n              </span>',
     '              <a className="shell__planned" href={`#/${label.toLowerCase()}`}>\n                <Icon name={iconForPlannedSection(label)} />\n                {label}\n              </a>', FAST),
    ("U5 sign out everywhere without confirmation", ACCOUNT, "useState(false)", "useState(true)", FAST),
    ("U6 a failed request shows the sign-in page as signed out", APP,
     '    case "undetermined":\n      return <UndeterminedScreen state={state} />;',
     '    case "undetermined":\n      return <SignInPage state={{ status: "signed-out", reason: "signed-out", signingIn: false }} />;', FAST),
    ("U8 busy buttons drop the keyboard focus", BUTTON,
     'aria-disabled={unavailable ? "true" : undefined}', "disabled={unavailable}", [E2E_KEYBOARD]),
    ("U9 a new screen's heading does not take the focus", HEADING, "    heading.current?.focus();\n", "", [DOM, E2E_KEYBOARD]),
    ("U10 focus lost when asked to confirm", ACCOUNT, "      (confirming ? cancel : ask).current?.focus();\n", "", [DOM, E2E_KEYBOARD]),
    ("U11 focus lost after extending the session", SHELL,
     "    if (couldExtend.current && !canExtend) {\n      main.current?.focus();\n    }", "", [DOM, E2E_KEYBOARD]),
    ("U11b focus lost when extending leaves the warning that has no button", SHELL,
     '  const canExtend = state.expiring && state.session.limit === "idle";', "  const canExtend = state.expiring;", [DOM]),
    ("U13 the status announcement changes at every check", STATUS_UI,
     "{`API liveness: ${liveness.label}. API readiness: ${readiness.label}.`}",
     "{`API liveness: ${liveness.label}. API readiness: ${readiness.label}. ${String(status.liveness.checkedAt)}`}", [DOM]),
    ("U14 the status panel announced at every check", STATUS_UI,
     '      <dl className="status-list">', '      <dl className="status-list" aria-live="polite">', [DOM]),
    ("U15 an expired session blamed on not being used, whichever limit ended it", SIGN_IN,
     "            Sessions end when they have not been used for a while, and after a fixed time in any\n            case. Sign in again to continue.",
     "            Sessions end when they have not been used for a while. Sign in again to continue.", [DOM]),
    ("U12 the skip link does nothing", SHELL, "          main.current?.focus();\n        }}\n      >\n        Skip to content", "        }}\n      >\n        Skip to content", [DOM, E2E_KEYBOARD]),
    ("U16 a failure notice stays in place while its action is tried again", f"{CC}/src/shell/screens.tsx",
     "      {state.retrying ? (", "      {state.retrying && state.everywhere && !state.everywhere ? (", [DOM]),
    ("U17 the reason for the sign-in page is not the description of its heading", SIGN_IN,
     "{ describedBy: REASON_ID }", "{}", [DOM]),
    ("U18 a page that only locked says that the session has expired", SIGN_IN,
     'title="This page has locked."', 'title="Your session has expired."', [DOM]),
    ("U7 errors written to the console", MAIN, "  onCaughtError: () => undefined,", "  onCaughtError: console.error,", [LINT]),
    # --- drawings and the brand
    ("U19 an icon is not hidden from assistive technology", ICON, '      aria-hidden="true"\n', "", [DOM]),
    ("U20 the product's name loses the space between its two lines", BRAND, '</span>{" "}', "</span>", [DOM]),
    ("U21 two planned sections share a drawing", NAVIGATION, '["Policies", "policies"],', '["Policies", "agents"],', [UNIT]),
    ("U22 initials taken from the second word, not the last", INITIALS,
     "words.length > 1 ? words[words.length - 1] : undefined", "words.length > 1 ? words[1] : undefined", [UNIT]),
    ("U23 an unknown section has no drawing at all", NAVIGATION,
     'return PLANNED_SECTION_ICONS.get(label) ?? "overview";', 'return PLANNED_SECTION_ICONS.get(label) as IconName;', [UNIT]),
    # --- serving
    ("P1 Host rewritten", SERVING, "      changeOrigin: false,", "      changeOrigin: true,", [UNIT]),
    ("P2 X-Forwarded-* added", SERVING, "      xfwd: false,", "      xfwd: true,", [UNIT]),
    ("P3 CORS answered by the server", SERVING, "    cors: false,", "    cors: true,", [UNIT]),
    ("P4 client address headers passed on", SERVING,
     "        Reflect.deleteProperty(request.headers, name);", "        void name;", [UNIT]),
    ("P5 /api prefix instead of /api/", SERVING, '    "^/api/": {', '    "/api": {', [UNIT]),
    ("P6 proxy target anywhere", SERVING, '  if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname) || !plainOrigin) {', '  if (url.protocol !== "http:" || !plainOrigin) {', [UNIT]),
    ("P7 Referrer-Policy no-referrer", SERVING, '  "Referrer-Policy": "same-origin",', '  "Referrer-Policy": "no-referrer",', [UNIT]),
    ("P8 inline script allowed", SERVING, "  \"script-src 'self'\",", "  \"script-src 'self' 'unsafe-inline'\",", [UNIT]),
    ("P9 source maps published", SERVING, "      sourcemap: false,", "      sourcemap: true,", [UNIT, E2E]),
    ("P10 unknown paths serve the app", SERVING, '    appType: "mpa",', '    appType: "spa",', [UNIT, E2E]),
    ("P11 proxy target error shows the value", SERVING,
     "  let url: URL;\n  try {\n    url = new URL(value.trim());\n  } catch {\n    throw new Error(INVALID_TARGET);\n  }",
     "  let url: URL;\n  try {\n    url = new URL(value.trim());\n  } catch {\n    throw new Error(`${INVALID_TARGET} ${value}`);\n  }", [UNIT]),
    ("P12 the whole .env copied into the environment", SERVING,
     "  return parseEnv(contents)[API_PROXY_TARGET_VARIABLE];",
     "  Object.assign(environment, parseEnv(contents));\n  return parseEnv(contents)[API_PROXY_TARGET_VARIABLE];", [UNIT]),
    ("P13 Trusted Types not required (real browser)", SERVING,
     "  \"require-trusted-types-for 'script'\",\n  \"trusted-types 'none'\",\n", "", [E2E_CSP]),
    ("P14 connections allowed to another origin (real browser)", SERVING, "  \"connect-src 'self'\",", "  \"connect-src 'self' https://example.invalid\",", [E2E_CSP]),
    ("P15 inline styles allowed (real browser)", SERVING, "  \"style-src 'self'\",", "  \"style-src 'self' 'unsafe-inline'\",", [E2E_CSP]),
    ("P16 forms may be submitted to another origin (real browser)", SERVING, "  \"form-action 'none'\",", "  \"form-action https://example.invalid\",", [E2E_CSP]),
    ("P17 no policy header at all (real browser)", SERVING,
     '  "Content-Security-Policy": CONTENT_SECURITY_POLICY,\n', "", [E2E_CSP]),
    ("P18 framing allowed (real browser)", SERVING, '  "X-Frame-Options": "DENY",\n', "", [E2E_CSP]),
    ("P19 images allowed from another origin (real browser)", SERVING, "  \"img-src 'self'\",", "  \"img-src 'self' https://example.invalid\",", [E2E_CSP]),
    ("P20 base URL may be changed (real browser)", SERVING, "  \"base-uri 'none'\",", "  \"base-uri https://example.invalid\",", [E2E_CSP]),
    ("P22 forwarding headers that are on no list pass", SERVING,
     'lower.startsWith("x-forwarded-")', 'lower === "x-forwarded-for"', [UNIT]),
    ("P21 requests naming any host accepted", SERVING, "    strictPort: true,\n", "    strictPort: true,\n    allowedHosts: true,\n", [UNIT]),
    # --- the same defects again, to be caught by the real-browser tests alone
    ("X1 sign-out sent without the CSRF token (real browser)", ENDPOINTS,
     "        route: API_ROUTES.auth.logout,\n        data: signedOutSchema,\n        csrfToken,\n",
     "        route: API_ROUTES.auth.logout,\n        data: signedOutSchema,\n", [E2E_AUTH]),
    ("X2 an unconfirmed sign-out shown as done (real browser)", CONTROLLER, "    unconfirmed(result);", "    lock(done);", [E2E_AUTH]),
    ("X3 other tabs told nothing on sign-out (real browser)", CONTROLLER,
     '    if (result.kind === "ok") {\n      channel.post("ended");', '    if (result.kind === "ok") {', [E2E_AUTH]),
    ("X4 the page reads the session on a timer (real browser)", MAIN,
     "session.start();\nmonitor.start();", "session.start();\nmonitor.start();\nsetInterval(() => {\n  void api.session();\n}, 60_000);", [E2E_AUTH]),
    ("X5 signed in without reading the session back (real browser)", CONTROLLER,
     "      const confirmed = await api.session(operation.signal);", "      const confirmed = result;", [E2E_AUTH]),
    ("X6 not-ready shown as ready (real browser)", MODEL, '        label: "Not ready",', '        label: "Ready",', [E2E_STATUS]),
    ("X7 a page that cannot tell shows the sign-in form (real browser)", APP,
     '    case "undetermined":\n      return <UndeterminedScreen state={state} />;',
     '    case "undetermined":\n      return <SignInPage state={{ status: "signed-out", reason: "not-signed-in", signingIn: false }} />;', [E2E_STATUS]),
    ("X8 no recovery by itself when the API is back (real browser)", MAIN,
     "  session.apiBecameReachable();", "  void session;", [E2E_STATUS]),
    ("X9 health checks have no time limit (real browser)", ENDPOINTS, "export const HEALTH_TIMEOUT_MS = 5_000;", "export const HEALTH_TIMEOUT_MS = 500_000;", [E2E_STATUS]),
    ("X10 the form stays open after 429 (real browser)", SIGN_IN,
     "  const unavailable = state.signingIn || waiting;", "  const unavailable = state.signingIn;", [E2E_THROTTLE]),
    ("X10b neither the form nor the controller keeps the wait after 429 (real browser)", [
        (SIGN_IN, "  const unavailable = state.signingIn || waiting;", "  const unavailable = state.signingIn;"),
        (CONTROLLER, "      if (waiting !== undefined) {", "      if (waiting !== undefined && Date.now() < 0) {"),
     ], None, None, [E2E_THROTTLE]),
    ("X11 the page says why a session ended (real browser)", CONTROLLER,
     '        channel.post("changed");\n        lock("ended");', '        channel.post("changed");\n        lock("expired");', [E2E_DISCLOSURE]),
    ("X13 the page says expired after its unanswered request (real browser)", CONTROLLER,
     '      lock(unanswered ? "locked" : "expired");', '      lock("expired");', [E2E_AUTH]),
    ("X14 no recovery when only the database was away (real browser)", MONITOR,
     "      if (couldNot && canServe) {\n        recovered();\n      }", "", [E2E_STATUS]),
    # --- what can be seen (real browser)
    ("A1 a text field's border too faint to show where the field is (real browser)", STYLES,
     "  border: 1px solid var(--field-border);", "  border: 1px solid var(--hairline);", [E2E_A11Y]),
    ("A2 a page wider than a narrow window: the dashboard's columns keep a fixed least width (real browser)", STYLES,
     "  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17.5rem), 1fr));", "  grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));", [E2E_A11Y]),
    ("A3 muted text too faint in the light colour scheme (real browser)", STYLES,
     "--muted: light-dark(#565d70, #a2a9bd);", "--muted: light-dark(#8b95a1, #a2a9bd);", [E2E_A11Y]),
    ("A4 muted text too faint in the dark colour scheme (real browser)", STYLES,
     "--muted: light-dark(#565d70, #a2a9bd);", "--muted: light-dark(#565d70, #66707c);", [E2E_A11Y]),
    ("A5 danger buttons and failure badges too faint to read in the light colour scheme (real browser)", STYLES,
     "--bad: light-dark(#b3261e, #ff9d93);", "--bad: light-dark(#e0766e, #ff9d93);", [E2E_A11Y]),
    ("A6 text on the ink column takes the page's colours, dark on dark in the light scheme (real browser)", STYLES,
     "  --text: #eef0f7;\n  --muted: #a2a9bd;\n  --accent: #9a97ff;", "  --accent: #9a97ff;", [E2E_A11Y]),
    ("A7 the names of planned sections too faint on the ink column (real browser)", STYLES,
     "  --ink-dim: #8890a8;", "  --ink-dim: #4a5068;", [E2E_A11Y]),
    ("A8 the current section stands on a translucent colour, which cannot be measured (real browser)", STYLES,
     '.shell__nav a[aria-current="page"] {\n  background: var(--ink-raised);', '.shell__nav a[aria-current="page"] {\n  background: rgb(27 32 53 / 60%);', [E2E_A11Y]),
    ("A9 a text field keeps its preferred width, wider than a narrow sign-in card (real browser)", STYLES,
     "  width: 100%;\n  min-width: 0;\n  min-height: 2.75rem;\n  padding: 0.5rem 0.75rem;", "  min-width: 22rem;\n  min-height: 2.75rem;\n  padding: 0.5rem 0.75rem;", [E2E_A11Y]),
    ("K1 controls show no focus ring (real browser)", STYLES,
     ":focus-visible {\n  outline: 3px solid var(--accent);", ":focus-visible {\n  outline: none;", [E2E_KEYBOARD]),
    # --- the test suite itself
    ("T1 a skipped test goes unnoticed", f"{CC}/src/shell/router.test.ts", "describe(", "describe.skip(", [ARCH_SUITE]),
    ("T2 a test marked as expected to fail goes unnoticed", f"{CC}/src/ui/time.test.ts",
     '  it("gives a time of day with its seconds",', '  it.fails("gives a time of day with its seconds",', [ARCH_SUITE]),
    # --- the test harness's ports
    ("H1 a port that something listens on is given to a test server", PORTS,
     '    probe.once("error", () => {\n      resolve(false);', '    probe.once("error", () => {\n      resolve(true);', [PORTS_TEST]),
    ("H2 test servers get ports from the range the system picks from", PORTS,
     "export const FIRST_TEST_PORT = 20_000;", "export const FIRST_TEST_PORT = 40_000;", [PORTS_TEST]),
    ("H3 the same port given twice to a caller that has not started its server yet", PORTS,
     "    drawn += 1;\n", "", [PORTS_TEST]),
    # --- guard rails
    ("G1 browser app may import any package", DEPCRUISE, 'name: "browser-apps-depend-only-on-contracts",', 'name: "disabled-browser-apps",', [ARCH]),
    ("G2 Node built-ins allowed in browser code", DEPCRUISE, 'to: { dependencyTypes: ["core"] },', 'to: { dependencyTypes: ["npm-bundled"] },', [ARCH]),
    ("G3 only direct imports checked", DEPCRUISE,
     "        pathNot: BROWSER_SAFE_PACKAGE,\n        reachable: true,", "        pathNot: BROWSER_SAFE_PACKAGE,", [ARCH]),
    ("G4 e2e code treated as production code", DEPCRUISE,
     'const TEST_CODE = "(\\\\.test\\\\.tsx?$|/src/testing/|^apps/[^/]+/e2e/)";', 'const TEST_CODE = "(\\\\.test\\\\.ts$|/src/testing/)";', [ARCH, BOUNDARIES]),
    ("G5 browser storage allowed by lint", ESLINT,
     '      "no-restricted-properties": ["error", PROCESS_ENVIRONMENT, ...BROWSER_PROPERTIES],', '      "no-restricted-properties": ["error", PROCESS_ENVIRONMENT],', [ARCH]),
    ("G6 console allowed", ESLINT, '      "no-console": "error",', '      "no-console": "off",', [ARCH]),
    ("G7 dangerouslySetInnerHTML allowed", ESLINT,
     '      "no-restricted-syntax": ["error", ...LOGGING_SYNTAX, ...BROWSER_SYNTAX],', '      "no-restricted-syntax": ["error", ...LOGGING_SYNTAX],', [ARCH]),
]

selected = set(sys.argv[1:])
chosen = [m for m in M if not selected or m[0].split(" ", 1)[0] in selected]

# The unchanged code must pass every command first: otherwise "caught" would mean nothing.
baseline = []
for _, _, _, _, commands in chosen:
    for command in commands:
        if command not in baseline:
            baseline.append(command)
for command in baseline:
    proc = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=1800)
    status = "passes" if proc.returncode == 0 else "FAILS"
    print(f"baseline {status}: {' '.join(command)}", flush=True)
    if proc.returncode != 0:
        print((proc.stdout + proc.stderr)[-3000:])
        sys.exit(2)

import json

results = []
record = []
for name, path, old, new, commands in chosen:
    edits = path if isinstance(path, list) else [(path, old, new)]
    originals = {}
    problem = None
    for file, before, after in edits:
        full = f"{ROOT}/{file}"
        text = originals.get(full) or open(full).read()
        originals.setdefault(full, text)
        if text.count(before) != 1:
            problem = f"PATTERN NOT FOUND ({text.count(before)}) in {file}"
    if problem:
        results.append((name, problem))
        print(f"{name}: {problem}", flush=True)
        continue
    try:
        for file, before, after in edits:
            full = f"{ROOT}/{file}"
            current = open(full).read()
            open(full, "w").write(current.replace(before, after, 1))
        verdict, detail, tests, by = "SURVIVED", "", [], ""
        for command in commands:
            # A run that fails without a failing test (the stack did not start, a worker died)
            # says nothing about the defect: it is run again, and never counted as a catch.
            for attempt in range(3):
                try:
                    proc = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=900)
                except subprocess.TimeoutExpired:
                    proc = None
                    break
                out = proc.stdout + proc.stderr
                lines = [line.strip() for line in out.splitlines()]
                is_vitest = "vitest" in command
                failed = [line for line in lines if line.startswith("FAIL") and " > " in line]
                if proc.returncode == 0 or failed or not is_vitest:
                    break
                open(os.environ.get("MUTATE_DEBUG", "/dev/null"), "a").write(
                    f"=== {name} attempt {attempt + 1}: failed without a failing test\n{out[-4000:]}\n")
            if proc is None:
                verdict, detail = "NO RESULT", "timed out"
                break
            if proc.returncode != 0:
                if is_vitest and not failed:
                    verdict, detail = "NO RESULT", "the run failed three times without a failing test"
                    break
                if not is_vitest:
                    failed = [line for line in lines if line.startswith(("error", "✖"))]

                def short(line):
                    parts = line.split(" > ")
                    if len(parts) < 2:
                        return line[:200]
                    return f"{parts[0].split('/')[-1]} > {parts[-1]}"

                tests = list(dict.fromkeys(short(line) for line in failed))
                by = " ".join(command[:2]) if not is_vitest else ""
                verdict = "CAUGHT"
                detail = (tests[0] if tests else "non-zero exit") + (
                    f" (+{len(tests) - 1} more)" if len(tests) > 1 else "") + (f" by {by}" if by else "")
                break
        results.append((name, f"{verdict} {detail}"))
        record.append({"id": name.split(" ", 1)[0], "defect": name.split(" ", 1)[1], "verdict": verdict,
                       "tests": tests, "by": by})
    finally:
        for full, text in originals.items():
            open(full, "w").write(text)
    print(f"{name}: {results[-1][1]}", flush=True)

caught = sum(1 for _, verdict in results if verdict.startswith("CAUGHT"))
print(f"\n{caught}/{len(results)} caught")
for name, verdict in results:
    if not verdict.startswith("CAUGHT"):
        print(f"NOT CAUGHT: {name}: {verdict}")
if os.environ.get("MUTATE_RECORD"):
    json.dump(record, open(os.environ["MUTATE_RECORD"], "w"), indent=1)
```
