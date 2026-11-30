# M6 specification: domain-general hypothesis research

Status: **for the owner's approval** (V19). Prepared on 2026-11-30 under the owner's M6 authorisation, which covers this specification and the immediate work, not the build. Nothing here may be implemented, and no M6 mandate registered, activated or run, and no fuel-price forward window begun, until the owner approves it. M7 (the former promotion path) is not authorised. No capital, trading, wallet or financial authority is introduced.

## Contents

1. Objective and what M6 must prove
2. What exists, and what stays untouched
3. Architecture: the domain contract and the domain-neutral lifecycle
4. The domain contract, element by element
5. Procurement as a v2 domain
6. The second domain: French station-level retail fuel prices
7. The live demonstration
8. Research quality across domains
9. Acceptance criteria
10. Authority and safeguards
11. Implementation plan and effort
12. Risks and limitations
13. Decisions requested

## 1. Objective and what M6 must prove

M6 makes hypothesis-driven research domain-general. A mandate declares its domain through a **versioned domain contract**; one central lifecycle (registration of claims, screening, a frozen nomination, one confirmatory batch, challenges, powered forward predictions, scoring once, evidence, evaluation and reporting) runs every domain, and each domain supplies only what is specific to it: its data, its units and cells, its claims, its tests and its data-quality rules.

M6 is accepted when it shows, on live data, that the same lifecycle runs two materially different economic domains with different implementations: public procurement (M5's domain, re-implemented as a domain of the new lifecycle) and French station-level retail fuel prices. Copying the procurement code with renamed fields would not count: section 6.10 lists what is different in kind.

## 2. What exists, and what stays untouched

- **M5's hypothesis research (v1)** is a complete lifecycle with procurement built into it: the mandate content (`hypothesis-research-v1`), the claim families (`thin-competition`, `premium`), the TED adapter, the engine's tests and statistics, the workers' units, the steward's stages, the evaluation login's decisions and documents, and 37 database functions and 10 triggers that hold it.
- **It stays exactly as it is.** Phase B's ten predictions are scored by it from 2027-01-25. The freeze added with this specification (`tests/architecture/phase-b-freeze.test.ts`, `modules/hypotheses/src/protected.ts`, the golden tests and the end-to-end run of a mandate registered as Phase A's was) fails on any change to that path, and `pnpm mandate forward-preflight` checks the live ledger against it. M6 never edits a frozen file or function: it builds beside them.
- **What M6 shares with M0 to M5, unchanged:** the experiment ledger and its one-counted-attempt rule (M2), verification by another login and the evidence chain with its git anchors, the runtime roles, the mandates' registration and activation by the owner (M4), the recording gateway and budget reservations, the evaluation login, the per-stage cost read model's approach (V17), restart recovery (`pnpm recover`) and the research quality report.
- **What M6 extends, without changing v1's behaviour:** the shared dispatch functions that already decide on a mandate's kind (`check_hypothesis_mandate`, `check_platform_experiment`, `reserve_research_slugs`, `check_provider_call`, `check_mandate_member`, `check_mandate_event`). They are on Phase B's path and in the freeze's baseline (`modules/hypotheses/src/protected.ts`), with every trigger on the tables Phase B writes through. M6 prefers new functions and triggers of its own; where a dispatch function must change, its v1 branch stays byte for byte as 0019 and 0020 define it, shown by a test that extracts both, and the baseline changes in the same commit, with the end-to-end run of a v1 mandate, its scoring outcomes pinned, passing before and after. A new trigger on a table Phase B writes through returns at once for v1 rows, and is added to the baseline in the commit that adds it. Procurement v2's TED reads are paced so that they never share a rate-limit window with Phase B's scoring.

## 3. Architecture: the domain contract and the domain-neutral lifecycle

```
domain contract (owner-registered, versioned, content-hashed)
        │ names
        ▼
domain implementation (code, registered by id@version)      ◄── one per domain
  source adapter · projections · cells · generators · tests · challenges · data quality · patterns
        │ returns standard result envelopes
        ▼
central lifecycle v2 (domain-neutral)                         ◄── one for every domain
  mandate kind hypothesis-research-v2 · steward stages · nomination and freeze ·
  BH batch · challenges · power and eligibility · K predictions · Holm scoring ·
  evaluation-login decisions · evidence · costs · quality record
        │ held by
        ▼
database v2 integrity (generic over envelopes)                ◄── one for every domain
```

**The rule that keeps the lifecycle domain-neutral:** the lifecycle, its database checks and its read models see only the **result envelope** a domain's test returns, never the domain's data:

```ts
interface ResultEnvelope {
  hypothesisId: string;
  claimHash: string; // the canonical claim's SHA-256
  stage:
    | "screen"
    | "confirm"
    | `challenge:${string}`
    | "forward-power"
    | "forward-count"
    | "forward-score";
  pValue: number | null; // one-sided, for the claim's registered direction; null: not testable
  estimate: number | null; // in the family's declared unit
  lower80: number | null; // the lower bound the nomination rule reads
  counts: { units: number; eligible: number; missingShare: number; sourceChanged: boolean };
  minimumsMet: boolean; // the contract's minimums, as the same rule decides at registration and scoring
  details: unknown; // the domain's own figures, shown in dossiers, never read by the lifecycle
}
```

The database recomputes every decision from cited envelopes, as v1 does from its results: Benjamini-Hochberg over a family's confirmation envelopes, Holm over the K forward-score envelopes, incomplete where `minimumsMet` is false or `sourceChanged` is true, and the registration's eligibility from the forward-power envelopes. Each envelope is a counted result of the experiment ledger, re-derived by another login before any decision cites it.

**Adding a third domain** means writing a domain implementation and its source adapter, registering its contract, and (only if its source is new) one provider entry for the recording gateway's allowlist. The lifecycle, the decisions, the database's v2 checks, the evaluation login and the read models do not change. An architecture test enforces it: the lifecycle modules import no domain implementation; the domain registry is the only link.

**New code, by layer** (every name provisional):

| Layer                                 | New                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/contracts`                  | `domains.ts`: the domain contract format, the v2 mandate content, the envelope; per-domain contract parts in each domain's own file                                                                                                                                                                                                                                                  |
| `adapters/research-sources`           | `roulez-eco.ts`: the fuel-price files (section 6.1); TED is reused as it is                                                                                                                                                                                                                                                                                                          |
| `modules/research`                    | `domains/procurement/` and `domains/fuel-prices-fr/`: pure, deterministic domain implementations (no network, no clock, no randomness beyond seeds derived from claim hashes)                                                                                                                                                                                                        |
| `modules/domains` (new)               | the domain registry: id@version → implementation, with each implementation's code hash recorded in its contract                                                                                                                                                                                                                                                                      |
| `modules/lifecycle` (new)             | the v2 steward stages, the evaluation login's v2 decisions and documents, the v2 read models; it imports `modules/domains`, never a domain directly                                                                                                                                                                                                                                  |
| `modules/experiments`                 | v2 unit kinds in the workers (`domain-data-v1`, `domain-generate-v1`, `domain-test-v1`), dispatched to the registry                                                                                                                                                                                                                                                                  |
| `packages/database`                   | migrations 0021+: `research_domains`, `domain_hypotheses`, `domain_decisions`, `domain_batches`, `source_blobs`, their grants, the v2 integrity functions and triggers, the dispatch branches                                                                                                                                                                                        |
| `apps/api`, command centre            | the v2 register, claim and dossier pages (domain details rendered from each domain's declared fields), the domain contract page, and the quality report page                                                                                                                                                                                                                         |
| `apps/scheduler`, workers, evaluation | **Per-mandate holds**: a held mandate's loop is skipped by the steward (`SCHEDULER_STEWARD_HOLD`), its jobs are not claimed by workers and its decisions are not recorded by the evaluation pass, so that a restart holds only the protected mandate while every other one resumes; `pnpm recover` passes its protected mandates to all three, replacing today's whole-process holds |

`source_blobs` keeps each source file the workers read once, by SHA-256, append-only (workers insert, every runtime role reads, nobody updates or deletes): a fuel-price year file is 30–35 MB compressed, too large to repeat in every recorded call. A recorded call cites the blob; a verification re-derives from the same bytes.

## 4. The domain contract, element by element

A domain contract is canonical JSON, declared by its SHA-256, registered by the owner only (`pnpm domain register`), immutable (a change is a new version), and named by a v2 mandate as `{ id, version, contentHash }`. The database refuses a mandate naming an unregistered contract or a hash that differs. A contract has ten parts, as the owner listed them; section 6 gives the fuel domain's values, section 5 procurement's.

| Part                                 | What it fixes                                                                                                                                                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. **Data adapter**                  | The source and provider id, the files or endpoints and how they are read, how responses are recorded and replayed, the projection's version, the source's licence and attribution, and the retention of what is recorded                                     |
| 2. **Population and cells**          | The unit of observation (a lot, a station), the cell key (country × CPV group × procedure; département × fuel × road class), what is excluded and why, and how a unit enters, leaves or changes                                                              |
| 3. **Claim and hypothesis families** | Each family's claim template, its registered direction, its estimate's unit, the parameters a claim may vary (and their ranges), the canonical claim and its hash, and the patterns that make two claims "the same" for the diversity rule                   |
| 4. **Screening methodology**         | The exploration window, the standard tests each registered claim receives, the nomination rule (for example, the exploration lower bound) and the nominations per family (N)                                                                                 |
| 5. **Confirmation methodology**      | The confirmation window (disjoint from exploration, read only after the freeze), the one confirmatory test per nominated claim and the batch's multiplicity procedure and level                                                                              |
| 6. **Forward-testing methodology**   | K, the window's length and how it is placed after registration, the power required, the minimum effect, the eligibility rule (the same at registration and at scoring), the diversity rule, extension or none, the scoring test and Holm's family-wise level |
| 7. **Challenge procedures**          | The kinds, what each tests, who may run them (never the proposer), the minimum per confirmed claim, and the placebo calibration of the whole pipeline                                                                                                        |
| 8. **Data-quality requirements**     | What makes an observation valid (fresh, within bounds, not closed or out of stock), what makes a unit valid over a window, the missing share above which a test is incomplete, and what "the source changed" means                                           |
| 9. **Statistical requirements**      | The test statistics, their resampling (permutations or bootstrap, with counts and seed derivation), the levels (q, family-wise), power and minimum counts, and the calibration's tolerance                                                                   |
| 10. **Budget and resources**         | The hypotheses budget (H, never raised), provider calls, bytes, worker time and priced spend (zero for both M6 domains), and the duration                                                                                                                    |

The v2 mandate names a contract and chooses, within the ranges the contract declares, its windows' dates, its population of agents (collector, generators, challengers, a model proposer optionally), its budget and its duration. Everything that changes what a test means lives in the contract, so two mandates of one contract version are studies of the same design.

## 5. Procurement as a v2 domain

`procurement-v2` is the procurement domain on the new lifecycle: the same TED source, cells, families, tests and challenges as M5, packaged as a domain implementation that **imports** the frozen engine functions (`forwardCount`, `forwardScore`, the screening and confirmation tests, the generators) and wraps their results in envelopes. It modifies none of them. A golden equivalence test runs the v1 engine and the v2 domain on the same fixed inputs and requires the same p-values, estimates and decisions; a later change to either side fails it.

Phase B's mandate stays a v1 mandate, scored by v1. `procurement-v2` exists so that the demonstration shows two domains on one lifecycle, and so that later procurement research uses the general path. It inherits V17's rules as contract requirements: eligibility checked at registration by the scoring rule, distinct patterns among the predictions, per-stage costs.

## 6. The second domain: French station-level retail fuel prices

**The research question** (the owner's): does a retail fuel station with limited nearby competition consistently charge more than comparable stations in the same département?

**What the answer can and cannot be.** The research can establish an **observed, conditional price difference**: stations meeting a declared isolation definition charge, on average and consistently over a window, more than stations with several competitors in the same département, matched on what the data describe. It cannot by itself establish that the lack of competition **causes** the difference: costs the data do not show (land, volume, wages, delivery), brand and ownership (absent from the data), and the choice of where stations locate all differ with isolation, and high prices can attract entry. Every claim, decision, dossier and report of this domain is worded as an association ("isolated stations charge more than comparable stations"), never as a competition effect; section 6.11 names the causal extension M6 does not claim.

### 6.1 The data

- **Source:** the French government's open fuel-price data (prix-carburants.gouv.fr), published as files at `https://donnees.roulez-eco.fr/opendata/`: `annee/<YYYY>` (one ZIP per year since 2007; the current year's is rewritten daily: 2026's was 34.1 MB compressed, last modified 2026-11-29 23:41 UTC), `jour` (the previous day, about 1.1 MB; `jour/<YYYYMMDD>` serves a past day for about five weeks) and `instantane` (the latest prices). Each station (`pdv`) has an `id`, `latitude` and `longitude` (WGS84 × 100,000), postal code (`cp`), `pop` (`R` road, `A` motorway), address, opening hours (including `automate-24-24`), services, and its prices (`prix`: fuel `nom` among Gazole, SP95, SP98, E10, E85 and GPLc, `valeur` in euros per litre, `maj` the time of the change); the day and year files also carry closures (`fermeture`) and shortages (`rupture`, temporary or definitive, with start and end). The files are XML in ISO-8859-1.
- **Scale** (read on 2026-11-29 and 30): the latest-prices file listed 9,830 stations, 9,394 road and 436 motorway, with Gazole at 9,474, SP98 at 7,596, E10 at 7,428, E85 at 3,942, SP95 at 2,824 and GPLc at 1,501, and 208 with no current price; the day file of 2026-11-29 held 9,952 stations, 32,768 price records, 24,283 shortage records and 63 closures. No brand or operator is published.
- **Adapter (`roulez-eco-v1`):** fetches a year file (or, during a forward window, the day file) through the recording gateway, records its bytes once in `source_blobs` and its call (URL, HTTP status, `Last-Modified`, SHA-256, size) in `provider_calls`, with the generic user agent; projects it, deterministically, into **station-day** records per fuel (section 6.4). The projection is a pure function of the recorded bytes, so a verification by another login re-derives it exactly from the same blob, never from a new download.
- **Licence and retention:** Licence Ouverte / Open Licence (Etalab). Reuse, including storage, transformation and publication of derived results, is permitted with attribution to the publisher and the date of the data. The contract records the licence version as published on the dataset's page on the day it is registered. Recorded files and projections are kept for the ledger's life; reports and pages carry the attribution "Prix des carburants en France, Ministère de l'Économie, data of <dates>". The data describe businesses, not people.

### 6.2 Population, geography and cells

- **Unit:** a station (its `id`), observed per fuel and per day.
- **Excluded:** the overseas départements (postal codes 971–976), where fuel prices are set by prefectoral order, so a price difference there says nothing about competition; stations with no valid coordinates; stations never priced in the window.
- **Département:** from the postal code: its first two digits; 2A for 20000–20199 and 2B for 20200–20699 (Corsica). A postal code occasionally belongs to a neighbouring département's delivery office; the domain records how many stations' codes it cannot assign and leaves them out.
- **Road class:** `pop`. Motorway stations sell behind tolls under concession contracts: they are never competitors of road stations, and the first contract leaves them out of the claims (a motorway family would answer a different question).
- **Cell:** (département, fuel, road class R). The fuels studied in the first contract: Gazole, E10 and SP98, the three sold widely enough for most départements to reach the minimums (section 6.6). A claim covers one cell, or two or three cells of one fuel in one région, so that small départements can be pooled where the cells are alike.

### 6.3 Competitors and isolation, beyond distance

Distance alone does not establish that two stations compete. The domain defines a competitor of station `s`, for fuel `f` on day `d`, as another station `t` that:

1. is within the claim's radius `r` of `s` in straight-line (great-circle) distance; the data carry no road network, so the radius is a declared proxy, and the radius-robustness challenge (6.8) tests that a claim does not hang on its exact value;
2. sells `f`, with a valid price that day (6.5);
3. is open, with no shortage of `f`, that day;
4. is of the same road class (road stations compete with road stations);
5. is a different station.

Stations of one operator count as competitors of each other, because the data do not say who owns what: this understates local market power, and is a stated limitation.

**Isolation** is a claim parameter: `isolated(r, k)` means at most `k` competitors within `r` (the first contract: `r` ∈ {3, 5, 8} km, `k` ∈ {0, 1}). **The comparison group** is road stations of the same cell with at least three competitors within the same `r`. Competitor sets are computed per day from the stations open and priced that day, so openings, closures and shortages change them as they happen. **A station's group over a window** is the one it is in on at least 80% of its valid days; a station in neither group that often (its competitors come and go) is in neither group for that window, and is counted, never assigned.

**Matching on what else differs:**

- **Density stratum:** the number of road stations within 20 km, in three strata (up to 5, 6 to 20, more than 20). Isolated stations are mostly rural; comparing them with urban stations would measure urbanity. Every test compares within strata, and a stratum with no station of either group contributes nothing (no extrapolation outside common support; a claim whose cell has no common support is untestable, not tested).
- **Service profile:** four facts the data give: an unstaffed 24/24 card automat, a truck lane, a food shop and a car wash. Automat-only stations are often supermarket stations, which price low; truck-lane stations serve a different market. The profile is the stratum of the matched-profile challenge (6.8).

### 6.4 Price measurement and baseline

- **Station-day price** `p(s, f, d)`: the time-weighted mean of the price in force over the calendar day in Paris time, each `maj` starting a price that holds until the next. The price in force at midnight comes from the last change before it, read from the same year file (or the previous year's last record on 1 January).
- **Baseline** `b(c, f, d)`: the median station-day price, that day, of the comparison group's stations in the same département, road class and density stratum.
- **Relative price** `x(s, f, d) = p(s, f, d) − b(c, f, d)`, in euro cents per litre: the same-day comparison removes the common movements of wholesale prices and taxes. "Comparison stations" means the comparison group in the same département, road class and density stratum, nothing more: the matching is only on what the data describe.
- **Over a window:** a station's level `L(s) = mean x(s, f, d)` over its valid days, and its consistency `C(s)` = the share of its valid days with `x(s, f, d) > 0`.

### 6.5 Data quality: missing, stale and changed records

| Case                       | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Stale price**            | A station-day is invalid if the price in force at its end was last changed more than 7 days before: a station that stops reporting keeps a price on the site that no longer describes what it charges. Rarely updated stations are more often rural, so the share removed is reported by group, and the `update-frequency` challenge tests the claim among frequently updated stations only                                                                                                                                                                                                |
| **Out of bounds**          | A price outside 0.50–4.00 €/L, or more than 50 cents from the cell's median that day, is invalid, and counted                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Closed or out of stock** | A station-day with a closure, or a shortage of the fuel, is not observed for that fuel; the station is not a competitor that day. A definitive shortage means the station no longer sells the fuel: from its start, the station is outside that fuel's cells                                                                                                                                                                                                                                                                                                                               |
| **Valid station**          | At least half the window's days valid (14 of a 28-day forward window)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Missing share**          | Invalid station-days among eligible ones; above 30% in a claim's cells, the test is incomplete                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Changed record**         | A station whose coordinates move more than 500 m, or whose road class changes, between the windows of one study is treated as a new station from the change; one that appears or disappears enters or leaves competitor sets from that day                                                                                                                                                                                                                                                                                                                                                 |
| **Source changed**         | The day files are kept by the publisher for about five weeks (on 2026-11-30, the file of 2026-10-25 was served and that of 2026-10-15 was not). During a forward window a worker records them twice, at the window's middle and after its close, which covers every day within their retention without a daily process; they are **recorded, never tested** before the close. At scoring, if the year file's prices for the window differ from the day files' on more than 1% of station-days, the source has changed under the test: the prediction is incomplete, never a pass or a fail |

Every rule is counted and reported: how many station-days, stations and cells each removed.

### 6.6 Claim families, screening and minimum observations

| Family                  | Claim                                                                                                                                                       | Estimate                                                                     | Test                                                                                                                                                                                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isolation-premium`     | In the claim's cells, `isolated(r, k)` stations charge more than the comparison stations (three or more competitors within `r`): the difference is positive | Difference in mean `L(s)`, isolated minus comparison, within strata, in c€/L | One-sided stratified permutation test of no difference: isolation labels permuted within spatial blocks (20 km grid cells) inside density strata, so that stations near each other are never treated as exchangeable with stations far away; 10,000 permutations seeded from the claim's hash and the stage |
| `isolation-consistency` | The same stations charge more than the baseline on more of their days than the comparison stations do                                                       | Difference in mean `C(s)`                                                    | The same permutation test on `C(s)`                                                                                                                                                                                                                                                                         |

The **station** is the unit of every test: days are averaged within a station before any comparison, so ten thousand station-days of one station never count as ten thousand observations.

**Minimum observations**, in every window: at least 5 valid isolated stations and 10 valid comparison stations in strata that hold both, for a claim to be testable; fewer is untestable at screening and confirmation, incomplete forward.

**Feasibility, from the real data.** In the latest-prices file of 2026-11-29, 9,041 road stations in metropolitan France sold Gazole; 2,310 had no other such station within 3 km, 1,478 none within 5 km and 728 none within 8 km. Counting isolated stations (no competitor) and comparison stations (three or more) only in the density strata that hold both, 85 of the 96 départements reached the minimums at 3 km and at 5 km, and 68 at 8 km. This is one snapshot, before the validity rules of 6.5 and for one fuel; the exploration window will give the true counts, and cells below the minimums are untestable, not tested.

**Screening:** the exploration window (the first contract: 2025-01-01 to 2025-11-30). The scanner generator enumerates cells × radius × `k` × family within the hypotheses budget H (fixed in the mandate, never raised); a model proposer may add claims (optional; no model key is required for M6). Every registered claim is tested once; the nomination rule is the exploration lower bound (the 80% lower bound of the estimate above the family's minimum effect; the tests themselves test for a positive difference, and the minimum effect sizes the nomination and the forward power), at most N per family, then frozen.

### 6.7 Confirmation, forward prediction and scoring

- **Confirmation:** a disjoint later window (the first contract: 2025-12-01 to 2026-11-30, a full year, so that every season, the forward window's included, is in it), read only after the freeze. Each nominated claim is tested once, in one batch, with Benjamini-Hochberg within each family at q = 0.05.
- **Power and eligibility at registration:** for each confirmed, unrefuted claim, the number of valid isolated and comparison stations expected in a 28-day window and the variance of `L(s)` are taken from the confirmation window; the claim is forward-testable if a 28-day window reaches the minimums **by the same rule scoring will apply**, with power at least 0.8 for its minimum effect at Holm's smallest level (family-wise 0.05 over K). The minimum effect is the confirmation's lower 80% bound, and never below 1.0 c€/L for `isolation-premium` or 0.10 for `isolation-consistency`.
- **K predictions** (at most 10), chosen by smallest confirmatory p-value first (ties, which the permutation floor of 1/10,001 makes common, broken by the larger confirmatory lower bound, then by the claim's hash) under the diversity rule: no two predictions share a pattern (fuel and région, whatever the family), so that the two families on the same stations, or overlapping cells, are never counted as two findings.
- **The window:** 28 consecutive days, starting the day after the forward registration is recorded, committed to git and anchored; nothing of the window exists when the predictions are fixed. No extension: fuel prices are published daily for every station, so a short window is a data problem (incomplete), not a reason to wait longer.
- **Scoring:** once, as soon as the year file's `Last-Modified` is at least three days after the window's last day (late updates settle), by the registered test on the window's station-days, with Holm at family-wise 0.05 across the K: `forward-validated` where Holm rejects, `forward-failed` where it does not, `incomplete` where the minimums, the missing share or the source check fail (counted at p = 1 in Holm's family, as in M5). Beside each outcome, and deciding nothing, the naive predictor: each isolated station's confirmation-window level, as a forecast of its forward level, and its error.
- **Revision check:** the day files recorded at the window's middle and after its close (6.5): two sessions or a scheduled worker, not a daily one. What validation means: the forward test is **out of time on the same stations**: it shows that a difference measured before continued into an unseen period, not that it holds for other stations. A contract may instead hold stations out (split by spatial block before exploration); the first contract does not, and its report says so.

### 6.8 Challenges (confounders)

Each confirmed claim faces at least three of these, each run by a challenger agent that did not propose it, on the confirmation window; an upheld challenge refutes it:

| Challenge               | Confounder it addresses                                                                                                                                                  | Upheld when                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `matched-profile`       | **Station type**: supermarket automats, truck stops, staffed shops                                                                                                       | Within service-profile strata (on top of density), the estimate's one-sided 80% upper bound falls below the minimum effect          |
| `per-stratum`           | **Location**: urban and rural differences that density strata only partly absorb                                                                                         | In a density stratum that meets the minimums on its own, the estimate's one-sided 80% upper bound falls below the minimum effect    |
| `radius-robustness`     | **The distance proxy**: a knife-edge radius                                                                                                                              | At the radius 2 km shorter and 2 km longer, the estimate's upper bound falls below the minimum effect, or the estimate changes sign |
| `wholesale-direction`   | **Sticky prices**: a station that updates rarely looks expensive while wholesale prices fall and cheap while they rise                                                   | In the weeks the département's median rose, or in those it fell, the estimate's upper bound falls below the minimum effect          |
| `update-frequency`      | **Stale reporting** that the 7-day rule leaves in                                                                                                                        | Among stations that change their price at least twice a week, the estimate's upper bound falls below the minimum effect             |
| `day-file-rederivation` | **The data path**: the year file's history against the day files, on sampled days of the confirmation window still within the day files' retention (its last four weeks) | The two disagree on more than 1% of sampled station-days in the claim's cells                                                       |

**How a challenge decides.** A challenge refutes a claim only when the data it reads **contradict** the claim (its upper bound below the minimum effect, or a reversed sign), never because a smaller subset lost significance: a subset has less power, and a lack of evidence is not evidence against. A challenge whose subset does not reach the minimums is **untestable**: recorded, and not counted. A claim needs at least three testable challenges, none upheld, to be forward-registered; with fewer it is recorded as insufficiently challenged, not refuted, and is not predicted. **Road type** is handled by construction (motorway stations are neither claims nor competitors). **Placebo calibration:** before confirmation, the whole pipeline runs on placebo copies in which pseudo-isolation is assigned to whole spatial blocks at random, keeping the spatial clustering of prices, so that a test that treats nearby stations as independent would make discoveries the contract does not allow, and the mandate would stop for a person.

### 6.9 Statistics, multiplicity and budget

- Every p-value is one-sided in the claim's registered direction, from a stratified permutation test (10,000 permutations, seeded from the claim's hash and the stage, so another login re-derives it exactly).
- Multiplicity: H fixed in advance and never raised; nominations capped (N per family); Benjamini-Hochberg over each family's confirmation batch; Holm over the K forward predictions; challenges at 0.05 each, a claim refuted by any; the calibration's tolerance in the contract.
- Budget (the first contract): H = 2,000 hypotheses; at most 40 provider calls in exploration and confirmation (a few year files, re-read never), 40 in the forward window (day files), 500 MB; worker time bounded by the mandate's duration; no priced provider, $0 spend. A year file's projection is streamed, never held whole in memory.

### 6.10 Why this is a second domain, not procurement renamed

| Aspect            | Procurement (M5)                                               | Fuel prices (M6)                                                                                              |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Unit and outcome  | A contract lot; the number of bids (a count), the price ratio  | A station; a continuous price, every day                                                                      |
| Market definition | A classification cell (country × CPV group × procedure)        | A spatial neighbourhood computed from coordinates, per day, with road class, opening and stock                |
| Data              | Notices by publication date, one API, events                   | A daily panel of price changes, accumulated year files, time-weighted                                         |
| Baseline          | The rest of the country's share                                | The same day's matched comparison median                                                                      |
| Test              | Binomial with a design effect; bootstrap of ratios             | Stratified permutation on station means                                                                       |
| Data quality      | Missing bid counts; the source's reported totals               | Staleness, bounds, closures, shortages, moved stations, revisions                                             |
| Challenges        | XML re-derivation, dominant buyer, buyer-clustered uncertainty | Matched profile, rural only, radius robustness, wholesale direction, update frequency, day-file re-derivation |
| Forward           | 8 weeks, extended once                                         | 28 days, no extension, a daily revision check                                                                 |

What the two share is exactly what the lifecycle owns: registration, the budget, the freeze, the batch, the challenges' place, the forward registration, scoring once, the envelope, the evidence and the decisions.

### 6.11 Not claimed: causality

An extension M6 does not include, and the specification names so that no report implies it: an **entry-and-exit event study**: when a competitor opens or closes within `r` of a station, does that station's relative price change, compared with similar stations where nothing changed? It is closer to a causal answer (a difference in differences), but openings are themselves chosen, and events are few in a year. It would be a later family of the same contract version's successor.

## 7. The live demonstration

Run once the build is accepted, with the owner registering and activating each mandate:

1. **Fuel prices, live.** A `fuel-prices-fr` v2 mandate: exploration on 2025-01-01 to 2025-11-30, confirmation on 2025-12-01 to 2026-11-30 (both real, published data), challenges, calibration, and up to 10 forward predictions registered for a 28-day window that begins the day after registration, scored once after it closes. The demonstration is accepted on its conduct, not on its findings: if no claim survives confirmation and challenge, or none is forward-testable, the record says so, and that is a valid result.
2. **Procurement on the same lifecycle.** A `procurement-v2` mandate on TED, smaller than Phase A (for example two countries and two CPV divisions, cells disjoint from Phase B's), through exploration, confirmation, challenges and forward registration; its forward window (8 weeks) is scored when it closes, after M6's acceptance if need be.
3. **One lifecycle, shown.** Both mandates in one ledger, their registers and dossiers in the same command-centre pages, their decisions recorded by the same evaluation login under the same rules, and both in the research quality report beside M4 and M5.
4. **Restart during the window.** A restart of the machine during the fuel window, brought back by `pnpm recover` with the fuel mandate protected: nothing forward tested or scored early (the day files are recorded, not tested), its loop resumed by a person, while Phase B stays held and other mandates resume.
5. **Phase B undisturbed.** The freeze gate green at every commit and `pnpm mandate forward-preflight` verified on Phase A's ledger at the end.

**Timing.** Approval in early December 2026 and a build of about four weeks would put the fuel forward window in late January or February 2027, scored by early March 2027, near Phase B's extension date (2027-03-22).

## 8. Research quality across domains

The research quality report added with this specification (`pnpm mandate quality`, `research/quality/RESEARCH-QUALITY-REPORT.md`) already sets M4 and M5 side by side in one shape, unranked, each with its procedure, counts, rates with their counts, evidence, resources and limitations. M6 adds each v2 domain as a methodology of its own (`procurement-v2`, `fuel-prices-fr-v1`), read from the same v2 records, and a command-centre page for the report. The fuel domain's fixed limitations include those of sections 6.3 and 6.11: straight-line distance, no ownership data, association rather than causation.

## 9. Acceptance criteria

M6 is accepted when every criterion holds, each shown by a test, a demonstration record or both:

1. **The domain contract** is canonical, content-hashed, versioned, registered by the owner only, immutable, and covers the ten parts of section 4; a mandate naming an unregistered contract or a different hash is refused by the application and the database.
2. **The lifecycle is domain-neutral**: an architecture test shows the lifecycle modules import no domain implementation, and its decisions read only envelopes.
3. **The v2 database checks** hold the same guarantees as v1's, generically: registration within H; decisions by an evaluation login only, recomputed from cited counted results verified by another login; nominations frozen before the confirmation window is read; one confirmatory batch; BH and Holm recomputed; forward registration before the window, eligibility by the scoring rule, distinct patterns; scoring once, after the window. Each is tested with a refusal for every role.
4. **Procurement v2** is a domain implementation, equal to v1's engine on fixed inputs (golden equivalence test), with v1 untouched.
5. **The fuel domain** reads real files through the recording gateway, records them once, projects them deterministically, and every projection and test is re-derived by another login; every data-quality rule of 6.5 is applied and counted.
6. **The calibration** on placebo copies passes before confirmation, and is shown failing when deliberately broken.
7. **The live demonstration** of section 7 is recorded with real data and prospective predictions, scored after the window closes, its anchor committed.
8. **Research quality**: the report covers M4, M5, procurement v2 and fuel prices, unranked, with their limitations.
9. **Resilience**: a restart during a forward window is recovered without early tests or scoring, with holds per mandate (a held mandate's loop, jobs and decisions), every other mandate resuming.
10. **Phase B**: the freeze holds at every commit, and each change to a shared dispatch function keeps its v1 branch byte for byte (a test); Phase B's pre-flight verifies at the end; Phase B's ten predictions, registration, anchor, rules and windows are unchanged.
11. **The gate** (`pnpm check`) passes at every commit, in CI if it runs by then, and one independent review of the milestone has been answered.

## 10. Authority and safeguards

- The owner registers domain contracts and v2 mandates, and activates and resumes mandates; the loop may only pause or end one (V5). A mandate never raises H, its budget, its duration or its population.
- Research only, in Environment A: no trading, capital, wallet, bidding, pricing action or promotion authority; a validated association is evidence for a person's review, never an action.
- Agent runtimes never receive database credentials; workers read sources only through the recording gateway with the generic user agent; no personal data are collected.
- A model provider stays optional: the fuel domain's scanner needs none, and no M6 criterion depends on a model key.
- Phase B is protected throughout (section 2); per-mandate holds and `pnpm recover` keep its scoring a person's act.

## 11. Implementation plan and effort

| Work package | Content                                                                                                                                      | Estimate (sessions of focused work) |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| W1           | Contracts: the domain contract format, the v2 mandate, the envelope; the domain registry; `pnpm domain register`                             | 1                                   |
| W2           | Database 0021+: v2 tables, grants, generic integrity functions and triggers, dispatch branches, `source_blobs`; refusal tests per role       | 2                                   |
| W3           | The v2 lifecycle: steward stages, evaluation decisions and documents, read models, costs; architecture test of neutrality                    | 2                                   |
| W4           | `procurement-v2` domain and its golden equivalence with v1                                                                                   | 1                                   |
| W5           | The fuel source adapter, recorded blobs, streaming projection, data-quality rules                                                            | 1.5                                 |
| W6           | The fuel domain: cells, competitors, isolation, strata, families, permutation tests, challenges, calibration, power and eligibility, scoring | 2                                   |
| W7           | API and command centre: v2 pages, contract page, quality report page; scheduler hold                                                         | 1.5                                 |
| W8           | Failure and mutation tests, review, fixes, documentation                                                                                     | 1.5                                 |
| W9           | The live demonstration (section 7), its records and the owner's report                                                                       | 1, then the forward window          |

About 13 to 14 sessions before the forward window, which then runs 28 days plus three days' settling before scoring.

## 12. Risks and limitations

- **No common support.** In many départements isolated stations may all be rural and competitive ones all urban: those cells are untestable, and the study may be narrower than the map suggests. It is reported, not worked around.
- **Distance is a proxy.** Straight-line distance misjudges valleys, rivers and motorway barriers; the radius-robustness challenge and the stated limitation are the answer, not road routing.
- **Unobserved ownership.** A chain's neighbouring stations count as competitors: isolation is understated, and a premium, if any, more conservative.
- **Spatial dependence.** Prices of neighbouring stations move together and isolation is clustered: permutations within spatial blocks and spatially structured placebos guard against p-values that are too small, at a cost in power.
- **The same stations again.** The forward window measures the stations confirmation measured: validation shows persistence out of time, not that the difference holds for other stations.
- **Prices move together.** Over 28 days, a strong wholesale trend can make sticky prices look like premia; the wholesale-direction challenge tests it on confirmation, not forward.
- **Revisions.** Without a daily worker, scoring cannot check the year file against what was published day by day.
- **Effort.** The estimate assumes the source stays as observed on 2026-11-29; a change of format would add adapter work.
- **Durability.** A ledger in a session can be lost: the forward test should run on a hosted database (P0-010, option B) with backups (P0-012).

## 13. Decisions requested

1. **Approve this specification** for implementation, or amend it.
2. **The fuel domain's first contract values** as proposed: windows (exploration 2025-01-01 to 2025-11-30, confirmation 2025-12-01 to 2026-11-30), fuels (Gazole, E10, SP98), radii (3, 5, 8 km), K ≤ 10, a 28-day window without extension, family-wise 0.05, power 0.8, minimum effects (1.0 c€/L; 0.10).
3. **The procurement v2 demonstration's scope** (two countries and two CPV divisions, disjoint from Phase B's cells), or another.
4. **Hosting for the forward test** (`docs/decision-support/M6-OPERATIONAL-PREREQUISITES.md`): option B (hosted database) with backups is recommended; without it the forward test runs in sessions, at their risk.
5. **The daily revision check** during the window (a worker once a day): recommended, and only possible with hosting option C or a session each day.
