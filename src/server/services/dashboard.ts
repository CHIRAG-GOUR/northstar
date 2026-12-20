import type {
  DataQualityIssue,
  DataQualityReport,
  Insight,
  ServiceDetail,
  ServiceRow,
  Summary,
} from '../../shared/types.js';
import type { CleanDataset } from './cleaning.js';
import { dataQualityInsight, sortInsights, statusFor, trendInsights } from './insights.js';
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

function insightsByService(data: CleanDataset, filter: Filter): Map<string, Insight[]> {
  const windows = comparisonWindows(filter.to, data.from);
  const issues = issuesInPeriod(data, filter);
  return new Map(
    filter.services.map((service) => {
      const found = windows ? trendInsights(data.records, service, windows) : [];
      const quality = dataQualityInsight(service, issues);
      return [service, quality ? [...found, quality] : found];
    }),
  );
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
      issueCount: issues.filter((i) => i.service === service).length,
      trend: dailySeries(serviceRecords, own).map((d) => d.requests),
    };
  });

  return {
    period: toPeriod(filter.from, filter.to),
    services: filter.services,
    totals,
    comparison: windows ? compare(data.records, filter.services, windows) : null,
    daily: dailySeries(records, filter),
    rows,
    insights: sortInsights([...insights.values()].flat()),
  };
}

export function getServiceDetail(data: CleanDataset, filter: Filter): ServiceDetail {
  const service = filter.services[0]!;
  const records = filterRecords(data.records, filter);
  const windows = comparisonWindows(filter.to, data.from);
  return {
    service: {
      id: service,
      region: data.records.find((r) => r.service === service)?.region ?? '',
      observedDays: records.length,
    },
    period: toPeriod(filter.from, filter.to),
    totals: computeTotals(records, filter),
    comparison: windows ? compare(data.records, [service], windows) : null,
    daily: dailySeries(records, filter),
    insights: getInsights(data, filter),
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
