import { addDays, dayCount, eachDay } from '../../shared/dates.js';
import type { Change, Comparison, DailyPoint, Period, Totals, UsageRecord } from '../../shared/types.js';

/** The single source of truth for every number the dashboard shows. */

export interface Filter {
  services: string[];
  from: string;
  to: string;
}

export const COMPARISON_DAYS = 7;

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
const roundCents = (value: number) => Math.round(value * 100) / 100;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function toPeriod(from: string, to: string): Period {
  return { from, to, days: dayCount(from, to) };
}

export function filterRecords(records: UsageRecord[], filter: Filter): UsageRecord[] {
  const services = new Set(filter.services);
  return records.filter((r) => services.has(r.service) && r.date >= filter.from && r.date <= filter.to);
}

export function computeTotals(records: UsageRecord[], filter: Filter): Totals {
  const requests = sum(records.map((r) => r.requests));
  const errors = sum(records.map((r) => r.errors));
  const costed = records.filter((r) => r.cost_usd !== null);
  const cost = sum(costed.map((r) => r.cost_usd!));
  const costedRequests = sum(costed.map((r) => r.requests));
  return {
    requests,
    errors,
    errorRate: requests > 0 ? errors / requests : null,
    cost: costed.length > 0 ? roundCents(cost) : null,
    costPer1kRequests: costedRequests > 0 ? (cost / costedRequests) * 1000 : null,
    observedServiceDays: records.length,
    expectedServiceDays: filter.services.length * dayCount(filter.from, filter.to),
    costObservedServiceDays: costed.length,
  };
}

export function dailySeries(records: UsageRecord[], filter: Filter): DailyPoint[] {
  const byDate = Map.groupBy(records, (r) => r.date);
  const single = filter.services.length === 1;
  return eachDay(filter.from, filter.to).map((date) => {
    const rows = byDate.get(date) ?? [];
    const reported = new Set(rows.map((r) => r.service));
    const missing = filter.services.filter((s) => !reported.has(s));
    const complete = missing.length === 0;
    const requests = sum(rows.map((r) => r.requests));
    const errors = sum(rows.map((r) => r.errors));
    const costComplete = complete && rows.every((r) => r.cost_usd !== null);
    return {
      date,
      requests: complete ? requests : null,
      errors: complete ? errors : null,
      errorRate: complete && requests > 0 ? errors / requests : null,
      cost: costComplete ? roundCents(sum(rows.map((r) => r.cost_usd!))) : null,
      p95_ms: single ? (rows[0]?.p95_ms ?? null) : null,
      reported: reported.size,
      expected: filter.services.length,
      missing,
    };
  });
}

/** Stats for one service over one window. Averages use observed days only, so a missing day is not a zero. */
export interface WindowStats {
  observedDays: number;
  requests: number;
  errors: number;
  requestsPerDay: number | null;
  errorRate: number | null;
  costPerDay: number | null;
  medianP95: number | null;
  latencyDays: number;
}

export function windowStats(records: UsageRecord[], service: string, period: Period): WindowStats {
  const rows = records.filter((r) => r.service === service && r.date >= period.from && r.date <= period.to);
  const requests = sum(rows.map((r) => r.requests));
  const errors = sum(rows.map((r) => r.errors));
  const costs = rows.flatMap((r) => (r.cost_usd === null ? [] : [r.cost_usd]));
  const latencies = rows.flatMap((r) => (r.p95_ms === null ? [] : [r.p95_ms]));
  return {
    observedDays: rows.length,
    requests,
    errors,
    requestsPerDay: rows.length > 0 ? requests / rows.length : null,
    errorRate: requests > 0 ? errors / requests : null,
    costPerDay: costs.length > 0 ? sum(costs) / costs.length : null,
    medianP95: median(latencies),
    latencyDays: latencies.length,
  };
}

/**
 * Last 7 days ending at `to` vs the 7 days before. Whole weeks on both sides keep the weekday mix
 * equal, which matters here because weekend traffic is roughly 40% lower than weekday traffic.
 * Returns null when the dataset does not reach back far enough.
 */
export function comparisonWindows(to: string, datasetFrom: string): { current: Period; previous: Period } | null {
  const previousFrom = addDays(to, -(2 * COMPARISON_DAYS - 1));
  if (previousFrom < datasetFrom) return null;
  return {
    current: toPeriod(addDays(to, -(COMPARISON_DAYS - 1)), to),
    previous: toPeriod(previousFrom, addDays(to, -COMPARISON_DAYS)),
  };
}

export function compare(
  records: UsageRecord[],
  services: string[],
  windows: { current: Period; previous: Period },
): Comparison {
  const side = (period: Period) => {
    const stats = services.map((s) => windowStats(records, s, period));
    const perDay = (pick: (w: WindowStats) => number | null) => {
      const values = stats.map(pick).filter((v): v is number => v !== null);
      return values.length > 0 ? sum(values) : null;
    };
    const requests = sum(stats.map((s) => s.requests));
    return {
      // Sum of each service's own daily average, so one missing day doesn't drag the total down.
      requestsPerDay: perDay((w) => w.requestsPerDay),
      errorRate: requests > 0 ? sum(stats.map((s) => s.errors)) / requests : null,
      costPerDay: perDay((w) => w.costPerDay),
      medianP95: services.length === 1 ? (stats[0]?.medianP95 ?? null) : null,
    };
  };
  const current = side(windows.current);
  const previous = side(windows.previous);
  const change = (key: keyof typeof current): Change => ({ current: current[key], previous: previous[key] });
  return {
    ...windows,
    requestsPerDay: change('requestsPerDay'),
    errorRate: change('errorRate'),
    costPerDay: change('costPerDay'),
    medianP95: services.length === 1 ? change('medianP95') : null,
  };
}
