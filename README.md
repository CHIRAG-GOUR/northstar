<p><img src="public/brand/northstar-logo.svg" alt="NorthStar, Operations Intelligence" height="48"></p>

# NorthStar

**Find direction in your data.** NorthStar is a small operations intelligence platform: it turns 30 days of usage data across eight services into a clear answer to "what needs my attention this morning, and why?"

**Live demo:** https://opspilot-service-intelligence.vercel.app · **API:** [/api/health](https://opspilot-service-intelligence.vercel.app/api/health), [/api/usage/summary](https://opspilot-service-intelligence.vercel.app/api/usage/summary)

A small API and a four-page app for an operations lead who has ten minutes each morning, built on the supplied `service-usage.json`. The Overview answers four questions:

1. **How much traffic, how healthy, at what cost?** Requests, error rate and cost for the selected services and dates.
2. **What changed?** Each figure compares the last 7 days with the 7 before.
3. **What needs attention?** Rule-based insights. On this dataset they flag **`search`**: its error rate rose 3.2× and its p95 latency 4.2× week over week while its traffic stayed flat.
4. **Can I trust the numbers?** Every data problem found in the source file, and what was done about it.

**Contents:** [Quick start](#quick-start) · [Features](#features) · [How it works](#how-it-works-end-to-end) · [Architecture](#architecture) · [Engineering decisions](#engineering-decisions-and-trade-offs) · [API](#api) · [Data issues](#the-dataset-and-what-was-wrong-with-it) · [Metrics](#metric-definitions) · [Insight rules](#insight-rules) · [Tests](#tests) · [Deploying](#deploying-to-vercel) · [Walkthrough](#reviewer-walkthrough-about-3-minutes) · [Limitations](#known-limitations) · [Improvements](#what-i-would-improve-with-more-time)

## Quick start

Requires Node.js 22.12 or later.

```bash
npm install
npm run dev        # API + dashboard on http://localhost:3000 (one process, hot reload)
```

Other commands:

| Command             | What it does                                                     |
| ------------------- | ---------------------------------------------------------------- |
| `npm start`         | Builds the frontend and serves the production build on port 3000 |
| `npm test`          | Runs the unit and API tests (Vitest + Supertest)                 |
| `npm run typecheck` | Runs strict TypeScript over client, server and tests             |
| `npm run lint`      | Runs ESLint                                                      |
| `npm run check`     | Runs typecheck, lint, tests and build in one go                  |

There is no environment configuration. `PORT` is optional, and the app needs no secrets, database or external services.

## Pages

| Page                 | Path            | What it's for                                                                                                                   |
| -------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**         | `/`             | The 30-second read: KPIs, the daily trend, what needs attention and every service side by side. The default landing page.       |
| **Service Explorer** | `/services/:id` | One service in depth: daily history with normal-range bands, last week against the week before, findings and source records.    |
| **Insights**         | `/insights`     | Every alert with the rule behind it, a week-over-week table for all services (largest traffic change first) and the data notes. |
| **Data Quality**     | `/data-quality` | Every problem found in the source file, what was done about it, and the original record.                                        |

Filters (service, from, to, table search) live in the query string and carry over between pages, so `/insights?service=search&to=2026-10-22` is a complete, shareable view. All four pages read the same API; none recalculates a metric.

## Features

- **Filters:** service, date range (the from/to inputs or 30/14/7-day presets) and reset. Every number, chart, table row and insight comes from the same filtered API response, so the sections cannot disagree.
- **Shareable views:** the filters, the table search and the open service are kept in the URL (`?service=search&to=2026-10-22&open=search`), so a link reopens the same view.
- **Overview:** four KPIs, each with a definition (the ⓘ icon) and a week-over-week change.
- **Trend chart:** daily requests, error rate, cost or p95 latency. Days with incomplete data are gaps, never partial totals. The comparison window is tinted. With one service selected, a grey band shows each day's **normal range**, days outside it get a marker, and a dashed line marks **where a regression started** ("Outside normal from Oct 21"). A data table is available below the chart.
- **What needs attention:** alerts with the numbers behind them, when the change started, and a "How this was calculated" section showing the rule and why it matters.
- **Services table:** sortable and searchable by name or region. Shows status (with "since Oct 21" when a change is ongoing), share of traffic, a 30-day sparkline, and week-over-week change in requests, error rate and p95.
- **Service Explorer:** pick a service (the list is ordered by status, so the one needing attention comes first) to see a prior-week vs last-week comparison table, daily charts with the same normal bands and markers, its findings and the source records behind its data notes. "Show on overview" filters the Overview to it.
- **Guided tour:** first-time visitors get an 11-step tour that highlights each control and says what it does. **Skip tour** (or Esc) ends it, and finishing or skipping is remembered in `localStorage`, so it appears once. The **Tour** button in the header replays it. Arrow keys step through it, and focus stays inside the tour card.
- **Motion:** GSAP animates what changed, not decoration: KPI numbers count to their new value, re-sorted rows glide to their new place (Flip), share bars and sparklines draw in, each page's blocks rise in when it opens, and the tour's spotlight glides between controls. Everything is skipped when the OS asks for reduced motion.
- **Data quality:** counts, cleaning decisions and every issue, with the original source record.

## How it works, end to end

The project has three layers, and data flows one way through them:

```
service-usage.json ──► cleaning ──► metrics + insights ──► Express API ──► React dashboard
   (read-only)        (once, cached)    (per request)        (JSON)          (display only)
```

### 1. Loading and cleaning the data (`src/server/data`, `services/cleaning.ts`)

On the first API request, `getDataset()` reads `service-usage.json` and passes it to `cleanDataset()`. The result is cached for the life of the process (on Vercel, the life of a warm function). Cleaning is a pure function that never touches the file. It works in four steps:

1. **Validate each record** with a Zod schema: a real calendar date, a non-empty service name, non-negative integer counts, and `errors ≤ requests`. Records that fail are excluded and reported. Latency and cost are checked separately (step 3), so one bad field doesn't throw away a whole day.
2. **One record per service per day.** Service names are trimmed and lower-cased, then records are grouped by `(date, service)`. Exact copies are dropped. When two _different_ records claim the same day, the one whose name was already canonical is kept and the other is excluded. Neither is merged or averaged.
3. **Field checks on kept records.** A negative cost or latency is removed (set to `null`) with a note. A `null` stays `null`, so it's never confused with a real 0.
4. **Find missing days.** Every service is expected on every day of the coverage. A day without a record is reported as a gap and is _not_ filled in.

The output is a sorted list of clean records plus a list of issues. Each issue says what was found, what was done, and which source row it came from.

### 2. Turning records into answers (`services/metrics.ts`, `insights.ts`, `dashboard.ts`)

Every endpoint starts by turning the query string into a **filter**: a list of services and a date range. `validation.ts` checks the query with Zod, rejects unknown services, and clamps dates to the data's coverage. Then:

- **`metrics.ts`** computes totals (Σ requests, Σ errors, weighted error rate, cost over valid days) and a **daily series**. A day where a selected service didn't report gets `null` instead of a partial sum, so the chart shows a gap rather than a fake dip.
- **Week-over-week** takes the 7 days ending at the filter's end date and the 7 days before. Per-day averages divide by _observed_ days, so a missing day doesn't read as a drop in traffic. If there aren't 14 days of history, the comparison is `null` and the UI says why.
- **`anomalies.ts`** checks every day of every service against that service's own recent normal range (see [Insight rules](#insight-rules)) and finds runs of 2+ days outside it. This catches a change within two days instead of a week, and the onset date travels with the alert.
- **`insights.ts`** runs each week-over-week rule per service (error rate, p95, traffic), then merges in the daily runs: a run that matches a weekly alert adds its start date ("since Oct 21"); a run with no weekly alert yet becomes an early warning. It also adds a data-quality note when a service has issues in the period. The worst severity sets the service's status: _Investigate_, _Watch_ or _Healthy_.
- **`dashboard.ts`** combines these into the response for each endpoint. Because every endpoint goes through the same functions with the same filter, the KPI cards, chart, table and insights can't disagree with each other.

### 3. The API (`src/server/app.ts`, `routes.ts`, `middleware/errors.ts`)

`routes.ts` is a thin layer: parse the query, call one service function, return `{ data }`. Errors from anywhere (a Zod failure, an unknown service, a crash) reach one error handler. It returns `{ error: { code, message } }` with the right status, never caches it, and logs unexpected errors on the server without sending stack traces or file paths to the client. Successful responses get a short cache header, because the data never changes.

The same `createApp()` runs in two places:

- **Locally**, `src/server/local.ts` adds Vite as middleware (`npm run dev`) or serves the built `dist/` (`npm start`). That's one process on one port.
- **On Vercel**, `api/index.ts` exports the app as a serverless function, `vercel.json` sends every `/api/*` request to it, and the static frontend is served from the CDN.

### 4. The dashboard (`src/client`)

`App.tsx` holds the only shared state: the filters (service, from, to) and the search text. `lib/router.ts` maps the path to a page with `history.pushState` and `popstate` (no router library), so Back and Forward work and every page has a real URL. App makes three requests on load (`/api/usage/summary`, `/api/services` and `/api/data-quality`) and one more each time a filter changes; the Service Explorer requests `/api/services/:id`. `lib/api.ts` (`useApi`) cancels a request that a newer filter has made stale, and keeps showing the previous data while the new data loads, so the page doesn't flash empty.

Each section in `features/` receives the summary and only formats it. None of them recalculates a metric:

| Section              | File                   | Reads                                      |
| -------------------- | ---------------------- | ------------------------------------------ |
| Filters              | `FilterBar.tsx`        | coverage dates, service list               |
| Overview KPIs        | `KpiCards.tsx`         | `summary.totals`, `summary.comparison`     |
| Trend chart          | `TrendChart.tsx`       | `summary.daily`                            |
| What needs attention | `InsightsPanel.tsx`    | `summary.insights`                         |
| Services table       | `ServiceTable.tsx`     | `summary.rows` (search and sort are local) |
| Service Explorer     | `ServiceExplorer.tsx`  | its own request to `/api/services/:id`     |
| Insights page        | `InsightsPage.tsx`     | `summary.insights`, `summary.rows`         |
| Data quality         | `DataQualityPanel.tsx` | `/api/data-quality`                        |
| Guided tour          | `Tour.tsx`             | `data-tour` attributes on the controls     |

Search and sorting only reorder rows that are already loaded, so they run in the browser without another request.

`lib/url.ts` reads the filters from the address bar on load (dropping malformed values; the API checks the rest) and `App.tsx` writes it back with `history.replaceState` on every change. `lib/motion.tsx` registers GSAP once and exports `prefersMotion()`, which every animation checks first. The trend chart and Service Explorer are lazy-loaded, so Recharts (about 120 kB gzipped) downloads after the KPIs and table are on screen.

## Architecture

```
api/index.ts                 Vercel function entry: exports the Express app
src/server/
  app.ts                     Express app (shared by local server and Vercel)
  local.ts                   Local entry: Vite middleware in dev, dist/ with --prod
  routes.ts                  HTTP layer: parse query → call services → JSON
  validation.ts              Zod query schemas, filter resolution
  middleware/errors.ts       HttpError, 404, central error handler
  data/dataset.ts            Reads service-usage.json once, caches the cleaned result
  services/
    cleaning.ts              Raw JSON → clean records + list of issues (pure)
    metrics.ts               Totals, daily series, week-over-week windows (pure)
    anomalies.ts             Daily normal ranges and runs outside them (pure)
    insights.ts              Alert rules and thresholds (pure)
    dashboard.ts             Combines the above for each endpoint
src/shared/                  Response types and date helpers used by both sides
src/client/                  React app (features/ = one file per dashboard section)
  lib/router.ts              Path <-> page, without a router library
  lib/url.ts                 Filters <-> URL query
  lib/motion.tsx             GSAP setup, reduced-motion check, animated numbers
  components/brand.tsx       NorthStar mark and wordmark
public/brand/                Logo and symbol SVGs (light and dark); favicon in public/favicon.svg
tests/unit, tests/integration, tests/ui
.github/workflows/ci.yml     Typecheck, lint, tests, build and format check on every push and PR
```

Decisions behind this layout:

- **All metrics are computed on the server.** The client only formats numbers. Cleaning, metrics and insights are pure functions over plain arrays, so they're easy to test.
- **No database or state library.** The data is 241 rows and read-only. It's cleaned once per process (or per serverless cold start) and kept in memory. React state plus a small `useApi` hook covers the UI.
- **One process locally.** `npm run dev` runs Express with Vite mounted as middleware, so there's one port and no proxy setup.

## Engineering decisions and trade-offs

| Decision                                                                            | Why                                                                                         | Trade-off                                                                               |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Exclude the conflicting `Payments-API` row instead of relabelling it as web-gateway | The evidence points to web-gateway, but relabelling would be a guess shown as fact          | web-gateway shows a gap on Oct 19 instead of a probably-correct value                   |
| Missing values stay `null`; no imputation                                           | A filled-in or zero value looks like a real measurement                                     | Totals are sums of what was reported, and the KPI cards say how many days are missing   |
| Compare whole weeks (last 7 vs previous 7)                                          | Weekend traffic is ~40% lower; any other window mixes weekdays unevenly                     | Reacts a week late, so a daily check runs alongside it                                  |
| Daily check: median ± 3.5 × MAD of the last 14 comparable days                      | Robust to the odd spike; scales to each service's own noise instead of one global threshold | Needs about a week of history before it can judge a day                                 |
| Days already flagged are left out of later baselines                                | Otherwise a sustained incident becomes the new "normal" after a few days                    | After a real, permanent change the band stays at the old level until history catches up |
| Requests compare weekdays with weekdays, weekends with weekends                     | Only four weeks of data: too few same-weekday points for a robust baseline                  | Ignores smaller differences between individual weekdays                                 |
| Lazy-load the chart and Service Explorer                                            | Recharts is the largest dependency; the KPIs and table don't need it                        | The chart appears a moment after the rest of the page                                   |
| Pages as paths with a small hook, not a router library                              | Four flat pages and one parameter; a dependency would add more than it saves                | No nested routes or loaders (none are needed)                                           |
| p95 only per service                                                                | Percentiles can't be added or averaged across services                                      | No "overall latency" number on the overview                                             |
| Error rate = Σ errors ÷ Σ requests                                                  | Weights busy services and days correctly; a mean of daily rates would overweight quiet days | None for this data                                                                      |
| Fixed, documented thresholds for the weekly rules                                   | Easy to read, test and explain                                                              | Not tuned per service (the daily check covers that)                                     |
| Metrics on the server, one summary endpoint for the page                            | One source of truth; one request per filter change                                          | The client can't recalculate without the API (fine for this size)                       |
| Clean once per process, in memory                                                   | 241 rows; no reason for a database                                                          | A real deployment would need a data store and refresh                                   |
| Status shown as icon + text, not colour alone                                       | Readable for colour-blind users and in print                                                | —                                                                                       |

## API

All responses are JSON. Success: `{ "data": ... }`. Errors: `{ "error": { "code", "message", "details"? } }` with a 4xx/5xx status. Query parameters are validated with Zod.

Common query parameters: `service` (a service id, case-insensitive), `from` and `to` (`YYYY-MM-DD`, inclusive). Dates outside the data's coverage are clamped to Oct 1–30.

| Endpoint                         | Returns                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /api/health`                | Status and data coverage                                                                 |
| `GET /api/services`              | Service ids, region, days reported                                                       |
| `GET /api/services/:id?from&to`  | Detail for one service: totals, comparison, daily series, insights, issues               |
| `GET /api/usage?service&from&to` | Cleaned daily records                                                                    |
| `GET /api/usage/summary?…`       | Everything the dashboard shows for a filter (KPIs, daily series, rows, insights, onsets) |
| `GET /api/insights?…`            | Insights only                                                                            |
| `GET /api/data-quality`          | Cleaning summary and every issue found                                                   |

Examples (real output, trimmed):

```jsonc
// GET /api/usage?service=search&from=2026-10-29&to=2026-10-30
{"data":[{"date":"2026-10-29","service":"search","region":"ap-southeast-1","requests":237156,"errors":8486,"p95_ms":1252,"cost_usd":117.58},
         {"date":"2026-10-30","service":"search","region":"ap-southeast-1","requests":276439,"errors":9911,"p95_ms":1389,"cost_usd":132.04}],
 "meta":{"from":"2026-10-29","to":"2026-10-30","days":2,"services":["search"],"count":2}}

// GET /api/insights?service=search  (first item)
{"id":"search-error_rate_increase","kind":"error_rate_increase","severity":"critical","service":"search",
 "title":"Error rate up 3.2× week over week",
 "detail":"2.70% of requests failed over Oct 24–Oct 30, up from 0.84% over Oct 17–Oct 23 (42,156 vs 13,495 errors). …",
 "rule":"Error rate = Σ errors ÷ Σ requests per 7-day window … Flags at ≥ 1.5× … critical at ≥ 2×.", "why":"…"}

// GET /api/usage?from=2026-10-20&to=2026-10-01  → 400
{"error":{"code":"invalid_query","message":"One or more query parameters are invalid.",
          "details":[{"param":"from","message":"`from` must be on or before `to`"}]}}

// GET /api/services/nope  → 404
{"error":{"code":"service_not_found","message":"No service with id \"nope\".","details":{"validServices":["auth-api", …]}}}
```

Error codes: `invalid_query`, `unknown_service` (400), `range_outside_data` (400), `service_not_found` (404), `not_found` (404) and `internal_error` (500, a generic message; details are logged on the server, never sent to the client).

## The dataset and what was wrong with it

`service-usage.json` is a JSON array of 241 records. Each has `date` (YYYY-MM-DD), `service`, `region`, `requests`, `errors`, `p95_ms` (latency in ms) and `cost_usd`. It covers Oct 1–30, 2026 across 8 services, one region each. The file is never modified (it's in `.gitattributes` as `-text` so even line endings stay byte-identical). Cleaning happens in memory.

| #   | What I found                                                                                                        | What the app does                                                              | Why                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 1   | payments-api on Oct 12 appears **twice, identically** (source rows 90 and 91)                                       | Counts it once                                                                 | Counting both would double that day                                          |
| 2   | A record named **`Payments-API`** on Oct 19 (row 152). payments-api already has a different Oct 19 record (row 147) | **Excludes it**, shows it in Data quality                                      | See below                                                                    |
| 3   | **web-gateway has no record for Oct 19**                                                                            | A gap: not filled in, not counted as zero; charts break the line there         | Imputing would invent data                                                   |
| 4   | search on Oct 9 has **`cost_usd: -130.28`**                                                                         | Removes that cost value only; that day's requests, errors and latency are kept | A daily spend can't be negative; a refund or credit would need its own field |
| 5   | **`p95_ms: null`** for media-resize (Oct 5) and auth-api (Oct 15)                                                   | Stays missing, never 0 ms                                                      | 0 ms would be a fake measurement                                             |
| 6   | One record out of date order (ledger Oct 25, row 204)                                                               | Sorted on load                                                                 | Harmless; reported for completeness                                          |

What I checked and found clean (so nothing was invented): no invalid dates, no negative or non-integer counts, no `errors > requests`, no zero-usage days, no whitespace in names, and a consistent set of fields in every record.

**The `Payments-API` row.** Lower-casing it would turn it into a second payments-api record for Oct 19, with 588,035 requests instead of about 95,000 (6× normal). Its values look like web-gateway traffic: about 588k requests, 46 ms p95, $147 cost, ap-south-1. And web-gateway is missing exactly that day. It's probably a mislabelled web-gateway record. But relabelling it would be a guess, so the app excludes it and shows it with its evidence. The rule in code is general: when two different records claim the same service and day, keep the one whose name was already canonical and exclude the other, rather than adding or averaging them.

**Weekly pattern.** Weekend traffic is about 40% lower than weekday traffic (Oct 3–4 is a Saturday and Sunday). That's why every comparison uses whole weeks: last 7 days vs the 7 before. Each side then has the same weekday mix.

## Metric definitions

| Metric               | Definition                                                                                                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requests             | Σ requests over the selected services and dates                                                                                                                                                                                         |
| Error rate           | Σ errors ÷ Σ requests. Weighted by traffic, not an average of daily rates                                                                                                                                                               |
| Cost                 | Σ valid `cost_usd`. Days without a valid cost are left out and counted on the card                                                                                                                                                      |
| Cost per 1K requests | Σ cost ÷ Σ requests over days with a valid cost × 1000                                                                                                                                                                                  |
| p95 (per service)    | Median of the daily p95 values. **Only shown per service:** percentiles can't be added or averaged across services, so there's no "overall p95"                                                                                         |
| Week-over-week       | Last 7 days ending at the period's end vs the 7 days before. Per-day figures average over _observed_ days, so a missing day doesn't look like a traffic drop. Needs 14 days of history; otherwise the UI says why there's no comparison |
| Share                | A service's requests ÷ all selected requests                                                                                                                                                                                            |

## Insight rules

Deterministic and documented in `src/server/services/insights.ts`. Each one compares last week to the week before, for one service:

| Rule                                         | Warning                                                                       | Critical |
| -------------------------------------------- | ----------------------------------------------------------------------------- | -------- |
| Error rate increase                          | ≥ 1.5× and ≥ +0.1 pp                                                          | ≥ 2×     |
| p95 latency regression (median of daily p95) | ≥ 1.25×                                                                       | ≥ 1.5×   |
| Traffic drop                                 | ≤ −30% requests/day                                                           | n/a      |
| Traffic surge                                | ≥ +30% (shown as information)                                                 | n/a      |
| Data quality note                            | Any gap, excluded record or missing/invalid value in the period (information) | n/a      |

A rule only runs when each week has at least 5 observed days. With 7 points per side these are **operational thresholds, not significance tests**, and the UI doesn't claim otherwise. On this dataset, only `search` fires (both rules critical). Every other service is within thresholds.

### Daily normal ranges (`src/server/services/anomalies.ts`)

The weekly rules react a week late. A second check looks at each day:

- **Baseline:** the service's previous 14 comparable days (within the last 28). For requests, weekdays are compared with weekdays and weekends with weekends; error rate and p95 don't follow the weekly pattern, so all days count. Days that were themselves outside the range are left out, so an ongoing incident never becomes the baseline.
- **Normal range:** median ± 3.5 × MAD (scaled to match a standard deviation, with a floor of 1% of the median so a perfectly flat history doesn't flag tiny moves). A day must also differ from the median by at least 25%, which keeps small but statistically unusual moves quiet.
- **Minimum history:** 3 comparable days for requests, 8 for error rate and p95. Before that, a day isn't judged and the chart shows no band.
- **Alert:** 2 or more consecutive days outside the range in the same direction, ending within the last 7 days of the period. A single odd day is marked on the chart but never raises an alert. When a weekly rule fired for the same metric, the run only adds its start date to that alert. Otherwise it becomes a warning on its own (information for a traffic surge; falling error rate or latency is not alerted).

On this dataset: `search` error rate and p95 leave their range on **Oct 21** and stay outside through Oct 30. With the period ending **Oct 22**, two days in, the dashboard already shows two warnings for `search`, before either weekly rule fires. Every other service stays within its range, apart from one single-day error-rate blip for `search` on Oct 13, which is marked but not alerted.

## Tests

```bash
npm test
```

67 tests across 9 files. CI (`.github/workflows/ci.yml`) runs `npm run check` (typecheck, lint, all tests, build) and a Prettier check on every push to `main` and every pull request.

- `tests/unit/cleaning.test.ts`: the real file (241 → 239 records, exactly the 7 issues above, source not mutated, the `Payments-API` row not merged, negative cost removed but the day kept). Also edge cases: duplicates, name normalization, conflicts, zero vs missing, impossible dates, gaps.
- `tests/unit/metrics.test.ts`: service and date filtering, weighted error rate, cost with invalid days, gaps in daily series, week windows, and missing days not counting as drops.
- `tests/unit/insights.test.ts`: each rule fires and stays quiet correctly, the minimum-data guard, and `search` as the only deteriorating service.
- `tests/integration/api.test.ts` (Supertest): endpoints, filtering, summary totals matching raw records, 400/404 cases, and a 500 that leaks no internal details.
- `tests/unit/format.test.ts`: signed change formatting (no "-0.00").
- `tests/unit/anomalies.test.ts`: a stable series stays quiet, a step change is flagged from its first day and stays flagged, a normal weekend dip isn't an anomaly, too little history isn't judged, a one-day spike makes no run; on the real file, `search`'s runs start Oct 21, the early warning appears at Oct 22, and nothing fires at Oct 20.
- `tests/ui/*.test.tsx` (Testing Library, jsdom): the service table's status order, "since" label, sorting, search and empty state, and opening a service; the app restoring a shared link, Reset clearing the URL, malformed link parameters being dropped, moving between pages with the filters kept, and the tour showing once to a first-time visitor (Skip remembered, Tour button replays it); URL and route parsing.

## Deploying to Vercel

The repo is set up for a single Vercel project (`vercel.json`):

- The **frontend** is built by Vite (`npm run build` → `dist/`) and served from Vercel's CDN.
- The **API** is one serverless function, `api/index.ts`, which exports the same Express app used locally. `/api/(.*)` is rewritten to it, and Express does the routing.
- `service-usage.json` is bundled into the function with `includeFiles` and read once per cold start. Nothing writes to disk, and no state needs to survive between requests.

To deploy your own copy: in Vercel, **Add New → Project → Import** this repository → keep the detected settings (they come from `vercel.json`) → **Deploy**. Or, with the Vercel CLI, run `vercel` for a preview and `vercel --prod` for production. Then check `/`, `/api/health` and `/api/usage/summary?service=search` on the deployment URL.

## Reviewer walkthrough (about 3 minutes)

1. Open the app. The guided tour starts (first visit only); step through it or press **Skip tour**. On the **Overview**, the **Needs attention** card shows `search`, and the panel says why (error rate 3.2×, p95 4.2×, flat traffic).
2. Open **How this was calculated** on an insight to see the exact rule.
3. Choose **search** in the Service filter, then the **p95 latency** tab: latency climbs from about 250 ms to 1,389 ms over the last ten days.
4. Switch to **Error rate**: the grey band is search's normal range, dots mark days outside it, and the dashed line says **Outside normal from Oct 21**.
5. Set **To** to Oct 22: the week-over-week rules haven't fired yet, but the panel already shows two warnings for `search` from the daily check. Copy the URL into a new tab: the same view opens.
6. **Reset filters** and open **Service Explorer**, then choose **web-gateway**: 29 of 30 days reported, with the Oct 19 gap explained.
7. Open **Insights** for every alert and the week-over-week table for all eight services.
8. Open **Data Quality** and **Show source record** on the conflicting `Payments-API` row.
9. Use the links in the page footer to open the same view as raw API JSON.

## Known limitations

- The dataset is loaded from a file at startup. A real version would read from a store and refresh daily.
- Thresholds (weekly ratios, the daily 3.5 × MAD and 25% floor) are constants chosen for this data and documented, not tuned on a longer history or tested for significance.
- With 30 days of data, the daily check can't judge error rate or p95 before about Oct 9, and requests compare weekday groups rather than the same weekday.
- UI tests cover the table, URL state and app wiring in jsdom; charts and animations were checked by hand in Chrome (desktop and 390 px mobile, plus a simulated reduced-motion preference), not by automated browser tests.
- The chart's metric tab is not part of the URL.
- First load is about 171 kB of JavaScript gzipped (React, GSAP, app code); Recharts adds about 120 kB when the chart or Service Explorer loads.
- The tour remembers that it was seen per browser (`localStorage`); with storage blocked it stays hidden rather than showing on every visit. It can always be opened from the **Tour** button.
- The live demo still runs at its original `opspilot-service-intelligence` address; renaming the Vercel project and GitHub repository is an account change, not a code change.

## What I would improve with more time

- **Same-weekday baselines and tuned thresholds.** With a few months of history, compare each day with the same weekday, and pick the MAD multiplier per metric by replaying past incidents and counting false alarms.
- **Alert history and acknowledgement.** Store when each alert started and ended, and let the on-call person mark one as known, so the morning view only shows what's new.
- **End-to-end browser tests** (Playwright) for the chart markers and the detail panel, run in CI against the production build.
- **A real data source** that refreshes daily, with the cleaning report kept per load so data problems can be tracked over time.

## Brand

The NorthStar mark is a four-point star whose north blade is detached from the rest by a thin chevron of space: one fixed point of reference, held apart from everything moving below it. It's drawn from two flat shapes (teal north, navy base) with no gradients, so it holds at favicon size. A heavier small-size cut is used at 32 px and below.

| Asset                  | File                                                                          |
| ---------------------- | ----------------------------------------------------------------------------- |
| Logo, light background | `public/brand/northstar-logo.svg`                                             |
| Logo, dark background  | `public/brand/northstar-logo-dark.svg`                                        |
| Symbol, light / dark   | `public/brand/northstar-symbol.svg`, `public/brand/northstar-symbol-dark.svg` |
| Favicon                | `public/favicon.svg`                                                          |

## How this was built

Built with **Claude Code** (Anthropic) as the coding agent. It profiled the dataset, proposed the cleaning rules and metric definitions, wrote the code and tests, and checked the running app in a browser (filters, detail view, reset, mobile layout, console errors). Bugs found that way were fixed and are covered by tests where testable: field-level issues missing their source row, OS dark mode leaking into the light theme, and a "-0.00 pp" display.

A third round, also with Claude Code, restructured the app into four pages, added the guided tour and created the NorthStar identity (all SVGs written by hand in the repository; no image generation). Browser checks caught the tour's focus being refused while its card faded in, and an entrance fade that StrictMode's double mount could leave half-transparent.

A second iteration, also with Claude Code, added the daily normal-range check, the chart markers, URL state, UI tests, CI, code splitting and the GSAP motion layer. The browser checks for that round caught a wrong CSS variable name that made the outside-range markers render black, and an empty row the band series added to chart tooltips.
