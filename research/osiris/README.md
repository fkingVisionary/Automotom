# OSIRIS observation pilot

Isolated research on Node 24. No credentials, model calls, orders, or EAE database access.
Run from research/osiris with an existing private directory outside the checkout.
Use a new dedicated database per study and run one writer. Keep SQLite files out of Git.

```sh
node eae-osiris.mjs --test
node monitor.mjs test
node monitor.mjs once /absolute/private/study.sqlite
node monitor.mjs watch /absolute/private/study.sqlite
# In another terminal
node monitor.mjs report /absolute/private/study.sqlite
```

Watch polls once a minute until stopped. Restart against the same file to resume.
Default source is USGS M2.5+ daily GeoJSON. Optionally set OSIRIS_ORIGIN to a trusted
OSIRIS deployment. Keep it fixed. Each cycle requests Coinbase Exchange BTC-USD
after the seismic poll. Failed fetches are counted independently. Once exits nonzero
on failure. Inspect polls and failures for gaps and latest quote time for liveness.

BTC is a timing control. No predictive relationship is assumed. All timestamps are
Unix milliseconds. Only the first observation per event ID counts, within 15 minutes
of occurrence. First available ask within two minutes of detection is compared to
the first bid 60–62 minutes after that quote. Missing windows stay missing.
Ticker time is last trade time, not proof of book freshness. Reject last trades older
than 60 seconds and future timestamps. Reported basis points include the quoted
spread only. Fees, liquidity, slippage and fill delays remain unmodelled.
Overlapping windows are correlated. No statistical inference or trading claim.
This pilot is separate from the M5 holdout and has no deployment or scheduler attached.

## Local dashboard

After the first successful monitor cycle, run in a separate terminal on the same machine:

    node dashboard.mjs /absolute/private/study.sqlite

Open http://127.0.0.1:4357/ directly or from the local command centre Research summary.
The server binds only to loopback, without authentication. Use on a trusted single-user
device. Do not forward the port. Refresh manually for new data (10 second cache).
View the latest 3,000 events and 1,440 quotes within 24 hours. Zoom centres on
the selected event. The timing control uses the monitor report, with the latest
revision shown on the map. Monitor and dashboard are separate processes.
To export a standalone snapshot, supply a new output filename:

    node dashboard.mjs /absolute/private/study.sqlite /absolute/private/observations.html

Snapshots embed observations and quotes. Keep them outside the repository.
Land outlines adapted from Natural Earth 1:110m land (public domain).

## Quick start with agents

Use Node 24. Run 'node start.mjs' in this directory on a trusted computer.
After the initial poll open http://127.0.0.1:4357/ and refresh to see later cycles.
Ctrl+C stops both workers. Data persists under ~/.eae-observations/study.sqlite.
Use a single instance. No installation, API keys or paid models are needed.

Monitor once/watch now calls agents.mjs after sampling. Momentum follows the sign
of the BTC midpoint change over 90–150 seconds. Reversal takes the opposite sign.
Both abstain if unchanged or stale. Each has at most one pending forecast.
First midpoint 5–7 minutes after issue scores direction. A tie is flat, a gap
is missing. Expand a name for evidence. These paired controls are dependent.
They cannot establish profitability and are separate from EAE registered agents.
Run 'node agents.mjs test' for deterministic settlement checks.

## Primary interface — upstream OSIRIS

Run **node osiris.mjs** with Node 24, Git and npm. Stop start.mjs or other writers
to the same database first. First launch fetches simplifaisoul/osiris at
42912ded2542a2ac06adbfc4818b8505dc2302ba into ~/.eae-observations, applies
osiris-eae.patch, checks the overlay, installs locked dependencies with lifecycle
scripts disabled and starts the monitor alongside Next.js. Use --install to retry npm.
Open http://127.0.0.1:3060 and choose Markets. Expand Momentum or Reversal.
The EAE panel fetches local observations every 30 seconds while mounted.
The monitor uses USGS and Coinbase directly. The rest of OSIRIS has its own
third-party feeds. No keys required for the EAE panel. Ctrl+C stops both services.
The original dashboard on port 4357 remains a separate fallback.

Local development only. Do not reverse proxy or expose this development server.
The panel is read-only and unauthenticated. The host check is not authentication.
No shared deployment is configured. The EAE command centre remains a separate app.
Upstream MIT license and copyright retained in its checkout and OSIRIS-LICENSE.
