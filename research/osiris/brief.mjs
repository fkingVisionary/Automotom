// All statuses are evaluated at capture time. A successful poll is not a
// guarantee of a recent reference observation or an executable price.
export function rateBounds(success, total) {
  if (!(total > 0) || !(success >= 0) || success > total)
    return { rate: null, lower95: null, upper95: null };
  const z = 1.96;
  const p = success / total;
  const d = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / d;
  const margin =
    (z / d) * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));
  return { rate: p, lower95: center - margin, upper95: center + margin };
}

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
  const feeds = health.map((r) => {
    const attempts = r.attempts ?? 0;
    const parsed = r.ok ?? 0;
    return {
    id: r.id,
    label: r.label,
    intervalMinutes: r.minutes,
    lastAttemptMs: r.last?.t ?? null,
    lastReferenceMs: r.latest,
    attempts24h: attempts,
    valid24h: parsed,
    unchanged24h: r.unchanged ?? 0,
    coverage24h:r.coverage24h??null,
    measuredReliability24h: {
      ...rateBounds(parsed, attempts),
      state: attempts < 10 ? "collecting" : "measured",
    },
    state: !r.last
      ? "waiting"
      : r.last.error
        ? "error"
        : now - r.last.t > 120000 * r.minutes
          ? "overdue"
          : r.id==="fts" && i?.research?.procurement?.receipt?.complete===false
            ? "partial" : "parsed",
    error: r.last?.error ?? null,
  }});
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
      scoring: lab.scoring,
      impacts: lab.impacts && {scanned:lab.impacts.tests.length, registered:lab.impacts.registered,
        measured:lab.impacts.measured, exploratoryMeasured:lab.impacts.exploratoryMeasured,
        cryptoScreen:lab.impacts.cryptoScreen,dailyScreen:lab.impacts.dailyScreen},
      eventCostTest: lab.eventPaper?.costTest,
      eventQuality24h: lab.eventPaper?.quality24h?.map(q=>({...q,
        usableRate:rateBounds(q.usable,q.attempts).rate})),
      eventAgents: lab.eventPaper?.agents.map(({ledger,...summary})=>summary),
      dailyAgents: lab.dailyPaper?.agents.map(({ledger,...summary})=>summary),
      selectorPolicy: lab.dailyPaper?.selectorPolicy,
      dailyScreens: lab.dailyPaper?.screens,
      dailyScreenPolicy: lab.dailyPaper?.screenPolicy,
      corporate: lab.corporate && {cohorts:lab.corporate.cohorts,windows:lab.corporate.windows,policy:lab.corporate.policy,
        feedState:feeds.find(f=>f.id==="formd")?.state??"waiting",registryHealth:lab.corporate.registryHealth,
        download:lab.corporate.download,downloadHealth:lab.corporate.downloadHealth,pairs:lab.corporate.pairs.slice(0,5),
        list:lab.corporate.list,sectors:lab.corporate.sectors,next:lab.corporate.candidates.slice(0,5)},
      procurement: lab.procurement && {count:lab.procurement.count,dueWeek:lab.procurement.dueWeek,
        feedState:feeds.find(f=>f.id==="fts")?.state??"waiting",receipt:lab.procurement.receipt,
        next:lab.procurement.leads.slice(0,5)},
    } : null,
    schema: "eae.brief.v1",
    paper: data.paper && {
      ...data.paper,
      agents: data.paper.agents.map(({ ledger, ...summary }) => summary),
    },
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


