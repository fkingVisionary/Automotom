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
