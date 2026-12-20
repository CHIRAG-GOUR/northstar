import { addDays } from '../../shared/dates.js';
import type {
  AnomalyMetric,
  DailyPoint,
  DataQualityIssue,
  DataQualityReport,
  Insight,
  NormalRange,
  Onset,
  ServiceDetail,
  ServiceRow,
  Summary,
} from '../../shared/types.js';
import { checkDays, sustainedRuns, type AnomalyRun, type DayCheck } from './anomalies.js';
import type { CleanDataset } from './cleaning.js';
import { dataQualityInsight, sortInsights, statusFor, trendInsights, withDailySignals } from './insights.js';
import {
  compare,
  comparisonWindows,
  computeTotals,
  dailySeries,
  filterRecords,
  median,
  toPeriod,
  type Filter,
} from './metrics.js';

/** Composes metrics and insights for one filter. Every endpoint goes through these, so they cannot disagree. */

function issuesInPeriod(data: CleanDataset, filter: Filter): DataQualityIssue[] {
  const services = new Set(filter.services);
  return data.issues.filter(
    (i) =>
      i.service !== null && services.has(i.service) && i.date !== null && i.date >= filter.from && i.date <= filter.to,
  );
}

/** Daily checks up to the period's end only: a filtered view never sees days after it. */
function dailySignals(data: CleanDataset, service: string, filter: Filter): { checks: DayCheck[]; runs: AnomalyRun[] } {
  const checks = checkDays(data.records, service).filter((c) => c.date <= filter.to);
  return { checks, runs: sustainedRuns(checks) };
}

function onsetsInPeriod(service: string, runs: AnomalyRun[], filter: Filter): Onset[] {
  return runs
    .filter((r) => r.to >= filter.from && r.from <= filter.to)
    .map(({ metric, direction, from, to }) => ({ service, metric, direction, from, to }));
}

function withNormalRanges(daily: DailyPoint[], checks: DayCheck[]): DailyPoint[] {
  const byDate = Map.groupBy(checks, (c) => c.date);
  return daily.map((point) => {
    const normal: Partial<Record<AnomalyMetric, NormalRange>> = {};
    for (const c of byDate.get(point.date) ?? []) normal[c.metric] = { low: c.low, high: c.high, outside: c.anomalous };
    return { ...point, normal };
  });
}

function insightsByService(data: CleanDataset, filter: Filter): Map<string, Insight[]> {
  const windows = comparisonWindows(filter.to, data.from);
  const issues = issuesInPeriod(data, filter);
  const recent = addDays(filter.to, -6);
  return new Map(
    filter.services.map((service) => {
      const weekly = windows ? trendInsights(data.records, service, windows) : [];
      // Only runs still going on in the last 7 days of the period can raise or back up an alert.
      const active = dailySignals(data, service, filter).runs.filter((r) => r.to >= recent && r.to >= filter.from);
      const found = withDailySignals(service, weekly, active);
      const quality = dataQualityInsight(service, issues);
      return [service, quality ? [...found, quality] : found];
    }),
  );
}

function earliestSince(insights: Insight[]): string | null {
  const dates = insights.filter((i) => i.since && i.severity !== 'info').map((i) => i.since!);
  return dates.length > 0 ? dates.sort()[0]! : null;
}

export function getInsights(data: CleanDataset, filter: Filter): Insight[] {
  return sortInsights([...insightsByService(data, filter).values()].flat());
}

export function getSummary(data: CleanDataset, filter: Filter): Summary {
  const records = filterRecords(data.records, filter);
  const totals = computeTotals(records, filter);
  const windows = comparisonWindows(filter.to, data.from);
  const insights = insightsByService(data, filter);
  const issues = issuesInPeriod(data, filter);

  const rows: ServiceRow[] = filter.services.map((service) => {
    const own = { ...filter, services: [service] };
    const serviceRecords = records.filter((r) => r.service === service);
    const serviceTotals = computeTotals(serviceRecords, own);
    return {
      service,
      region: serviceRecords[0]?.region ?? data.records.find((r) => r.service === service)?.region ?? '',
      totals: serviceTotals,
      requestsPerDay: serviceRecords.length > 0 ? serviceTotals.requests / serviceRecords.length : null,
      share: totals.requests > 0 ? serviceTotals.requests / totals.requests : null,
      medianP95: median(serviceRecords.flatMap((r) => (r.p95_ms === null ? [] : [r.p95_ms]))),
      comparison: windows ? compare(data.records, [service], windows) : null,
      status: statusFor(insights.get(service) ?? []),
      since: earliestSince(insights.get(service) ?? []),
      issueCount: issues.filter((i) => i.service === service).length,
      trend: dailySeries(serviceRecords, own).map((d) => d.requests),
    };
  });

  const signals = new Map(filter.services.map((s) => [s, dailySignals(data, s, filter)]));
  const daily = dailySeries(records, filter);
  const single = filter.services.length === 1 ? signals.get(filter.services[0]!) : undefined;

  return {
    period: toPeriod(filter.from, filter.to),
    services: filter.services,
    totals,
    comparison: windows ? compare(data.records, filter.services, windows) : null,
    daily: single ? withNormalRanges(daily, single.checks) : daily,
    rows,
    insights: sortInsights([...insights.values()].flat()),
    onsets: [...signals].flatMap(([service, s]) => onsetsInPeriod(service, s.runs, filter)),
  };
}

export function getServiceDetail(data: CleanDataset, filter: Filter): ServiceDetail {
  const service = filter.services[0]!;
  const records = filterRecords(data.records, filter);
  const windows = comparisonWindows(filter.to, data.from);
  const { checks, runs } = dailySignals(data, service, filter);
  return {
    service: {
      id: service,
      region: data.records.find((r) => r.service === service)?.region ?? '',
      observedDays: records.length,
    },
    period: toPeriod(filter.from, filter.to),
    totals: computeTotals(records, filter),
    comparison: windows ? compare(data.records, [service], windows) : null,
    daily: withNormalRanges(dailySeries(records, filter), checks),
    insights: getInsights(data, filter),
    onsets: onsetsInPeriod(service, runs, filter),
    issues: data.issues.filter(
      (i) => i.service === service && (i.date === null || (i.date >= filter.from && i.date <= filter.to)),
    ),
  };
}

export function getDataQuality(data: CleanDataset): DataQualityReport {
  return {
    sourceRecords: data.sourceCount,
    validRecords: data.records.length,
    excludedRecords: data.issues.filter((i) => i.action === 'excluded').length,
    valuesRemoved: data.issues.filter((i) => i.action === 'value_removed').length,
    missingObservations: data.issues.filter((i) => i.kind === 'missing_observation').length,
    coverage: toPeriod(data.from, data.to),
    issues: data.issues,
  };
}
