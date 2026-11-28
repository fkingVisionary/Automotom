# @ecosystem/command-centre

The supervisor's interface (P0-007): a React and Vite application that runs in the browser. It is the shell (signing in and out, the session, navigation, a dashboard layout and the API's status), the agent and strategy registry and the audit trail from the database (M1, see "Registry"), and the research dashboard of environment A, on a fixed mock data set by default, or on one simulated research agent's run record when the API is given one (see "Research dashboard"). It reads the registry and cannot change it: agents are created and moved through their lifecycle through the API. Approvals, policies and incident controls are listed in the navigation as "Not available yet" and nothing stands behind them.

Everything in the bundle is public and runs outside the control plane. The app therefore depends on one workspace package only, `@ecosystem/contracts`, and reaches the system only through the HTTP API. `pnpm check:boundaries` enforces both.

## Running it

1. Start PostgreSQL, copy `.env.example` to `.env`, and run `pnpm db:migrate`.
2. Create an account: `pnpm auth:create-supervisor --email <address> --name <name>`.
3. In `.env`, set `API_ALLOWED_ORIGINS=http://127.0.0.1:5173`.
4. Run `pnpm dev` (the API) and, in another terminal, `pnpm dev:command-centre`.
5. Open **`http://127.0.0.1:5173`**, exactly. `http://localhost:5173` is a different origin, which the API refuses.

The development and preview servers listen on `127.0.0.1` only. Their one setting is `COMMAND_CENTRE_API_PROXY_TARGET` (default `http://127.0.0.1:3000`), read from the environment or from `.env`. It must be a plain `http` origin on this machine: the proxy forwards sign-in requests and the session cookie, so it cannot be pointed anywhere else.

`pnpm --filter @ecosystem/command-centre run build` writes the bundle to `dist/`. The build reads nothing from the environment, so the bundle is the same wherever it is built. `pnpm --filter @ecosystem/command-centre run preview` serves it the way the end-to-end tests do.

## How it reaches the API

The browser talks to one origin. The server in front of the bundle forwards `/api/` to the API and serves the bundle for everything else (`config/serving.ts`). There is no CORS anywhere.

- The API's session cookie (`__Host-`, `Secure`, `HttpOnly`, `SameSite=Strict`) and its CSRF rules apply unchanged. Nothing was relaxed for the browser.
- The proxy rewrites nothing: not the path, the cookie, the `Host` or the `Origin`.
- `Forwarded`, `X-Real-IP` and every `X-Forwarded-*` header are removed from requests before the proxy sees them, and none is added. The API believes these only from addresses in `API_TRUSTED_PROXIES`, and this proxy must never be listed there.

Paths, methods and response shapes come from `@ecosystem/contracts` (`API_ROUTES` and the Zod schemas). The app declares no schema of its own, and an architecture test in the API checks that the routes it registers are exactly the contract's.

## The session

`src/session/controller.ts` is one state machine without any framework in it. The interface renders its state.

- **The session token never reaches scripts.** The API keeps it in an `HttpOnly` cookie. The CSRF token lives in one variable inside the controller: it is not part of the state, so it is never rendered, stored or sent to another tab.
- **Nothing is stored in the browser.** No `localStorage`, `sessionStorage`, IndexedDB, cache, service worker or script-written cookie. Reloading the page asks the API for the session.
- **Nothing is written to the console.** Errors become a fixed message on the page; they are not logged.
- **No request that uses the session is sent on a timer or by activity.** The session is read when the page loads, when the supervisor asks, when another tab reports a change, and, at most three times for one page load, when the API recovers after it could not say whether there is a session. An unattended page locks at the deadline the API gave, without asking, so it never keeps a session alive. "Stay signed in" is the only way to extend a session.
- **The page says that a session has expired only when it knows.** The API restarts a session's idle time for every request that uses it, answered or not. If this page sent a request that uses the session since the API last described it (a research read, or an extension or sign-out that went unanswered), the page still locks at the deadline it knew, and says that the session may still be active on the server. The one exception is the session's absolute limit, which no request moves: at that deadline the page says that the session has expired.
- **The deadline is not left to one timer.** It is followed on the device's clock and on a steady one, and both are read again at least every 30 seconds, when the page becomes visible and when the window gets the focus. A device that slept, or a clock that was changed, does not keep the shell on screen.
- **Only the API saying `UNAUTHENTICATED` ends the session.** Errors, timeouts and an unreachable API never sign the supervisor out.
- **A sign-out that the API did not confirm is not shown as done.** The interface locks and says so, and the supervisor can try again.
- **Signing in is never repeated automatically**, and after `429` the form stays closed until the time the API gave.
- **After signing in, the session is read back** before the page says "signed in", and it must be the session that was just created. A browser that did not keep the cookie, or whose session was replaced by another tab at that moment, is reported as such and never shown as signed in.
- **"Signed out everywhere" is said only when the API confirmed it.** If the session turns out to be gone already, the page says that the session has ended, because nothing was ended on other devices.
- **Signing in is refused outside a secure context**, where the browser would not keep the cookie.

Tabs of one browser share the cookie. A tab whose sign-out the API confirmed tells the others, which lock at once. A tab that signs in or extends the session, or learns from the API that the session is gone, tells the others, which read the session again and report what they find. The message says only that something happened.

## Appearance

`src/styles.css` is the whole visual design. The rules below keep it inside the security policy and keep it measurable.

- **Nothing comes from elsewhere.** No font, image or stylesheet is loaded from another origin, and no element carries an inline style: the Content-Security-Policy would refuse both. The typeface is Inter where the device has it, and the device's own interface font where it has not.
- **Colours are tokens.** They are custom properties, defined once on `:root` with `light-dark()`, so the light and the dark scheme come from one set of rules and follow the device's setting. Rules use tokens, not literal colours.
- **The ink column is dark in both schemes.** The brand, the navigation and the column beside the sign-in card stand on it. The elements on it set the tokens to their dark values, as constants. `color-scheme: dark` on those elements would not do it: the production build rewrites `light-dark()` for browsers that lack it, and what it writes is settled once, at the root.
- **Text stands on solid colours.** The contrast test measures every text against the first opaque background behind it, and fails on anything it cannot measure: a gradient, an image, a translucent colour or an opacity below 1. Gradients are kept to drawings.
- **Drawings are decoration.** The icons (`src/ui/Icon.tsx`), the brand mark and the artwork beside the sign-in card are SVG elements in the page, hidden from assistive technology. Nothing is said by a drawing alone: each sits beside its words.
- **A status tile wears the colour of its state** along its top edge, in browsers that support `:has()`. The badge says the state in words in every browser.
- **Motion is slight.** Controls fade between states, and the dot of a healthy system-status badge pulses (a research state, such as "Qualified", stays still). With `prefers-reduced-motion: reduce` nothing moves.

## Accessibility

- The heading of each screen and page takes the focus when it appears, so a change of screen (signing in, the session expiring, another page) never leaves the focus on a control that is gone.
- Every control shows the same focus ring, 3 px wide, in the accent of the surface it stands on. The heading that takes the focus is not a control, and shows a marker beside it instead.
- Buttons whose action is under way stay focusable: they are marked `aria-disabled` and ignore activation, because a `disabled` button drops the keyboard focus.
- Asking for confirmation moves the focus to "Cancel", and cancelling returns it to the button that asked. Extending the session moves it to the page content.
- Errors and warnings are `role="alert"`; other notices are `role="status"`. A status is always a word as well as a colour.
- The notice that says why the sign-in page is shown is the description of the heading that takes the focus, so it is read out with it. A failure notice is taken away while its action is tried again, so a second failure is announced like the first; when its "Try again" goes with it, the focus goes to the page's heading first.
- On the research agents and events views, one status region, there from the start, says what the filters leave ("2 of 4 agents shown."), so a screen reader hears it without leaving the control. It is seen only when nothing is left.
- The two system status answers are read out when one of them changes. The panel itself is not a live region: its "Checked at" times change at every check, and would be announced every 15 seconds.
- Text, and the border that shows where a text field is, stand out from what is behind them as WCAG 2.1 asks at level AA (4.5:1 for text, 3:1 for large text and for the border), in the light and the dark colour scheme. No screen has to be scrolled sideways in a window 320 CSS px wide.
- The end-to-end tests go through signing in, navigating, confirming, extending the session and signing out with the keyboard only, and measure the contrast and the width of every screen in Chromium. No screen reader is part of the tests.

## System status

`src/status/monitor.ts` checks liveness and readiness separately, every 15 seconds while the page is visible. Both routes are public and never touch the session. The two answers are always shown separately: an API that is live but not ready (its database is down) is different from one that does not answer.

## Research dashboard (environment A)

`src/research/` shows environment A, the research ecosystem: research only, with simulated agents and no capital. A research qualification carries no authority, eligibility or claim on capital, and the summary says so. It has nine views under `#/research` (`src/research/routes.ts`): the summary, the agents, one agent, evidence, population, strategies, lineage, experiments, and events and failures.

- **Mock data by default, marked as such.** By default the API answers from a fixed mock data set. Every answer says where its figures come from (`dataSet`), and every view shows that above its figures, in this app's own words (`src/research/labels.ts`). No mock figure is a research result.
- **Or one simulated research run, marked as such (R-A1, P7r).** When the API is given a run record (`RESEARCH_RUN_FILE`), every view shows that one seeded research agent, under the badge "Simulated research run", with the engine version, the run id, whether the record is complete or stops before the run's end (the page cannot know whether its writer is still running, and does not say so: such an experiment's status is "Incomplete", never "Running"), and the start of the record's content hash. It is one agent of R1's strategy library, specified in advance and not drawn, not a reproduction of R1, and carries no capital or authority. Nothing on these views says "mock" then; the controls say that the dashboard only reads a run record. A record still being written advances when a view is read again; nothing is read on a timer. A dashboard day is the number of days the agent has been observed: R1's day index `t` is day `t + 1`, and day 0 is its creation. The agent's chart shows day 0, every fifth day, every day with an event and its last day.
- **Read when a view appears, or when the supervisor asks.** A view reads its data when it is opened, and again on "Try again". Nothing is read on a timer or because of activity, and nothing is kept: each view reads afresh.
- **The session rules hold.** Every read goes through `useResearch`, which tells the session controller before the request is sent (`useSession`). The API restarts the session's idle time for each request, so the page still locks at the deadline it knew, but then says that it has locked, not that the session has expired (unless the absolute limit ends it). Only `UNAUTHENTICATED` ends the session: a research read that the API refuses so locks the page, as the session controller's own requests do, and tells the other tabs. That holds while "Stay signed in" is under way too: extending a session does not make it another one.
- **Charts are SVG in the page.** They load nothing, carry no inline style and take their colours from tokens (`src/research/charts.tsx`). Each says what it shows in words, which is what assistive technology reads, and gives its figures as a table under "Figures". On a narrow screen a chart or a wide table scrolls inside its own box, never the page.
- **No control acts.** The controls on the events view (pause, resume, stop a run, suspend an agent) act on a running engine, and none runs: they are shown where they will be, marked unavailable, and send nothing.

## Registry (M1)

`src/registry/` shows the records the API keeps in PostgreSQL: no figure on these pages is mock data. It has eight pages (`src/registry/routes.ts`): the agents (`#/agents`), one agent (`#/agents/<uuid>`), the strategies (`#/strategies`), one strategy (`#/strategies/<uuid>`), the research ledger's experiments (`#/experiments`), one experiment (`#/experiments/<uuid>`), one evaluation (`#/evaluations/<uuid>`) and the audit trail (`#/activity`). An address with anything but a valid UUID names no page, and nothing is asked of the API for it.

- **Agents** shows the registry's counts by status and the agents in registry order, 50 to a page, narrowed to a status if asked. The pages follow the API's cursor (`nextAfter`); "Previous page" goes back by the cursors already seen.
- **One agent** shows its immutable identity (registry number, UUID, slug), its strategy version and that version's content hash, its parent (or that it is a founder) and children, its lifecycle events (the latest 100, oldest first, with how many there are), and the transitions its status allows now. A retired or rejected agent allows none.
- **Strategies** and **one strategy** show each strategy's versions, newest first, with the kind, what can execute it, the SHA-256 of its canonical definition, the version it derives from, the agents that hold it, and the definition itself as JSON text (escaped by React; nothing is rendered from a string as HTML).
- **Experiments** (M2, M3) lists the ledger's experiments, newest first, with their progress. An experiment's page shows its specification hash, its progress and its latest attempts, counted and verification, with the worker that recorded each. An agent's page lists its evaluations, newest first, and links a retirement to the evaluation that decided it. An evaluation's page shows its decision and the fixed text of why, its rule and hashes, the statistics of its sample, and what it excluded and found. It offers nothing to approve, allocate or promote: eligibility for review is all a qualification means.
- **Activity** shows the audit trail, newest first, 50 to a page: sign-ins and sign-outs, every registry change, refused sign-ins (not throttled ones) and refused lifecycle transitions ("Older records" follows `nextBefore`). A record's metadata is not shown.
- **The session rules hold.** Every read goes through `useRegistry`, which tells the session controller before the request is sent, like the research reads. Nothing is read on a timer: a page reads its data when it appears, when a filter or a page changes, and when "Try again" is pressed. Only `UNAUTHENTICATED` ends the session.

## Security headers

`config/serving.ts` defines the headers for the bundle's files, and the preview server sends them:

| Header                                                       | Value                                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Content-Security-Policy`                                    | `default-src 'none'`; scripts, styles, images and connections from `'self'` only; no inline script or style; `base-uri 'none'`; `form-action 'none'`; `frame-ancestors 'none'`; Trusted Types required, with no policy allowed |
| `Referrer-Policy`                                            | `same-origin` (not `no-referrer`, which may turn the `Origin` of same-origin requests into `null`, and the API's CSRF check would refuse them)                                                                                 |
| `X-Content-Type-Options`                                     | `nosniff`                                                                                                                                                                                                                      |
| `X-Frame-Options`                                            | `DENY`                                                                                                                                                                                                                         |
| `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` | `same-origin`                                                                                                                                                                                                                  |
| `Permissions-Policy`                                         | camera, geolocation, microphone, payment and USB off                                                                                                                                                                           |

The same policy, without `frame-ancestors`, is built into `index.html` as a `<meta>` tag, so it travels with the bundle. The development server does not send the policy, because Vite's development client injects styles.

## Serving contract

Whatever serves the app in production (P0-010) must do what the preview server does, and two things it does not do:

1. Serve the bundle and the API from **one origin**, over HTTPS, forwarding `/api/` unchanged and nothing else.
2. List that origin, exactly, in the API's `API_ALLOWED_ORIGINS`.
3. Send the headers above with **every** response. The preview server sends them only with the bundle's own files, not with forwarded API responses.
4. Not pass on a client's `Forwarded`, `X-Forwarded-*` or `X-Real-IP` headers. If it sets the client address itself, its own address must be listed in `API_TRUSTED_PROXIES`; otherwise every user shares one address for sign-in throttling.
5. Answer unknown paths with `404`, not with the app. Pages are addressed by the URL's fragment, so the server needs no rewrite rule.
6. Send `Strict-Transport-Security`.
7. Not cache `index.html` for long; the files under `assets/` have content hashes and may be cached indefinitely.

## Layout

| Path                | Contents                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `config/serving.ts` | How the app is built and served: the proxy, the headers, the policy. Runs in Node.js; shared by `vite.config.ts` and the tests. |
| `src/main.tsx`      | Entry point: creates the services and renders the interface.                                                                    |
| `src/api/`          | The only code that talks to the API, and the text shown when a request fails.                                                   |
| `src/session/`      | The session controller, its deadlines and the channel between tabs.                                                             |
| `src/status/`       | The health monitor and what its answers mean.                                                                                   |
| `src/registry/`     | The agent and strategy registry and the audit trail (M1): their views, routes, data reads and labels.                           |
| `src/research/`     | The research dashboard (environment A): its views, routes, data reads, charts and labels.                                       |
| `src/shell/`        | Screens, pages, navigation and routing.                                                                                         |
| `src/styles.css`    | The visual design: tokens, layout and every component's look.                                                                   |
| `src/ui/`           | Small shared components, and the drawings: the icons and the brand.                                                             |
| `src/testing/`      | Test-only support: the fake API, fixtures and the component-test setup.                                                         |
| `e2e/`              | End-to-end tests and their harness.                                                                                             |

## Tests

- **Unit tests** (`src/**/*.test.ts`, `config/**/*.test.ts`) run in Node.js: the client, the session controller, the monitor and the serving configuration. The serving tests run the real preview server in front of a stand-in API.
- **Component tests** (`src/**/*.test.tsx`) run in a simulated DOM. Their setup fails a test that writes to the console, uses the network, or stores anything in the browser.
- **Research tests:** the views as the supervisor sees them, on the real session controller and a scripted API (`src/research/research.test.tsx`), and the whole dashboard against the real API in Chromium (`e2e/research-dashboard.integration.test.ts`). `e2e/research-run.integration.test.ts` runs a research agent in its own process, from source and with an empty environment, while the API reads its run record: the views show it as a simulated run, advance as it runs, show it complete when it ends, and the record replays identically. The accessibility measurements below cover every research view too.
- **Registry tests:** the pages as the supervisor sees them, on the real session controller and a scripted API (`src/registry/registry.test.tsx`), and against the real API and PostgreSQL in Chromium (`e2e/registry.integration.test.ts`): records created through the API, shown, paged through, and shown again after the API process restarts.
- **End-to-end tests** (`e2e/*.integration.test.ts`) run the production bundle in Chromium against the real API process and real PostgreSQL. Nothing is mocked. They are part of `pnpm test`. One of them proves that the Content-Security-Policy is enforced, by attempting inside the page what an injected script would attempt (`eval`, HTML injection, inline script and style, requests to other origins, form submission, framing). Another measures, from the colours and sizes Chromium computed once every fade between states has finished, that text and text fields can be seen and that a narrow window is not scrolled sideways.

The end-to-end tests need Playwright's Chromium. Install it once with `pnpm --filter @ecosystem/command-centre exec playwright install chromium`. Without it the tests fail with that instruction; they are never skipped.
