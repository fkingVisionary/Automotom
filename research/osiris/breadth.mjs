import {flightRows,eventFeeds,eventBooks,venues} from "./research.mjs";
// Keep one HTTP request per provider dataset. Each field remains a separate
// series with its own unit and clock. Never use last trades as executable quotes.
export const extraFeeds = [
  ...eventFeeds,
  ["thermo","NYC and Midway observations","Weather",10,
    "https://aviationweather.gov/api/data/metar?ids=KNYC,KMDW&format=json"],
  ["airports","EUROCONTROL","Flight activity",720,"https://www.eurocontrol.int/Economics/tfc_apt_data.json"],
  ["reefer", "USDA refrigerated freight", "Freight", 720, "https://agtransport.usda.gov/resource/acar-e3r8.json?$select=date,origin,destination,region,commodity,rpm,availability&$order=date%20DESC&$limit=5000&$where=destination%3D'ATLANTA'"],
  ["gulf", "USDA corn inspections", "Freight", 720, "https://agtransport.usda.gov/resource/sruw-w49i.json?$select=date,grain,mt,port,ams_reg&$order=date%20DESC&$limit=5000&$where=grain%3D'CORN'%20AND%20ams_reg%3D'GULF'"],
  [
    "cot",
    "CFTC futures",
    "Positioning",
    720,
    "https://publicreporting.cftc.gov/resource/6dca-aqww.json?$select=report_date_as_yyyy_mm_dd,cftc_contract_market_code,market_and_exchange_names,open_interest_all,noncomm_positions_long_all,noncomm_positions_short_all&$order=report_date_as_yyyy_mm_dd%20DESC,cftc_contract_market_code&$limit=3500",
  ],
  [
    "coin",
    "Coinbase trades",
    "Spot USD",
    15,
    "https://api.exchange.coinbase.com/products/stats",
  ],
  [
    "perp",
    "Kraken Futures",
    "Perpetuals",
    15,
    "https://futures.kraken.com/derivatives/api/v3/tickers",
  ],
  [
    "poly",
    "Polymarket",
    "Predictions",
    15,
    "https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=100&order=volume24hr&ascending=false",
  ],
  [
    "treas",
    "Treasury Fiscal Data",
    "Fiscal",
    360,
    "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page%5Bsize%5D=30",
  ],
  [
    "metar",
    "Aviation Weather Center",
    "Weather",
    30,
    "https://aviationweather.gov/api/data/metar?ids=KORD,KJFK,KLAX,YBBN,KDSM,KOMA,KICT,KMSP,KFAR,KMEM,KDFW,KIAH,KATL,KSEA,EGLL,YSSY,YMML,YPPH,RJTT,WSSS,EDDF,VHHH,OMDB,CYYZ,LFPG,EHAM&format=json",
  ],
];
export const wide = new Set(extraFeeds.map((r) => r[0]));
const num = (v) =>
  typeof v === "number"
    ? v
    : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)
      ? Number(v)
      : NaN;
export function ingest({ id, url }, text, now, push) {
  const body = JSON.parse(text);
  const add = (name, time, v, unit) => {
    if (Number.isFinite(v)) push(name, time, v, url, unit);
  };
  if(id==="airports")return flightRows(body,add);
  if(Object.hasOwn(venues,id)){
    for(const q of eventBooks(id,body,now).values()){
      add(q.key+" YES bid",now,q.bid/100,"USD");
      add(q.key+" YES ask",now,q.ask/100,"USD");
    }
    return;
  }
  if (id === "gulf" || id === "reefer") {
    // Time-ordered raw reports can end partway through the oldest date.
    // Never use that boundary for an aggregate or assume a missing week is zero.
    if (!Array.isArray(body)) throw Error("expected USDA records")
    const dates = body.map(r => {
      const d = r.date?.split("T")[0]
      const t = Date.parse(d)
      if (!Number.isFinite(t) || new Date(t).toISOString().slice(0,10) !== d)
        throw Error("invalid report date")
      return t
    })
    if (dates.some((t, i) => i > 0 && t > dates[i-1])) throw Error("unordered report")
    const groups = new Map()
    for (const [i,r] of body.entries()) {
      const t = dates[i]
      if (t > now || (body.length >= 5000 && t === dates.at(-1))) continue
      if (id === "gulf") {
        if (r.ams_reg !== "GULF" || r.grain !== "CORN" || !Number.isFinite(num(r.mt)) || num(r.mt)<0)
          throw Error("invalid inspection")
        const totals = groups.get(t) ?? [0,0]
        totals[0] += num(r.mt)
        if (r.port === "MISSISSIPPI R.") totals[1] += num(r.mt)
        groups.set(t, totals)
      } else {
        if (r.destination !== "ATLANTA") throw Error("unexpected freight route")
        if (!r.origin || !(num(r.rpm)>0) || !Number.isFinite(num(r.rpm))) continue
        const routes = groups.get(t) ?? new Map()
        // Same route can be repeated across commodities. Weight each origin once.
        if (!routes.has(r.origin)) routes.set(r.origin,new Set())
        routes.get(r.origin).add(num(r.rpm))
        groups.set(t,routes)
      }
    }
    const median = values => {
      const sorted = [...values].sort((a,b)=>a-b)
      const i = Math.floor(sorted.length/2)
      return sorted.length%2 ? sorted[i] : (sorted[i-1]+sorted[i])/2
    }
    for (const [t,x] of groups) {
      if (id === "gulf") {
        add("Gulf corn inspected for export", t, x[0], "tonnes")
        if (x[0]>0 && x[1]>0) add("Mississippi share of Gulf corn inspections", t, 100*x[1]/x[0], "%")
      } else {
        add("Atlanta refrigerated origin count", t, x.size, "origins")
        if (x.size>=3) add("Atlanta refrigerated freight median",t,median([...x.values()].map(median)),"USD/mile")
      }
    }
    return
  }
  if (id === "cot") {
    for (const x of body) {
      const code = x.cftc_contract_market_code;
      const t = Date.parse(x.report_date_as_yyyy_mm_dd?.slice(0, 10));
      const [oi, long, short] = [
        x.open_interest_all,
        x.noncomm_positions_long_all,
        x.noncomm_positions_short_all,
      ].map(num);
      if (
        !/^[A-Z0-9]{5}[A-Z0-9+]$/.test(code) ||
        !x.market_and_exchange_names ||
        ![oi, long, short].every(Number.isSafeInteger) ||
        !(oi > 0 && long >= 0 && short >= 0 && long <= oi && short <= oi)
      )
        continue;
      const key = code + " " + x.market_and_exchange_names.trim().slice(0, 150);
      add(key + " · open interest", t, oi, "contracts");
      add(key + " · noncommercial long", t, long, "contracts");
      add(key + " · noncommercial short", t, short, "contracts");
    }
  } else if (id === "coin") {
    for (const [pair, record] of Object.entries(body)) {
      if (!/^[A-Z0-9]{1,20}-USD$/.test(pair)) continue;
      const x = record?.stats_24hour;
      if (
        !x ||
        !(
          num(x.volume) > 0 &&
          num(x.low) > 0 &&
          num(x.low) <= num(x.last) &&
          num(x.last) <= num(x.high)
        )
      )
        continue;
      add(pair, now, num(x.last), "USD");
    }
  } else if (id === "perp") {
    const time = Date.parse(body.serverTime);
    if (body.result !== "success" || now - time > 300000) return;
    for (const x of body.tickers) {
      if (
        x.tag !== "perpetual" ||
        x.suspended !== false ||
        !/^PF_[A-Z0-9]+USD$/.test(x.symbol) ||
        !(x.markPrice > 0 && x.indexPrice > 0)
      )
        continue;
      add(x.symbol + " mark", time, x.markPrice, "USD");
      if (x.openInterest >= 0)
        add(x.symbol + " open interest", time, x.openInterest, "contracts");
      add(x.symbol + " relative funding", time, x.relativeFundingRate, "ratio");
      if (Number.isFinite(x.markPrice) && Number.isFinite(x.indexPrice))
        add(
          x.symbol + " basis",
          time,
          10000 * (x.markPrice / x.indexPrice - 1),
          "bp",
        );
    }
  } else if (id === "poly") {
    for (const x of body) {
      if (
        !/^\d+$/.test(x.id) ||
        !x.question ||
        x.active !== true ||
        x.closed !== false ||
        x.acceptingOrders !== true ||
        !(Date.parse(x.endDate) > now)
      )
        continue;
      let outcomes;
      try {
        outcomes = JSON.parse(x.outcomes);
      } catch {
        continue;
      }
      if (JSON.stringify(outcomes) !== '["Yes","No"]') continue;
      const t = Date.parse(x.updatedAt),
        b = num(x.bestBid),
        a = num(x.bestAsk);
      if (now - t > 3600000 || !(b > 0 && b <= a && a < 1)) continue;
      const title = "#" + x.id + " " + String(x.question).slice(0, 220);
      for (const [side, value] of [
        ["bid", b],
        ["ask", a],
      ])
        push(
          title + " YES " + side,
          t,
          value,
          "https://gamma-api.polymarket.com/markets/" + x.id,
          "USD",
        );
    }
  } else if (id === "treas") {
    for (const x of body.data) {
      const values = [
        x.tot_pub_debt_out_amt,
        x.debt_held_public_amt,
        x.intragov_hold_amt,
      ].map(num);
      if (
        !values.every((v) => v > 0) ||
        Math.abs(values[0] - values[1] - values[2]) > 1
      )
        continue;
      values.forEach((v, i) =>
        add(
          [
            "Total US public debt",
            "Debt held by public",
            "Intragovernmental holdings",
          ][i],
          Date.parse(x.record_date),
          v / 1e9,
          "USD bn",
        ),
      );
    }
  } else if (id === "metar" || id === "thermo") {
    const stations = new URL(url).searchParams.get("ids").split(",");
    for (const x of body) {
      const t = x.obsTime * 1000;
      if (!stations.includes(x.icaoId) || now - t > 3 * 3600000) continue;
      if (x.temp >= -90 && x.temp <= 60)
        add(x.icaoId + " temperature", t, x.temp, "°C");
      if (x.wspd >= 0 && x.wspd < 250) add(x.icaoId + " wind", t, x.wspd, "kt");
      if (x.altim >= 850 && x.altim <= 1100)
        add(x.icaoId + " pressure", t, x.altim, "hPa");
    }
  }
}

// Compare only two complete reports on the same dates. Net positions are
// normalized by open interest in each period, never by the later denominator.
export function positioning(metrics) {
  const groups = new Map();
  for (const r of metrics) {
    if (r.id !== "cot") continue;
    const [k, field] = r.name.split(" · ");
    if (!groups.has(k)) groups.set(k, {});
    groups.get(k)[field] = r;
  }
  const changes = [];
  for (const [name, x] of groups) {
    const oi = x["open interest"],
      l = x["noncommercial long"],
      s = x["noncommercial short"];
    if (
      !oi ||
      !l ||
      !s ||
      !(oi.prior > 0 && oi.v > 0) ||
      ![l, s].every(
        (r) =>
          r.t === oi.t &&
          r.previousDate === oi.previousDate &&
          Number.isFinite(r.prior),
      )
    )
      continue;
    if (oi.t - oi.previousDate > 10 * 86400000) continue;
    const net = l.v - s.v,
      share = (100 * net) / oi.v,
      prior = (100 * (l.prior - s.prior)) / oi.prior;
    changes.push({
      name,
      t: oi.t,
      previous: oi.previousDate,
      net,
      oi: oi.v,
      share,
      delta: share - prior,
    });
  }
  return changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}
