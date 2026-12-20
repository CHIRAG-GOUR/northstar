import { useId, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DailyPoint, Summary } from '@shared/types';
import { Skeleton } from '@/components/common';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fmt, formatDay } from '@/lib/format';
import { prefersMotion } from '@/lib/motion';
import { bandOf, hasBand, normalOf, onsetMarks, outsideDot, OutsideDotIcon, type ChartMetric } from './chartMarks';

type MetricKey = ChartMetric;

const METRICS: Record<
  MetricKey,
  { label: string; axis: string; format: (n: number | null) => string; tick: (n: number) => string }
> = {
  requests: { label: 'Requests', axis: 'Requests per day', format: fmt.whole, tick: (n) => fmt.compact(n) },
  errorRate: {
    label: 'Error rate',
    axis: 'Errors ÷ requests',
    format: (n) => fmt.rate(n),
    tick: (n) => fmt.rate(n, 1),
  },
  cost: { label: 'Cost', axis: 'USD per day', format: fmt.usdCents, tick: (n) => fmt.usd(n) },
  p95_ms: { label: 'p95 latency', axis: 'Milliseconds', format: fmt.ms, tick: (n) => fmt.whole(n) },
};

function ChartTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: { payload: DailyPoint }[];
  metric: MetricKey;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const value = point[metric];
  const normal = normalOf(point, metric);
  return (
    <div className="bg-popover text-popover-foreground rounded-md border px-3 py-2 text-xs shadow-md">
      <div className="font-medium">{formatDay(point.date, true)}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-muted-foreground">{METRICS[metric].label}</span>
        <span className="font-semibold tabular">{METRICS[metric].format(value)}</span>
      </div>
      {normal && (
        <div className="text-muted-foreground mt-0.5 tabular">
          Normal {METRICS[metric].format(normal.low)} – {METRICS[metric].format(normal.high)}
          {normal.outside && <div className="text-warning-text font-medium">Outside its normal range</div>}
        </div>
      )}
      {point.missing.length > 0 ? (
        <div className="text-warning-text mt-1 max-w-56">
          Not plotted: {point.missing.join(', ')} did not report this day, so a total would be misleading.
        </div>
      ) : (
        value === null && <div className="text-warning-text mt-1">No valid value recorded for this day.</div>
      )}
    </div>
  );
}

export function TrendChart({ summary }: { summary: Summary | undefined }) {
  const [selected, setSelected] = useState<MetricKey>('requests');
  const fillId = `trend-fill${useId().replace(/[^\w-]/g, '')}`;
  if (!summary) return <Skeleton className="h-[380px]" />;

  const single = summary.services.length === 1;
  // p95 is a percentile: it cannot be summed or averaged across services, so it is only offered for one.
  const metric = selected === 'p95_ms' && !single ? 'requests' : selected;
  const config = METRICS[metric];
  const gaps = summary.daily.filter((d) => d[metric] === null);
  const window = summary.comparison?.current;
  const scope = single ? summary.services[0] : `all ${summary.services.length} services`;
  const band = hasBand(summary.daily, metric);
  const marks = onsetMarks(summary.onsets, metric, summary.period.from, single);
  const animate = prefersMotion();

  return (
    <Card className="gap-0 p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-foreground text-sm font-semibold">Daily {config.label.toLowerCase()}</h3>
          <p className="text-muted-foreground text-xs">
            {config.axis} · {scope}
          </p>
        </div>
        <Tabs value={metric} onValueChange={(v) => setSelected(v as MetricKey)}>
          <TabsList variant="line" aria-label="Metric shown in the chart">
            {(Object.keys(METRICS) as MetricKey[]).map((key) => (
              <TabsTrigger
                key={key}
                value={key}
                disabled={key === 'p95_ms' && !single}
                title={
                  key === 'p95_ms' && !single ? 'Select one service: p95 cannot be combined across services' : undefined
                }
              >
                {METRICS[key].label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div
        className="mt-4 h-[280px]"
        role="img"
        aria-label={`Line chart of daily ${config.label.toLowerCase()} for ${scope}, ${summary.period.from} to ${summary.period.to}. Exact values are in the data table below.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={summary.daily} margin={{ top: 20, right: 12, bottom: 0, left: 4 }}>
            <defs>
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--chart-1)', stopOpacity: 0.16 }} />
                <stop offset="100%" style={{ stopColor: 'var(--chart-1)', stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            {window && window.from >= summary.period.from && (
              <ReferenceArea x1={window.from} x2={window.to} fill="var(--brand)" fillOpacity={0.06} />
            )}
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => formatDay(d)}
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--axis)' }}
              minTickGap={24}
            />
            <YAxis
              tickFormatter={config.tick}
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              tickLine={false}
              axisLine={false}
              width={56}
              domain={[0, 'auto']}
            />
            <Tooltip content={<ChartTooltip metric={metric} />} cursor={{ stroke: 'var(--axis)' }} />
            {band && (
              <Area
                key={`band-${metric}`}
                dataKey={bandOf(metric)}
                tooltipType="none"
                type="monotone"
                stroke="none"
                fill="var(--foreground)"
                fillOpacity={0.06}
                connectNulls={false}
                activeDot={false}
                isAnimationActive={animate}
                animationDuration={500}
              />
            )}
            {marks.map((m) => (
              <ReferenceLine
                key={m.date}
                x={m.date}
                stroke="var(--foreground)"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
                label={{ value: m.label, position: 'insideTopRight', fontSize: 11, fill: 'var(--foreground)' }}
              />
            ))}
            <Area
              key={metric}
              type="monotone"
              dataKey={metric}
              stroke="var(--chart-1)"
              strokeWidth={2}
              fill={`url(#${fillId})`}
              dot={outsideDot(metric)}
              activeDot={{ r: 4, stroke: 'var(--card)', strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={animate}
              animationDuration={700}
              animationEasing="ease-out"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="text-muted-foreground mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>
          {window && 'Tinted: last 7 days, compared with the 7 before. '}
          {band && (
            <>
              Grey band: normal daily range, from up to 14 earlier comparable days. <OutsideDotIcon /> outside it.{' '}
            </>
          )}
          {gaps.length > 0
            ? `Gap${gaps.length > 1 ? 's' : ''}: ${gaps
                .map(
                  (d) =>
                    `${formatDay(d.date)} (${d.missing.length > 0 ? `${d.missing.join(', ')} did not report` : 'no valid value recorded'})`,
                )
                .join('; ')}. Left empty rather than estimated.`
            : 'Every selected service reported on every day shown.'}
        </span>
        <details className="group">
          <summary className="text-foreground cursor-pointer font-medium underline-offset-4 hover:underline">
            Show data table
          </summary>
          <div className="mt-2 max-h-64 overflow-auto rounded-md border">
            <table className="w-full text-left text-xs tabular">
              <thead className="bg-muted sticky top-0">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Date</th>
                  <th className="px-3 py-1.5 text-right font-medium">{config.label}</th>
                  <th className="px-3 py-1.5 font-medium">Reported</th>
                </tr>
              </thead>
              <tbody>
                {summary.daily.map((d) => (
                  <tr key={d.date} className="border-t">
                    <td className="px-3 py-1">{formatDay(d.date, true)}</td>
                    <td className="px-3 py-1 text-right">{config.format(d[metric])}</td>
                    <td className="px-3 py-1">
                      {d.reported}/{d.expected}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </Card>
  );
}
