import { Crosshair } from 'lucide-react';
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Change, DailyPoint, Onset, ServiceDetail, ServiceStatus } from '@shared/types';
import { Delta, ErrorState, Skeleton, StatusBadge } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { toQuery, useApi } from '@/lib/api';
import { fmt, formatDay, formatRange, relativeChange, signed } from '@/lib/format';
import { prefersMotion } from '@/lib/motion';
import { bandOf, hasBand, onsetMarks, outsideDot, OutsideDotIcon } from './chartMarks';
import { InsightList } from './InsightsPanel';
import { IssueList } from './DataQualityPanel';

type ChartKey = 'requests' | 'errorRate' | 'p95_ms';

function MiniChart({
  data,
  onsets,
  dataKey,
  label,
  format,
}: {
  data: DailyPoint[];
  onsets: Onset[];
  dataKey: ChartKey;
  label: string;
  format: (n: number | null) => string;
}) {
  const animate = prefersMotion();
  return (
    <div className="rounded-lg border p-3">
      <div className="text-muted-foreground text-xs font-medium">{label}</div>
      <div className="mt-2 h-28" role="img" aria-label={`Daily ${label.toLowerCase()} for the selected period`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <XAxis dataKey="date" hide />
            <YAxis hide domain={[0, 'auto']} />
            <Tooltip
              formatter={(v) => [format(typeof v === 'number' ? v : null), label]}
              labelFormatter={(d) => formatDay(String(d), true)}
              contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: 'var(--border)' }}
            />
            {hasBand(data, dataKey) && (
              <Area
                dataKey={bandOf(dataKey)}
                tooltipType="none"
                type="monotone"
                stroke="none"
                fill="var(--foreground)"
                fillOpacity={0.06}
                activeDot={false}
                isAnimationActive={animate}
              />
            )}
            {onsetMarks(onsets, dataKey, data[0]?.date ?? '', true).map((m) => (
              <ReferenceLine
                key={m.date}
                x={m.date}
                stroke="var(--foreground)"
                strokeOpacity={0.45}
                strokeDasharray="3 3"
              />
            ))}
            <Line
              type="monotone"
              dataKey={dataKey}
              name={label}
              stroke="var(--chart-1)"
              strokeWidth={2}
              dot={outsideDot(dataKey, 3)}
              connectNulls={false}
              isAnimationActive={animate}
              animationDuration={600}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function ComparisonRow({
  label,
  change,
  format,
  upIsBad,
  absolute,
}: {
  label: string;
  change: Change | null;
  format: (n: number | null) => string;
  upIsBad?: boolean;
  absolute?: boolean;
}) {
  const delta = !change
    ? null
    : absolute
      ? change.current !== null && change.previous !== null
        ? change.current - change.previous
        : null
      : relativeChange(change.current, change.previous);
  return (
    <tr className="border-t">
      <th scope="row" className="py-2 pr-3 text-left font-medium">
        {label}
      </th>
      <td className="py-2 pr-3 text-right">{format(change?.previous ?? null)}</td>
      <td className="py-2 pr-3 text-right font-medium">{format(change?.current ?? null)}</td>
      <td className="py-2 text-right">
        <Delta {...(absolute ? signed(delta, ' pp', 2) : signed(delta, '%', 1))} upIsBad={upIsBad} />
      </td>
    </tr>
  );
}

function DetailBody({ detail, onFocus }: { detail: ServiceDetail; onFocus: () => void }) {
  const { totals, comparison: c } = detail;
  return (
    <div className="space-y-6 px-4 pb-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Requests', fmt.compact(totals.requests)],
          ['Error rate', fmt.rate(totals.errorRate)],
          ['Cost', fmt.usd(totals.cost)],
          ['Days reported', `${totals.observedServiceDays} of ${detail.period.days}`],
        ].map(([label, value]) => (
          <div key={label} className="bg-muted/50 rounded-lg p-3">
            <div className="text-muted-foreground text-xs">{label}</div>
            <div className="text-foreground mt-0.5 text-lg font-semibold tabular">{value}</div>
          </div>
        ))}
      </div>

      <section aria-labelledby="detail-compare">
        <h3 id="detail-compare" className="text-sm font-semibold">
          Week over week
        </h3>
        {c ? (
          <table className="mt-2 w-full text-sm tabular">
            <thead className="text-muted-foreground text-xs">
              <tr>
                <th className="py-1 text-left font-medium">Metric</th>
                <th className="py-1 pr-3 text-right font-medium">{formatRange(c.previous.from, c.previous.to)}</th>
                <th className="py-1 pr-3 text-right font-medium">{formatRange(c.current.from, c.current.to)}</th>
                <th className="py-1 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              <ComparisonRow label="Requests / day" change={c.requestsPerDay} format={fmt.whole} />
              <ComparisonRow label="Error rate" change={c.errorRate} format={(n) => fmt.rate(n)} upIsBad absolute />
              <ComparisonRow label="p95 (median of days)" change={c.medianP95} format={fmt.ms} upIsBad />
              <ComparisonRow label="Cost / day" change={c.costPerDay} format={fmt.usdCents} />
            </tbody>
          </table>
        ) : (
          <p className="text-muted-foreground mt-2 text-sm">Needs a period ending at least 14 days into the data.</p>
        )}
      </section>

      <section aria-labelledby="detail-history" className="space-y-3">
        <h3 id="detail-history" className="text-sm font-semibold">
          Daily history · {formatRange(detail.period.from, detail.period.to)}
        </h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <MiniChart
            data={detail.daily}
            onsets={detail.onsets}
            dataKey="requests"
            label="Requests"
            format={fmt.whole}
          />
          <MiniChart
            data={detail.daily}
            onsets={detail.onsets}
            dataKey="errorRate"
            label="Error rate"
            format={(n) => fmt.rate(n)}
          />
          <MiniChart data={detail.daily} onsets={detail.onsets} dataKey="p95_ms" label="p95 latency" format={fmt.ms} />
        </div>
        <p className="text-muted-foreground text-xs">
          Grey band: normal daily range. <OutsideDotIcon /> outside it. Dashed line: start of a run of 2+ such days.
          Gaps mark days with no record or no valid value.
        </p>
      </section>

      <section aria-labelledby="detail-insights" className="space-y-2">
        <h3 id="detail-insights" className="text-sm font-semibold">
          Findings
        </h3>
        {detail.insights.length > 0 ? (
          <InsightList insights={detail.insights} />
        ) : (
          <p className="text-muted-foreground text-sm">
            No rule fired and no data issues for this service in this period.
          </p>
        )}
      </section>

      {detail.issues.length > 0 && (
        <section aria-labelledby="detail-issues" className="space-y-2">
          <h3 id="detail-issues" className="text-sm font-semibold">
            Source records behind the data notes
          </h3>
          <IssueList issues={detail.issues} />
        </section>
      )}

      <Button onClick={onFocus} variant="outline" className="w-full">
        <Crosshair aria-hidden /> Filter the whole dashboard to {detail.service.id}
      </Button>
    </div>
  );
}

export function ServiceDetailSheet({
  serviceId,
  status,
  from,
  to,
  onClose,
  onFocus,
}: {
  serviceId: string | null;
  status: ServiceStatus | undefined;
  from: string | null;
  to: string | null;
  onClose: () => void;
  onFocus: (id: string) => void;
}) {
  const path = serviceId ? `/api/services/${encodeURIComponent(serviceId)}${toQuery({ from, to })}` : null;
  const { data, error, retry } = useApi<ServiceDetail>(path);
  const detail = data?.service.id === serviceId ? data : undefined;

  return (
    <Sheet open={serviceId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <div className="flex items-center gap-2">
            <SheetTitle className="text-lg">{serviceId}</SheetTitle>
            {status && <StatusBadge status={status} />}
          </div>
          <SheetDescription>
            {detail
              ? `${detail.service.region} · ${formatRange(detail.period.from, detail.period.to)}`
              : 'Loading service details…'}
          </SheetDescription>
        </SheetHeader>
        {error ? (
          <div className="px-4">
            <ErrorState message={error} onRetry={retry} />
          </div>
        ) : !detail ? (
          <div className="space-y-3 px-4">
            <Skeleton className="h-20" />
            <Skeleton className="h-40" />
            <Skeleton className="h-32" />
          </div>
        ) : (
          <DetailBody detail={detail} onFocus={() => onFocus(detail.service.id)} />
        )}
      </SheetContent>
    </Sheet>
  );
}
