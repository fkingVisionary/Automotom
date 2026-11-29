# EAE after M5 Phase A: roadmap and proposed next milestone

**Status:** a proposal for the owner's decision, written on 2026-11-29 at the owner's request after M5 Phase A was accepted (V18, `895d782`). It decides and authorises nothing. M5 Phase B is outstanding and protected; M6 as the plan now names it (the promotion path) is not proposed here.

**The question.** How EAE can keep evolving while the first prospective experiment runs, without touching it: which next research capability is most valuable, which engineering creates real capability, and what can start now.

**The recommendation in one paragraph.** Make hypothesis research domain-general, and prove it on a second domain that is structurally different from procurement: **station-level retail fuel prices in France**, open data published daily since at least 2019 under the government's open licence. It tests the same economic idea that M5 tests (does thin competition show up in outcomes?) on prices rather than bids, with daily data that lets a full prospective cycle finish in weeks rather than months. Build it as a new mandate kind beside the procurement one, so that the code Phase B is scored with does not change. Start now with a guard that freezes Phase B's scoring path, a Phase B pre-flight check, restart resilience, and the next milestone's specification for approval.

## 1. What must not move

Phase B's ten predictions, their registration (`research/m5/forward-registration.json`, document hash `d133d910…`), evidence anchor (`research/evidence-anchors/479396f7-…/2026-11-29.json`), statistical procedures, minimum observation requirements, forward window (2026-11-30 to 2027-01-24) and extension (to 2027-03-21) are immutable (V17, V18). Nothing proposed here reads the forward window, changes the procurement mandate kind, or edits a function or file that Phase B's scoring runs.

Three measures make that mechanical rather than a matter of care (section 5, A1 and A2):

- **A freeze of the scoring path.** A tag `m5-phase-b-baseline` at `895d782`, and an architecture test that lists every file and database function Phase B's counting and scoring run (the forward count and score in the engine, the procurement projection and the TED adapter, the workers' hypothesis units, the module's forward decisions and documents, and the forward-scoring branch of `check_hypothesis_batch`) with its SHA-256. The gate fails if any changes. Changing one becomes an owner decision, as `research/frozen/` is today.
- **Phase B is scored by the frozen code.** The runbook runs scoring from the tag, whatever `main` holds by then.
- **A read-only pre-flight.** It checks the registration's document hash and the anchor against the ledger (or a restored copy), states what can and cannot be replayed, and refuses to read TED before 2027-01-25.

## 2. Where EAE can go: domains assessed

What a domain needs to fit the architecture: real data obtainable without scraping or terms the platform cannot honour; typed claims that can fail; a forward window that new records fill within weeks; and economic relevance that can be measured, not asserted.

| Domain and source                                                                                    | Access (checked 2026-11-29)                                                                                                                    | Falsifiable claims                                                                                                                                                           | Forward speed                               | Fit and verdict                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Retail fuel prices, France** (DGCCRF, `prix-carburants.gouv.fr`; files at `donnees.roulez-eco.fr`) | Open, no key: annual archives (2019 and 2024 checked, about 25 MB zipped each), a daily file (yesterday) and a 10-minute feed; Licence Ouverte | A station with no competitor within r km prices above the rest of its département for the same fuel and road type; dispersion within a cell exceeds the rest's; both persist | Daily: a 4-week forward window is plausible | **Recommended second domain.** About 9,800 stations with coordinates, postcode, road or motorway, services and per-fuel prices with timestamps; no brand. Structurally different from procurement (prices, space, daily panel) yet the same economic question |
| Retail fuel prices, UK (statutory Fuel Finder, from 2026)                                            | Open data scheme; the API needs OAuth client credentials                                                                                       | As above, and cross-country comparisons with France                                                                                                                          | Near real time                              | A later cross-market extension; history starts in 2026                                                                                                                                                                                                        |
| EU Weekly Oil Bulletin (DG ENER)                                                                     | Free Excel downloads, weekly national prices with and without taxes since 2005                                                                 | Pass-through and tax questions at country level                                                                                                                              | Weekly                                      | A reference series for the fuel domain, not a domain on its own                                                                                                                                                                                               |
| **Open-source package ecosystems** (npm downloads and registry metadata; GitHub)                     | npm's downloads API answers without a key; GitHub's API needs a token for useful rate limits                                                   | Packages with fast-growing demand (downloads, dependents) and thin supply (one maintainer, stale releases) stay under-supplied; demand gaps persist                          | Weekly                                      | **The best accessible proxy for "digital marketplace demand gaps" and "underserved online markets".** A candidate third domain once the framework is proven                                                                                                   |
| Wikimedia pageviews (REST API)                                                                       | Answers without a key; its licence is stated as CC0 only by third parties, to confirm with Wikimedia                                           | Attention as a demand signal for other domains                                                                                                                               | Daily                                       | A covariate (demand) for other domains, not a domain                                                                                                                                                                                                          |
| Stack Exchange data dumps                                                                            | Since 2024 the official dump needs a login and terms restricting some uses, which critics say conflict with CC BY-SA; terms unconfirmed        | Unanswered demand by topic                                                                                                                                                   | Quarterly                                   | Not now: the terms need the owner's legal reading first                                                                                                                                                                                                       |
| Commercial marketplaces and app stores (Amazon, app stores, Etsy, eBay); Google Trends               | Partner keys and terms, or scraping, which the platform does not do; Google Trends has no official API                                         | Demand gaps, pricing                                                                                                                                                         | Varies                                      | **Excluded**: no access the platform can honour                                                                                                                                                                                                               |
| EU public procurement, a new mandate (TED)                                                           | As in M5                                                                                                                                       | As in M5, under V17's rules                                                                                                                                                  | 8 to 16 weeks                               | Possible at any time, but it adds little capability, and Phase B should inform its settings first                                                                                                                                                             |

**What this says about the domains the owner listed.** Pricing and information asymmetries, and commercial inefficiencies such as local market power, are well served by open price data: fuel first. Fragmented and underserved online markets and digital demand gaps are mostly behind closed or restrictive terms; the honest, accessible version is open-source ecosystems, where demand and supply are both observable. Emerging opportunities and cross-market analysis come from combining domains once two exist (fuel with the Oil Bulletin; ecosystems with attention data), not from a domain of their own. Every result stays in Environment A's terms: a research claim with its evidence and what it does not establish, never a commercial opportunity.

## 3. The most valuable next capability

**Domain-general hypothesis research**, the reusable core of the ecosystem: a domain is something a mandate declares, not something the code is written around. Today the claim grammar (CPV group, country, procedure), the families (thin competition, premium), the projections and the database checks are procurement's (about 170 lines of migration 0019 alone name CPV groups, procedures or TED). A second domain written the same way would make two projects; written once as a contract, it makes an ecosystem.

What a domain would declare:

- its observation unit and source adapter (a TED lot; a station-day price), with the recorded, hashed provider calls M4 and M5 already have;
- its cell grammar (CPV × country × procedure; département × fuel × road type, with local competition from coordinates);
- its claim families, each with a screen, a confirmatory test, a forward test and its minimum count (thin competition and premium; local price premium and dispersion);
- its challenge kinds (procurement's three; for fuel, a spatial placebo, a time-shift placebo and a data-quality re-derivation from the daily file);
- its windows and their read rules, which the database enforces as it does for procurement.

The parts that are already general are reused unchanged: the one testing budget, information sets, registration by hash, Benjamini-Hochberg with placebo calibration, Holm's forward family, the power check with V17's two rules, incomplete outcomes, the evidence chain, cost reporting and the evaluation login.

**Why fuel prices as the proof.** They are the cleanest test of generality available: different data (a daily panel of prices, not award notices), a different notion of a cell (space and road type, not a classification code), yet a falsifiable economic hypothesis with a long literature (local market power and price dispersion). Daily records mean that a forward window of four weeks can hold enough observations, so the first complete prospective cycle (registration, forward window, scoring) could finish about as soon as procurement's Phase B. The data is open, needs no key, and the daily file is about 1 MB zipped.

## 4. Proposed next milestone

**Name.** "M6: domain-general hypothesis research, with a second domain". The plan's present M6 (the promotion path, which depends on V12) would become M7 and stays unproposed. Numbering is the owner's decision.

**Scope.**

1. A domain contract and a new mandate kind (`hypothesis-research-v2`) that declares its domain, in contracts, engine, modules and a new migration whose functions are new; `hypothesis-research-v1` and its functions are left exactly as they are.
2. The French retail fuel domain: an adapter for the annual, daily and 10-minute files (recorded and hashed like TED's), a projection to station-day rows, cells, two families (local price premium under thin local competition; price dispersion), three challenge kinds, and forward tests on the daily file.
3. Generators over the generic grammar: the scanner and refinement generators generalised; the literature-informed proposer pointed at the fuel-price literature; the model-assisted proposer stays optional, with no key needed.
4. A research quality report, domain-neutral, over every mandate: the funnel per stage, placebo calibration, refutations by challenge kind, verification agreement, forward outcomes when they exist, and the costs.
5. The procurement domain is not migrated to v2 within M6; whether to do so after Phase B is a later decision.

**Not in scope.** Lead generation, websites, any commercial deployment; trading, betting, capital, financial transactions, Environments B and C; scraping; paid hosting unless the owner decides otherwise; Phase B and anything that reads its forward window.

**Acceptance criteria (draft, to be made exact in the specification).**

1. The Phase B freeze guard passes unchanged; no v1 file or function on the scoring path differs from `895d782`.
2. A v2 mandate on the fuel domain runs autonomously from activation to its forward registration on live data, with M5's guarantees: one budget, information sets enforced by the database, registration by hash, one calibrated confirmatory batch, challenges, a power check with V17's eligibility rule, a diverse forward registration, and incomplete outcomes where evidence is short.
3. Every decision is recomputed by the database from held results, and refused when it differs (tested on real PostgreSQL, with mutation checks).
4. The domain contract is shown general: a third, synthetic domain plugs in in tests alone, with no change to the core.
5. The cost report and the research quality report cover all mandates, with $0 never read as zero cost.
6. The forward window of the fuel mandate is scored once it closes; criterion 10's analogue for the second domain.

**Demonstration.** Exploration on 2023 or 2024, confirmation on 2025 to October 2026, forward registration on approval, a four-week forward window (to be fixed by the power check), then scoring. Indicative: registration in December 2026 and scoring in January 2027, about when Phase B's window closes.

**Effort (indicative).** Comparable to M5's build less what is reused: the domain contract and v2 migration (L), the fuel adapter and projections (M), families, challenges and forward tests (M), generators (M), the quality report (S to M), tests and mutation checks throughout, one independent review, then the live run (S) and its forward scoring (S). Roughly the same number of working sessions as M5 took from W1 to Phase A.

**Risks.** Data errors in station prices (mitigated by the data-quality challenge and minimum counts); station openings and closures during windows (unit rules, as for missing bid counts); spatial dependence between nearby stations (clustered uncertainty, as procurement clusters by buyer); the temptation to refactor v1 while generalising (the freeze guard makes it fail the gate).

## 5. Roadmap

**A. Can begin immediately on approval of this roadmap** (none reads or changes Phase B):

| #   | Work                                                                                                                                                                                                                                              | Size | Why now                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------- |
| A1  | Phase B freeze: the tag `m5-phase-b-baseline`, the scoring-path hash guard in `tests/architecture/`, and a mutation check that it fails                                                                                                           | S    | Every later change is then safe by construction                       |
| A2  | Phase B pre-flight command and runbook (read-only), and reminders on 2027-01-25 and 2027-03-22 to begin scoring                                                                                                                                   | S    | Scoring is a one-shot event that should not depend on anyone's memory |
| A3  | Restart resilience: one bring-up command that starts PostgreSQL, applies migrations, starts the loop's processes and checks their health, tested on a restart (the container restarted twice during the last session, stopping the local cluster) | S    | Long-running research must survive the session's restarts             |
| A4  | The M6 specification (as `docs/M5_SPECIFICATION.md` was for M5) for the owner's approval                                                                                                                                                          | M    | The milestone is proposed before it is built                          |
| A5  | The research quality report over the existing mandates (M4's literature research, M5's procurement), read-only                                                                                                                                    | S–M  | Useful now, and the first piece of M6 that is domain-neutral          |

**B. Runs in parallel with Phase B**, once the M6 specification is approved: M6 itself (section 4), its live Phase A on fuel data, and its forward window.

**C. Owner actions, in parallel and independent of Phase B:**

- **CI.** GitHub Actions runs end in `startup_failure` with no jobs (an account or repository setting; `docs/M5_SPECIFICATION.md`, section 9). Opening a failed run's page shows the reason; billing or Settings → Actions is the usual fix. Once it runs, the gate runs on every push.
- **Hosting and backup.** Not approved for Phase B (V17). Before any sustained or remotely operated programme, the options are a small managed PostgreSQL with scheduled dumps kept apart from it (P0-010, P0-012), or continued local ledgers with the git-anchored fallback and its limits.
- **The model-assisted proposer.** Optional. Only with a key supplied through secure environment configuration and an approved spend ceiling.

**D. Depends on Phase B:**

- Phase B's scoring and report, and M5's final acceptance (criterion 10).
- Calibrating the procurement power check from what the forward window actually delivered, before any new procurement mandate's defaults are set.
- Whether to move procurement to the v2 contract.
- The promotion path (the plan's M6, proposed M7), which needs forward-validated evidence and V12.

## 6. Demonstrations that would establish progress

1. **The freeze holds:** a deliberate edit to a scoring-path file fails the gate; the pre-flight passes on Phase B's ledger without reading the forward window.
2. **Restarts are survived:** the loop's processes are killed and the container's database stopped, and one command brings everything back to the same state, verified by the evidence chain.
3. **A second domain, end to end:** a v2 mandate on French fuel prices reaches its forward registration autonomously on live data, with both V17 rules applied, a calibrated batch, challenges and its costs.
4. **A completed prospective test:** that mandate's forward window scored, with validated, failed or incomplete predictions exactly as registered. It would be EAE's first closed prospective cycle on real data.
5. **Generality shown, not claimed:** a synthetic third domain plugs into the core in tests with no core change.
6. **Quality measured across domains:** the research quality report shows literature, procurement and fuel research side by side: calibration, refutation and verification rates, forward outcomes and costs.

## 7. Decisions requested

1. Approve this roadmap, and A1 to A5 to begin.
2. Approve the second domain (French retail fuel prices) and the direction of section 4, so that its specification can be written for approval.
3. The milestone's number (M6, with the promotion path moving to M7, or another).
4. The owner actions of section 5 C, when convenient.

## Sources checked on 2026-11-29

- French fuel prices: [data.gouv.fr, instantaneous feed v2](https://www.data.gouv.fr/datasets/prix-des-carburants-en-france-flux-instantane-v2-amelioree), [daily feed](https://www.data.gouv.fr/datasets/prix-des-carburants-j-7), [open-data page](https://www.prix-carburants.gouv.fr/rubrique/opendata/); the annual files for 2019 and 2024, the daily file and the 10-minute feed at `donnees.roulez-eco.fr/opendata/` answered with ZIP files, and the feed's structure was read (9,830 stations).
- [UK Fuel Finder guidance](https://www.gov.uk/guidance/access-the-latest-fuel-prices-and-forecourt-data-via-api-or-email).
- [EU Weekly Oil Bulletin](https://energy.ec.europa.eu/data-and-analysis/weekly-oil-bulletin_en).
- [Wikimedia Analytics API](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/documentation/getting-started.html) (the per-article endpoint answered); npm's downloads API answered without a key.
- Stack Exchange dump terms: [heise](https://heise.de/-9823083), [devclass](https://www.devclass.com/development/2024/07/30/stack-exchange-restricts-access-to-dump-of-user-contributed-data-critics-complain-this-contradicts-license/1625192).
