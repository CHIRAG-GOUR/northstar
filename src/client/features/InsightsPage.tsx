import { CheckCircle2 } from 'lucide-react';
import type { ServiceRow, Summary } from '@shared/types';
import { Delta, SectionHeading, Skeleton, StatusBadge } from '@/components/common';
import { Card } from '@/components/ui/card';
import { fmt, formatRange, relativeChange, signed } from '@/lib/format';
import { InsightList } from './InsightsPanel';

const requestChange = (r: ServiceRow) =>
  r.comparison ? relativeChange(r.comparison.requestsPerDay.current, r.comparison.requestsPerDay.previous) : null;

/** Last week against the week before for every service, biggest traffic moves first. Values come straight from the API. */
function WeekOverWeek({ summary }: { summary: Summary }) {
  const c = summary.comparison;
  if (!c) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
        Week-over-week needs a period ending at least 14 days into the data. Widen the date range to compare.
      </p>
    );
  }
  const rows = [...summary.rows].sort((a, b) => Math.abs(requestChange(b) ?? 0) - Math.abs(requestChange(a) ?? 0));
  return (
    <Card className="gap-0 overflow-x-auto py-0 shadow-xs">
      <table className="w-full min-w-[640px] text-sm tabular">
        <caption className="text-muted-foreground px-4 pt-3 text-left text-xs">
          {formatRange(c.current.from, c.current.to)} compared with {formatRange(c.previous.from, c.previous.to)}.
          Requests per day average over days each service reported.
        </caption>
        <thead className="text-muted-foreground border-b text-xs">
          <tr>
            <th className="px-4 py-2 text-left font-medium">Service</th>
            <th className="px-4 py-2 text-left font-medium">Status</th>
            <th className="px-4 py-2 text-right font-medium">Requests / day</th>
            <th className="px-4 py-2 text-right font-medium">Change</th>
            <th className="px-4 py-2 text-right font-medium">Error rate</th>
            <th className="px-4 py-2 text-right font-medium">Change</th>
            <th className="px-4 py-2 text-right font-medium">p95 (median)</th>
            <th className="px-4 py-2 text-right font-medium">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const w = r.comparison;
            const err =
              w?.errorRate.current != null && w.errorRate.previous != null
                ? w.errorRate.current - w.errorRate.previous
                : null;
            const p95 = w?.medianP95 ? relativeChange(w.medianP95.current, w.medianP95.previous) : null;
            return (
              <tr key={r.service} className="border-t first:border-t-0">
                <th scope="row" className="text-foreground px-4 py-2.5 text-left font-medium">
                  {r.service}
                </th>
                <td className="px-4 py-2.5">
                  <StatusBadge status={r.status} size="xs" />
                </td>
                <td className="px-4 py-2.5 text-right">{fmt.whole(w?.requestsPerDay.current ?? null)}</td>
                <td className="px-4 py-2.5 text-right">
                  <Delta {...signed(requestChange(r), '%', 1)} />
                </td>
                <td className="px-4 py-2.5 text-right">{fmt.rate(w?.errorRate.current ?? null)}</td>
                <td className="px-4 py-2.5 text-right">
                  <Delta {...signed(err, ' pp', 2)} upIsBad />
                </td>
                <td className="px-4 py-2.5 text-right">{fmt.ms(w?.medianP95?.current ?? null)}</td>
                <td className="px-4 py-2.5 text-right">
                  <Delta {...signed(p95, '%', 0)} upIsBad />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

export function InsightsPage({
  summary,
  onOpenService,
}: {
  summary: Summary | undefined;
  onOpenService: (id: string) => void;
}) {
  if (!summary) return <Skeleton className="h-[480px]" />;
  const alerts = summary.insights.filter((i) => i.severity !== 'info');
  const notes = summary.insights.filter((i) => i.severity === 'info');

  return (
    <div className="space-y-10">
      <section aria-labelledby="alerts" className="space-y-4">
        <SectionHeading
          id="alerts"
          title="Needs attention"
          description="Each alert comes from a fixed rule over the actual records. Open “How this was calculated” for the rule."
        />
        {alerts.length > 0 ? (
          <div className="max-w-3xl">
            <InsightList insights={alerts} onOpenService={onOpenService} />
          </div>
        ) : (
          <p className="text-good-text flex items-start gap-2 rounded-lg border p-4 text-sm">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
            No service crossed an alert threshold or left its normal range in this period.
          </p>
        )}
      </section>

      <section aria-labelledby="wow" className="space-y-4">
        <SectionHeading
          id="wow"
          title="Week over week"
          description="How every service moved, biggest change in traffic first. Red marks a change for the worse."
        />
        <WeekOverWeek summary={summary} />
      </section>

      {notes.length > 0 && (
        <section aria-labelledby="notes" className="space-y-4">
          <SectionHeading
            id="notes"
            title="Data notes"
            description="Services whose figures rest on fewer observations, and why."
          />
          <div className="max-w-3xl">
            <InsightList insights={notes} onOpenService={onOpenService} />
          </div>
        </section>
      )}
    </div>
  );
}
