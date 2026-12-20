import { addDays } from '../../shared/dates.js';
import type { AnomalyMetric, UsageRecord } from '../../shared/types.js';
import { median } from './metrics.js';

/**
 * Daily anomaly detection: each day is compared with a "normal range" built from the 14 most recent
 * earlier days that were not themselves flagged (looking back at most 28 days).
 *
 * - Normal range = median ± 3.5 × scaled MAD (median absolute deviation × 1.4826). Median and MAD are
 *   robust: a few odd days in the history barely move them. 3.5 is the usual cut-off for this
 *   "modified z-score" (Iglewicz & Hoaglin).
 * - Requests have a strong weekly pattern, so a weekday is only compared with weekdays and a weekend
 *   day with weekend days. Error rate and p95 show no weekend effect in this data, so they use all days.
 * - A day already flagged is left out of later baselines, so a long incident can't become "normal".
 * - A day must also differ from the median by at least 25%, so a very stable series doesn't flag tiny moves.
 */
export const ANOMALY = {
  baselineDays: 14,
  lookbackDays: 28,
  threshold: 3.5,
  minRelativeChange: 0.25,
  minBaseline: { requests: 3, errorRate: 8, p95_ms: 8 } as Record<AnomalyMetric, number>,
  /** Consecutive anomalous days needed before it counts as sustained (and can raise an alert). */
  sustainedDays: 2,
} as const;

export const ANOMALY_METRICS: AnomalyMetric[] = ['requests', 'errorRate', 'p95_ms'];

export interface DayCheck {
  date: string;
  metric: AnomalyMetric;
  value: number;
  median: number;
  low: number;
  high: number;
  anomalous: boolean;
  direction: 'up' | 'down';
}

export interface AnomalyRun {
  metric: AnomalyMetric;
  direction: 'up' | 'down';
  from: string;
  to: string;
  days: DayCheck[];
}

const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

function valueOf(record: UsageRecord, metric: AnomalyMetric): number | null {
  if (metric === 'errorRate') return record.requests > 0 ? record.errors / record.requests : null;
  return record[metric];
}

/** Checks every day of one service's full history against its own recent, unflagged history. */
export function checkDays(records: UsageRecord[], service: string): DayCheck[] {
  const rows = records.filter((r) => r.service === service).sort((a, b) => a.date.localeCompare(b.date));
  const checks: DayCheck[] = [];
  for (const metric of ANOMALY_METRICS) {
    const flagged = new Set<string>();
    for (const row of rows) {
      const value = valueOf(row, metric);
      if (value === null) continue;
      const since = addDays(row.date, -ANOMALY.lookbackDays);
      const baseline = rows
        .filter((b) => b.date < row.date && b.date >= since && !flagged.has(b.date))
        .filter((b) => metric !== 'requests' || isWeekend(b.date) === isWeekend(row.date))
        .flatMap((b) => {
          const v = valueOf(b, metric);
          return v === null ? [] : [v];
        })
        .slice(-ANOMALY.baselineDays);
      if (baseline.length < ANOMALY.minBaseline[metric]) continue;

      const mid = median(baseline)!;
      // A perfectly flat history has MAD 0; a 1%-of-median floor keeps the range meaningful.
      const spread = Math.max(1.4826 * median(baseline.map((v) => Math.abs(v - mid)))!, Math.abs(mid) * 0.01);
      const low = Math.max(0, mid - ANOMALY.threshold * spread);
      const high = mid + ANOMALY.threshold * spread;
      const anomalous =
        (value > high || value < low) && mid > 0 && Math.abs(value - mid) / mid >= ANOMALY.minRelativeChange;
      if (anomalous) flagged.add(row.date);
      checks.push({
        date: row.date,
        metric,
        value,
        median: mid,
        low,
        high,
        anomalous,
        direction: value >= mid ? 'up' : 'down',
      });
    }
  }
  return checks;
}

/** Groups anomalous days into runs of consecutive days moving the same way, keeping runs of 2+ days. */
export function sustainedRuns(checks: DayCheck[]): AnomalyRun[] {
  const runs: AnomalyRun[] = [];
  for (const metric of ANOMALY_METRICS) {
    let current: AnomalyRun | null = null;
    for (const check of checks.filter((c) => c.metric === metric && c.anomalous)) {
      if (current && current.direction === check.direction && addDays(current.to, 1) === check.date) {
        current.to = check.date;
        current.days.push(check);
      } else {
        if (current) runs.push(current);
        current = { metric, direction: check.direction, from: check.date, to: check.date, days: [check] };
      }
    }
    if (current) runs.push(current);
  }
  return runs.filter((r) => r.days.length >= ANOMALY.sustainedDays);
}
