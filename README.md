# OpsPilot: service usage dashboard

**Live demo:** https://opspilot-service-intelligence.vercel.app · **API:** [/api/health](https://opspilot-service-intelligence.vercel.app/api/health), [/api/usage/summary](https://opspilot-service-intelligence.vercel.app/api/usage/summary)

A small API and one dashboard page for an operations lead who has ten minutes each morning to see what is happening across eight services, using 30 days of usage data (`service-usage.json`).

The first screen answers four questions:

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

## Features

- **Filters:** service, date range (the from/to inputs or 30/14/7-day presets) and reset. Every number, chart, table row and insight comes from the same filtered API response, so the sections cannot disagree.
- **Overview:** four KPIs, each with a definition (the ⓘ icon) and a week-over-week change.
- **Trend chart:** daily requests, error rate, cost or p95 latency. Days with incomplete data are gaps, never partial totals. The comparison window is shaded. A data table is available below the chart.
- **What needs attention:** alerts with the numbers behind them, plus a "How this was calculated" section showing the rule and why it matters.
- **Services table:** sortable and searchable by name or region. Shows share of traffic, a 30-day sparkline, and week-over-week change in requests, error rate and p95.
- **Service detail:** click a service to see a prior-week vs last-week comparison table, daily charts, its findings and the source records behind its data notes. A button filters the whole dashboard to that service.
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
- **`insights.ts`** runs each rule per service over those two weeks (error rate, p95, traffic) and adds a data-quality note when a service has issues in the period. The worst severity sets the service's status: _Investigate_, _Watch_ or _Healthy_.
- **`dashboard.ts`** combines these into the response for each endpoint. Because every endpoint goes through the same functions with the same filter, the KPI cards, chart, table and insights can't disagree with each other.

### 3. The API (`src/server/app.ts`, `routes.ts`, `middleware/errors.ts`)

`routes.ts` is a thin layer: parse the query, call one service function, return `{ data }`. Errors from anywhere (a Zod failure, an unknown service, a crash) reach one error handler. It returns `{ error: { code, message } }` with the right status, never caches it, and logs unexpected errors on the server without sending stack traces or file paths to the client. Successful responses get a short cache header, because the data never changes.

The same `createApp()` runs in two places:

- **Locally**, `src/server/local.ts` adds Vite as middleware (`npm run dev`) or serves the built `dist/` (`npm start`). That's one process on one port.
- **On Vercel**, `api/index.ts` exports the app as a serverless function, `vercel.json` sends every `/api/*` request to it, and the static frontend is served from the CDN.

### 4. The dashboard (`src/client`)

`App.tsx` holds the only shared state: the filters (service, from, to), the search text and which service is open in the detail panel. It makes three requests on load (`/api/usage/summary`, `/api/services` and `/api/data-quality`), one more each time a filter changes, and one when a service is opened. `lib/api.ts` (`useApi`) cancels a request that a newer filter has made stale, and keeps showing the previous data while the new data loads, so the page doesn't flash empty.

Each section in `features/` receives the summary and only formats it. None of them recalculates a metric:

| Section              | File                     | Reads                                      |
| -------------------- | ------------------------ | ------------------------------------------ |
| Filters              | `FilterBar.tsx`          | coverage dates, service list               |
| Overview KPIs        | `KpiCards.tsx`           | `summary.totals`, `summary.comparison`     |
| Trend chart          | `TrendChart.tsx`         | `summary.daily`                            |
| What needs attention | `InsightsPanel.tsx`      | `summary.insights`                         |
| Services table       | `ServiceTable.tsx`       | `summary.rows` (search and sort are local) |
| Service detail       | `ServiceDetailSheet.tsx` | its own request to `/api/services/:id`     |
| Data quality         | `DataQualityPanel.tsx`   | `/api/data-quality`                        |

Search and sorting only reorder rows that are already loaded, so they run in the browser without another request.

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
    insights.ts              Alert rules and thresholds (pure)
    dashboard.ts             Combines the above for each endpoint
src/shared/                  Response types and date helpers used by both sides
src/client/                  React app (features/ = one file per dashboard section)
tests/unit, tests/integration
```

Decisions behind this layout:

- **All metrics are computed on the server.** The client only formats numbers. Cleaning, metrics and insights are pure functions over plain arrays, so they're easy to test.
- **No database or state library.** The data is 241 rows and read-only. It's cleaned once per process (or per serverless cold start) and kept in memory. React state plus a small `useApi` hook covers the UI.
- **One process locally.** `npm run dev` runs Express with Vite mounted as middleware, so there's one port and no proxy setup.

## Engineering decisions and trade-offs

| Decision                                                                            | Why                                                                                         | Trade-off                                                                             |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Exclude the conflicting `Payments-API` row instead of relabelling it as web-gateway | The evidence points to web-gateway, but relabelling would be a guess shown as fact          | web-gateway shows a gap on Oct 19 instead of a probably-correct value                 |
| Missing values stay `null`; no imputation                                           | A filled-in or zero value looks like a real measurement                                     | Totals are sums of what was reported, and the KPI cards say how many days are missing |
| Compare whole weeks (last 7 vs previous 7)                                          | Weekend traffic is ~40% lower; any other window mixes weekdays unevenly                     | Reacts slower than a daily comparison (see improvements)                              |
| p95 only per service                                                                | Percentiles can't be added or averaged across services                                      | No "overall latency" number on the overview                                           |
| Error rate = Σ errors ÷ Σ requests                                                  | Weights busy services and days correctly; a mean of daily rates would overweight quiet days | None for this data                                                                    |
| Fixed, documented thresholds                                                        | Easy to read, test and explain                                                              | Not tuned to each service's normal variation                                          |
| Metrics on the server, one summary endpoint for the page                            | One source of truth; one request per filter change                                          | The client can't recalculate without the API (fine for this size)                     |
| Clean once per process, in memory                                                   | 241 rows; no reason for a database                                                          | A real deployment would need a data store and refresh                                 |
| Status shown as icon + text, not colour alone                                       | Readable for colour-blind users and in print                                                | —                                                                                     |

## API

All responses are JSON. Success: `{ "data": ... }`. Errors: `{ "error": { "code", "message", "details"? } }` with a 4xx/5xx status. Query parameters are validated with Zod.

Common query parameters: `service` (a service id, case-insensitive), `from` and `to` (`YYYY-MM-DD`, inclusive). Dates outside the data's coverage are clamped to Oct 1–30.

| Endpoint                         | Returns                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------- |
| `GET /api/health`                | Status and data coverage                                                         |
| `GET /api/services`              | Service ids, region, days reported                                               |
| `GET /api/services/:id?from&to`  | Detail for one service: totals, comparison, daily series, insights, issues       |
| `GET /api/usage?service&from&to` | Cleaned daily records                                                            |
| `GET /api/usage/summary?…`       | Everything the dashboard shows for a filter (KPIs, daily series, rows, insights) |
| `GET /api/insights?…`            | Insights only                                                                    |
| `GET /api/data-quality`          | Cleaning summary and every issue found                                           |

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

## Tests

```bash
npm test
```

45 tests across 5 files:

- `tests/unit/cleaning.test.ts`: the real file (241 → 239 records, exactly the 7 issues above, source not mutated, the `Payments-API` row not merged, negative cost removed but the day kept). Also edge cases: duplicates, name normalization, conflicts, zero vs missing, impossible dates, gaps.
- `tests/unit/metrics.test.ts`: service and date filtering, weighted error rate, cost with invalid days, gaps in daily series, week windows, and missing days not counting as drops.
- `tests/unit/insights.test.ts`: each rule fires and stays quiet correctly, the minimum-data guard, and `search` as the only deteriorating service.
- `tests/integration/api.test.ts` (Supertest): endpoints, filtering, summary totals matching raw records, 400/404 cases, and a 500 that leaks no internal details.
- `tests/unit/format.test.ts`: signed change formatting (no "-0.00").

## Deploying to Vercel

The repo is set up for a single Vercel project (`vercel.json`):

- The **frontend** is built by Vite (`npm run build` → `dist/`) and served from Vercel's CDN.
- The **API** is one serverless function, `api/index.ts`, which exports the same Express app used locally. `/api/(.*)` is rewritten to it, and Express does the routing.
- `service-usage.json` is bundled into the function with `includeFiles` and read once per cold start. Nothing writes to disk, and no state needs to survive between requests.

To deploy your own copy: in Vercel, **Add New → Project → Import** this repository → keep the detected settings (they come from `vercel.json`) → **Deploy**. Or, with the Vercel CLI, run `vercel` for a preview and `vercel --prod` for production. Then check `/`, `/api/health` and `/api/usage/summary?service=search` on the deployment URL.

## Reviewer walkthrough (about 3 minutes)

1. Open the app. The **Needs attention** card shows `search`, and the insight panel says why (error rate 3.2×, p95 4.2×, flat traffic).
2. Open **How this was calculated** on an insight to see the exact rule.
3. Choose **search** in the Service filter, then the **p95 latency** tab: latency climbs from about 250 ms to 1,389 ms over the last ten days.
4. Set **To** to Oct 10: the week-over-week figures and alert rules are replaced by a note saying they need 14 days of history.
5. **Reset filters**, then click **web-gateway** in the table: 29 of 30 days reported, with the Oct 19 gap explained.
6. Scroll to **Data quality** and open **Show source record** on the conflicting `Payments-API` row.
7. Use the links in the page footer to open the same view as raw API JSON.

## Known limitations

- The dataset is loaded from a file at startup. A real version would read from a store and refresh daily.
- Insight thresholds are fixed constants chosen for this data, not tuned on history or tested for significance.
- Filters are not kept in the URL, so a filtered view can't be shared by link.
- Frontend behaviour was verified manually in a browser (filters, detail sheet, reset, mobile layout); there are no automated UI tests.
- The JS bundle is about 250 kB gzipped, mostly Recharts. It could be split if load time mattered.

## What I would improve with more time

**Seasonality-aware anomaly detection per service.** Today's rules compare two whole weeks, which handles the weekend dip but reacts a week late and uses fixed thresholds. With more history I would compare each day with the same weekday's recent baseline, using a robust spread (median ± k·MAD). That would surface a regression like `search`'s within a day or two of it starting (Oct 21), instead of after a full week, and it would scale thresholds to each service's normal noise.

## How this was built

Built with **Claude Code** (Anthropic) as the coding agent. It profiled the dataset, proposed the cleaning rules and metric definitions, wrote the code and tests, and checked the running app in a browser (filters, detail view, reset, mobile layout, console errors). Bugs found that way were fixed and are covered by tests where testable: field-level issues missing their source row, OS dark mode leaking into the light theme, and a "-0.00 pp" display.
