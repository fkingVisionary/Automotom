// All statuses are evaluated at capture time. A successful poll is not a
// guarantee of a recent reference observation or an executable price.
export function buildBrief(data) {
  const { now, intelligence: i } = data;
  const {
    metrics = [],
    news = [],
    calls = [],
    health = [],
    comparisons = [],
    studies = [],
  } = i || {};
  const feeds = health.map((r) => ({
    id: r.id,
    label: r.label,
    intervalMinutes: r.minutes,
    lastAttemptMs: r.last?.t ?? null,
    lastReferenceMs: r.latest,
    attempts24h: r.attempts,
    valid24h: r.ok,
    unchanged24h: r.unchanged,
    state: !r.last
      ? "waiting"
      : r.last.error
        ? "error"
        : now - r.last.t > 120000 * r.minutes
          ? "overdue"
          : "parsed",
    error: r.last?.error ?? null,
  }));
  const groups = Object.entries(Object.groupBy(metrics, (r) => r.group))
    .map(([name, rows]) => ({ name, count: rows.length }))
    .sort((a, b) => b.count - a.count);
  const watch = [
    "S&P 500",
    "Nasdaq Composite",
    "BTC",
    "Gold",
    "WTI",
    "US 10Y",
    "EUR/AUD",
    "Wheat",
  ]
    .map((name) => metrics.find((r) => r.name === name))
    .filter(Boolean)
    .map((r) => ({
      id: r.id,
      name: r.name,
      value: r.v,
      unit: r.unit,
      previousValue: r.prior ?? null,
      previousMs: r.previousDate ?? null,
      referenceMs: r.t,
      firstSeenMs: r.seen,
      source: r.link,
      clock: r.id === "bulk" ? "retrieval" : "reference",
      feedState: feeds.find((f) => f.id === r.id)?.state ?? "waiting",
    }));
  const count = (rows, done, pending) => ({
    total: rows.length,
    scored: rows.filter((r) => r.state === done).length,
    pending: rows.filter((r) => r.state === pending).length,
    missing: rows.filter((r) => r.state.startsWith("missing")).length,
    inconsistent: rows.filter((r) => r.state === "inconsistent").length,
  });
  const events = [],
    publishers = new Set();
  for (const n of news) {
    if (publishers.has(n.id)) continue;
    publishers.add(n.id);
    events.push({
      source: n.label,
      title: n.name,
      referenceMs: n.t,
      firstSeenMs: n.seen,
      url: n.link,
    });
    if (events.length === 4) break;
  }
  const lab = i?.research;
  return {
    research: lab ? {
      filings: lab.deals.length,
      airportBaselines: lab.flights.length,
      correlations: lab.scans.map(({ clock, end, pairs }) => ({
        clock, endMs: end, scanned: pairs.length,
        measured: pairs.filter(p => p.lag !== null).length,
      })),
      cryptoLeadCalls: lab.forward.reduce((n, p) => n + p.calls, 0),
      outcomeTrials: lab.outcomes.length,
      outcomeMarks: lab.outcomes.filter(p => p.state === "marked").length,
      missed: lab.outcomes.filter(p => p.state.startsWith("missing")).length,
    } : null,
    schema: "eae.brief.v1",
    asOfMs: now,
    researchOnly: true,
    available: !!i,
    seriesCount: metrics.length,
    groups,
    watch,
    feeds,
    issues: feeds.filter((f) => f.state !== "parsed"),
    newsCount: news.length,
    events,
    crypto7d: count(calls, "marked", "pending"),
    btcPaper30d: count(data.evidence || [], "priced", "open"),
    historical: {
      replayMarks: studies.reduce((a, r) => a + r.trades.length, 0),
      pairedMarks: comparisons.reduce((a, r) => a + r.marks.length, 0),
    },
    quoteAudit24h: {
      attempts: data.audit?.length ?? null,
      accepted:
        data.audit?.filter((r) => r.reason === null && Number.isFinite(r.gross))
          .length ?? null,
    },
  };
}
