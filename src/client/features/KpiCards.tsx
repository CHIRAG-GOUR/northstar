import type { ReactNode } from 'react';
import { addDays } from '@shared/dates';
import type { Summary } from '@shared/types';
import { Delta, InfoTip, Skeleton } from '@/components/common';
import { Card } from '@/components/ui/card';
import { fmt, formatDay, relativeChange, signed } from '@/lib/format';
import { AnimatedNumber } from '@/lib/motion';

function Kpi({
  label,
  definition,
  value,
  sub,
  delta,
}: {
  label: string;
  definition: ReactNode;
  value: ReactNode;
  sub: ReactNode;
  delta: ReactNode;
}) {
  return (
    <Card className="gap-0 px-5 py-4 shadow-xs transition-shadow hover:shadow-sm">
      <div className="text-muted-foreground flex items-center gap-1.5 text-sm font-medium">
        {label}
        <InfoTip label={`How ${label.toLowerCase()} is calculated`}>{definition}</InfoTip>
      </div>
      <div className="text-foreground mt-2 text-[1.75rem] leading-tight font-semibold tracking-tight tabular">
        {value}
      </div>
      <div className="text-muted-foreground mt-1 text-sm">{sub}</div>
      <div className="border-border/70 mt-3 border-t pt-2.5 text-xs">{delta}</div>
    </Card>
  );
}

function WeekDelta({ value, text, upIsBad }: { value: number | null; text: string; upIsBad?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <Delta value={value} text={text} upIsBad={upIsBad} />
      <span className="text-muted-foreground">last 7 days vs prior 7</span>
    </span>
  );
}

export function KpiCards({
  summary,
  coverageFrom,
}: {
  summary: Summary | undefined;
  coverageFrom: string | undefined;
}) {
  if (!summary) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[150px]" />
        ))}
      </div>
    );
  }
  const { totals, comparison: c, rows, period } = summary;
  const noComparison = (
    <span className="text-muted-foreground">
      No week-over-week comparison: needs a period ending{' '}
      {coverageFrom ? `on or after ${formatDay(addDays(coverageFrom, 13))}` : 'at least 14 days into the data'}.
    </span>
  );
  const requestsChange = c && relativeChange(c.requestsPerDay.current, c.requestsPerDay.previous);
  const costChange = c && relativeChange(c.costPerDay.current, c.costPerDay.previous);
  const errorDelta =
    c && c.errorRate.current !== null && c.errorRate.previous !== null
      ? c.errorRate.current - c.errorRate.previous
      : null;
  const flagged = rows.filter((r) => r.status !== 'healthy');
  const critical = flagged.filter((r) => r.status === 'investigate').length;
  const missingDays = totals.expectedServiceDays - totals.observedServiceDays;
  const missingCost = totals.observedServiceDays - totals.costObservedServiceDays;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi
        label="Requests"
        definition={
          <>
            Sum of daily requests for the selected services and dates. The change compares average requests per observed
            day, so a missing day is not counted as a drop.
          </>
        }
        value={<AnimatedNumber value={totals.requests} format={fmt.compact} />}
        sub={
          <>
            {fmt.compact(totals.requests / period.days)} per day over {period.days} days
            {missingDays > 0 && ` · ${missingDays} service-day${missingDays > 1 ? 's' : ''} not reported`}
          </>
        }
        delta={c ? <WeekDelta {...signed(requestsChange, '%', 1)} /> : noComparison}
      />
      <Kpi
        label="Error rate"
        definition={
          <>
            Total errors ÷ total requests. Weighted by traffic, so busy services count for more than quiet ones. The
            change is in percentage points (pp).
          </>
        }
        value={<AnimatedNumber value={totals.errorRate} format={(n) => fmt.rate(n)} />}
        sub={<>{fmt.compact(totals.errors)} failed requests</>}
        delta={c ? <WeekDelta {...signed(errorDelta, ' pp', 2)} upIsBad /> : noComparison}
      />
      <Kpi
        label="Cost"
        definition={
          <>
            Sum of valid daily cost. Days whose cost is missing or invalid (e.g. negative) are left out, not counted as
            $0. Cost per 1K requests uses only days with a valid cost.
          </>
        }
        value={<AnimatedNumber value={totals.cost} format={fmt.usd} />}
        sub={
          <>
            {fmt.usdCents(totals.costPer1kRequests)} per 1K requests
            {missingCost > 0 && ` · ${missingCost} day${missingCost > 1 ? 's' : ''} without valid cost`}
          </>
        }
        delta={c ? <WeekDelta {...signed(costChange, '%', 1)} /> : noComparison}
      />
      <Kpi
        label="Needs attention"
        definition={
          <>
            Services where an alert rule fired: error rate or p95 latency up sharply, or traffic dropping, comparing the
            last 7 days with the 7 before; or a metric outside its normal daily range for 2+ days in the last week. See
            Insights for the rules.
          </>
        }
        value={`${flagged.length} of ${rows.length}`}
        sub={
          flagged.length > 0 ? (
            <span className="text-foreground font-medium">{flagged.map((r) => r.service).join(', ')}</span>
          ) : (
            'No alert rule fired'
          )
        }
        delta={
          <span className="text-muted-foreground">
            {critical > 0 ? (
              <span className="text-critical-text font-medium">{critical} critical</span>
            ) : (
              'None critical'
            )}
            {' · '}
            {rows.length - flagged.length} healthy
          </span>
        }
      />
    </div>
  );
}
