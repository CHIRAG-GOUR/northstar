import type { DailyPoint, NormalRange, Onset } from '@shared/types';
import { formatDay } from '@/lib/format';

export type ChartMetric = 'requests' | 'errorRate' | 'cost' | 'p95_ms';

export const normalOf = (d: DailyPoint | undefined, metric: ChartMetric): NormalRange | undefined =>
  metric === 'cost' ? undefined : d?.normal?.[metric];

/** [low, high] for the shaded normal band; null leaves a gap where there was not enough history. */
export const bandOf = (metric: ChartMetric) => (d: DailyPoint) => {
  const n = normalOf(d, metric);
  return n ? [n.low, n.high] : null;
};

export const hasBand = (daily: DailyPoint[], metric: ChartMetric) => daily.some((d) => normalOf(d, metric));

/** Recharts dot renderer: a marker only on days outside the normal range. */
export const outsideDot =
  (metric: ChartMetric, r = 4) =>
  ({ cx, cy, payload, index }: { cx?: number; cy?: number; payload?: DailyPoint; index?: number }) =>
    normalOf(payload, metric)?.outside && cx !== undefined && cy !== undefined ? (
      <circle
        key={index}
        cx={cx}
        cy={cy}
        r={r}
        fill="var(--status-warning-text)"
        stroke="var(--card)"
        strokeWidth={2}
      />
    ) : (
      <g key={index} />
    );

/** One marker per onset date; several services starting the same day share a line and a label. */
export function onsetMarks(onsets: Onset[], metric: ChartMetric, from: string, single: boolean) {
  const byDate: Record<string, string[]> = {};
  for (const o of onsets) if (o.metric === metric && o.from >= from) (byDate[o.from] ??= []).push(o.service);
  return Object.entries(byDate).map(([date, services]) => ({
    date,
    label: single
      ? `Outside normal from ${formatDay(date)}`
      : `${services.join(', ')} outside normal from ${formatDay(date)}`,
  }));
}

export function OutsideDotIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="inline-block align-[-1px]">
      <circle cx="5" cy="5" r="3.5" fill="var(--status-warning-text)" />
    </svg>
  );
}
