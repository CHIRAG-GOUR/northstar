import type {
  AnomalyMetric,
  DataQualityIssue,
  Insight,
  InsightKind,
  Period,
  ServiceStatus,
  Severity,
  UsageRecord,
} from '../../shared/types.js';
import { ANOMALY, type AnomalyRun } from './anomalies.js';
import { windowStats } from './metrics.js';

/**
 * Deterministic, explainable rules. Each compares the last 7 days with the 7 days before.
 * With 7 daily points per side these are operational thresholds, not significance tests;
 * the minimum-observation guard stops a rule from firing on thin data.
 */
export const RULES = {
  minObservedDays: 5,
  errorRate: { warnRatio: 1.5, criticalRatio: 2, minIncrease: 0.001 },
  latency: { warnRatio: 1.25, criticalRatio: 1.5 },
  traffic: { dropRatio: 0.7, surgeRatio: 1.3 },
} as const;

const pct = (rate: number) => `${(rate * 100).toFixed(2)}%`;
const ms = (value: number) => `${Math.round(value).toLocaleString('en-US')} ms`;
const signedPct = (ratio: number) => `${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(0)}%`;
const formatDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const span = (p: Period) => `${formatDay(p.from)}–${formatDay(p.to)}`;

const severityRank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };

export function trendInsights(
  records: UsageRecord[],
  service: string,
  windows: { current: Period; previous: Period },
): Insight[] {
  const cur = windowStats(records, service, windows.current);
  const prev = windowStats(records, service, windows.previous);
  if (cur.observedDays < RULES.minObservedDays || prev.observedDays < RULES.minObservedDays) return [];

  const insights: Insight[] = [];
  const when = `${span(windows.current)} vs ${span(windows.previous)}`;
  const trafficRatio = ratio(cur.requestsPerDay, prev.requestsPerDay);
  const trafficNote =
    trafficRatio === null ? '' : ` Requests per day changed ${signedPct(trafficRatio)} over the same weeks.`;

  const errorRatio = ratio(cur.errorRate, prev.errorRate);
  if (
    errorRatio !== null &&
    errorRatio >= RULES.errorRate.warnRatio &&
    cur.errorRate! - prev.errorRate! >= RULES.errorRate.minIncrease
  ) {
    insights.push({
      id: `${service}-error_rate_increase`,
      kind: 'error_rate_increase',
      severity: errorRatio >= RULES.errorRate.criticalRatio ? 'critical' : 'warning',
      service,
      title: `Error rate up ${errorRatio.toFixed(1)}× week over week`,
      detail: `${pct(cur.errorRate!)} of requests failed over ${span(windows.current)}, up from ${pct(prev.errorRate!)} over ${span(windows.previous)} (${cur.errors.toLocaleString('en-US')} vs ${prev.errors.toLocaleString('en-US')} errors).${trafficNote}`,
      rule: `Error rate = Σ errors ÷ Σ requests per 7-day window (${when}). Flags at ≥ ${RULES.errorRate.warnRatio}× the previous week and at least ${RULES.errorRate.minIncrease * 100} pp higher; critical at ≥ ${RULES.errorRate.criticalRatio}×.`,
      why: 'More of this service’s requests are failing. When traffic is roughly flat, the rise points at the service itself rather than at extra load.',
    });
  }

  const latencyRatio = ratio(cur.medianP95, prev.medianP95);
  if (
    latencyRatio !== null &&
    latencyRatio >= RULES.latency.warnRatio &&
    cur.latencyDays >= RULES.minObservedDays &&
    prev.latencyDays >= RULES.minObservedDays
  ) {
    insights.push({
      id: `${service}-latency_regression`,
      kind: 'latency_regression',
      severity: latencyRatio >= RULES.latency.criticalRatio ? 'critical' : 'warning',
      service,
      title: `p95 latency up ${latencyRatio.toFixed(1)}×`,
      detail: `Median daily p95 latency was ${ms(cur.medianP95!)} over ${span(windows.current)}, up from ${ms(prev.medianP95!)} over ${span(windows.previous)}.`,
      rule: `Median of the daily p95 values in each 7-day window (${when}); the median resists a single spike. Flags at ≥ ${RULES.latency.warnRatio}×; critical at ≥ ${RULES.latency.criticalRatio}×.`,
      why: 'p95 is the latency that 1 in 20 requests exceeds. A sustained rise means users are noticeably waiting, and it often comes before timeouts and errors.',
    });
  }

  if (trafficRatio !== null && (trafficRatio <= RULES.traffic.dropRatio || trafficRatio >= RULES.traffic.surgeRatio)) {
    const drop = trafficRatio <= RULES.traffic.dropRatio;
    insights.push({
      id: `${service}-${drop ? 'traffic_drop' : 'traffic_surge'}`,
      kind: drop ? 'traffic_drop' : 'traffic_surge',
      severity: drop ? 'warning' : 'info',
      service,
      title: `Requests ${drop ? 'down' : 'up'} ${signedPct(trafficRatio)} week over week`,
      detail: `${Math.round(cur.requestsPerDay!).toLocaleString('en-US')} requests/day over ${span(windows.current)} vs ${Math.round(prev.requestsPerDay!).toLocaleString('en-US')} over ${span(windows.previous)}.`,
      rule: `Average requests per observed day in each 7-day window (${when}). Flags a drop at ≤ ${signedPct(RULES.traffic.dropRatio)} or a surge at ≥ ${signedPct(RULES.traffic.surgeRatio)}.`,
      why: drop
        ? 'A sudden fall in usage can mean clients cannot reach the service, or an upstream change. Confirm it was expected.'
        : 'Capacity and cost scale with traffic. Confirm the growth was expected.',
    });
  }
  return insights;
}

// Which daily metric (and direction) each week-over-week rule is about.
const WEEKLY_SIGNAL: Partial<Record<InsightKind, { metric: AnomalyMetric; direction: 'up' | 'down' }>> = {
  error_rate_increase: { metric: 'errorRate', direction: 'up' },
  latency_regression: { metric: 'p95_ms', direction: 'up' },
  traffic_drop: { metric: 'requests', direction: 'down' },
  traffic_surge: { metric: 'requests', direction: 'up' },
};

const METRIC_LABEL: Record<AnomalyMetric, string> = {
  requests: 'Requests',
  errorRate: 'Error rate',
  p95_ms: 'p95 latency',
};
const formatMetric = (metric: AnomalyMetric, value: number) =>
  metric === 'errorRate' ? pct(value) : metric === 'p95_ms' ? ms(value) : Math.round(value).toLocaleString('en-US');

/**
 * Combines the week-over-week rules with daily anomaly runs for one service:
 * - a weekly insight that has a matching daily run gets the day the change started (`since`);
 * - a daily run with no weekly insight yet becomes an early warning. Falling errors or latency are
 *   improvements, so they never raise one.
 */
export function withDailySignals(service: string, weekly: Insight[], runs: AnomalyRun[]): Insight[] {
  const matches = (insight: Insight, run: AnomalyRun) => {
    const signal = WEEKLY_SIGNAL[insight.kind];
    return signal?.metric === run.metric && signal.direction === run.direction;
  };
  const insights = weekly.map((insight) => {
    const run = runs.find((r) => matches(insight, r));
    return run
      ? {
          ...insight,
          since: run.from,
          detail: `${insight.detail} Daily values first left their normal range on ${formatDay(run.from)}.`,
        }
      : insight;
  });

  for (const run of runs) {
    if (insights.some((i) => WEEKLY_SIGNAL[i.kind]?.metric === run.metric)) continue;
    if (run.metric !== 'requests' && run.direction === 'down') continue;
    const last = run.days.at(-1)!;
    const label = METRIC_LABEL[run.metric];
    insights.push({
      id: `${service}-sustained_anomaly-${run.metric}`,
      kind: 'sustained_anomaly',
      severity: run.metric === 'requests' && run.direction === 'up' ? 'info' : 'warning',
      service,
      since: run.from,
      title: `${label} ${run.direction === 'up' ? 'above' : 'below'} its normal range since ${formatDay(run.from)}`,
      detail: `${run.days.length} days in a row outside the normal range (${formatDay(run.from)}–${formatDay(run.to)}). On ${formatDay(last.date)}: ${formatMetric(run.metric, last.value)} against a normal range of ${formatMetric(run.metric, last.low)}–${formatMetric(run.metric, last.high)}.`,
      rule: `Each day is compared with the ${ANOMALY.baselineDays} most recent earlier days that were not flagged themselves (for requests, weekdays with weekdays and weekends with weekends). Normal range = median ± ${ANOMALY.threshold} × scaled MAD, and the day must also differ from the median by at least ${ANOMALY.minRelativeChange * 100}%. Raised after ${ANOMALY.sustainedDays} or more days in a row.`,
      why: 'This catches a change from daily values, before a whole week has moved enough for the week-over-week rules to fire.',
    });
  }
  return insights;
}

export function dataQualityInsight(service: string, issues: DataQualityIssue[]): Insight | null {
  const relevant = issues.filter((i) => i.service === service && i.kind !== 'out_of_order');
  if (relevant.length === 0) return null;
  const missingDays = relevant.filter((i) => i.kind === 'missing_observation').length;
  const excluded = relevant.filter((i) => i.action === 'excluded').length;
  const fields = relevant.filter((i) => i.kind === 'missing_value' || i.kind === 'invalid_value').length;
  const parts = [
    missingDays && `${missingDays} missing day${missingDays > 1 ? 's' : ''}`,
    excluded && `${excluded} excluded source record${excluded > 1 ? 's' : ''}`,
    fields && `${fields} missing or invalid value${fields > 1 ? 's' : ''}`,
  ].filter(Boolean);
  return {
    id: `${service}-data_quality`,
    kind: 'data_quality',
    severity: 'info',
    service,
    title: `${relevant.length} data quality issue${relevant.length > 1 ? 's' : ''} in this period`,
    detail: `${parts.join(', ')}. ${relevant.map((i) => i.message).join(' ')}`,
    rule: 'Any expected day with no record, any excluded source record, and any missing or invalid value for this service in the selected period.',
    why: 'Figures for this service rest on fewer observations. They are not estimated or filled in, so read small changes with care.',
  };
}

export function sortInsights(insights: Insight[]): Insight[] {
  return [...insights].sort(
    (a, b) => severityRank[a.severity] - severityRank[b.severity] || a.service.localeCompare(b.service),
  );
}

export function statusFor(insights: Insight[]): ServiceStatus {
  if (insights.some((i) => i.severity === 'critical')) return 'investigate';
  if (insights.some((i) => i.severity === 'warning')) return 'watch';
  return 'healthy';
}

function ratio(current: number | null, previous: number | null): number | null {
  return current !== null && previous !== null && previous > 0 ? current / previous : null;
}
