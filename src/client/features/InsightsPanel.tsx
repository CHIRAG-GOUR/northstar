import { CheckCircle2, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import type { Insight, Summary } from '@shared/types';
import { SeverityLabel, Skeleton } from '@/components/common';
import { Card } from '@/components/ui/card';
import { formatDay } from '@/lib/format';
import { gsap, prefersMotion, useGSAP } from '@/lib/motion';
import { cn } from '@/lib/utils';

function InsightItem({ insight, onOpenService }: { insight: Insight; onOpenService?: (id: string) => void }) {
  return (
    <li
      data-insight
      className={cn(
        'rounded-lg border p-3.5',
        insight.severity === 'critical' && 'border-l-critical border-l-2',
        insight.severity === 'warning' && 'border-l-warning border-l-2',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <SeverityLabel severity={insight.severity} />
          {insight.since && <span className="text-muted-foreground text-xs">since {formatDay(insight.since)}</span>}
        </span>
        {onOpenService && (
          <button
            type="button"
            onClick={() => onOpenService(insight.service)}
            className="text-foreground hover:text-brand focus-visible:ring-ring/50 inline-flex items-center gap-0.5 rounded text-xs font-medium outline-none focus-visible:ring-2"
          >
            {insight.service}
            <ChevronRight className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
      <p className="text-foreground mt-1.5 text-sm font-semibold">{insight.title}</p>
      <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{insight.detail}</p>
      <details className="mt-2 text-xs">
        <summary className="text-foreground cursor-pointer font-medium underline-offset-4 hover:underline">
          How this was calculated
        </summary>
        <dl className="text-muted-foreground mt-2 space-y-1.5 leading-relaxed">
          <div>
            <dt className="text-foreground inline font-medium">Rule: </dt>
            <dd className="inline">{insight.rule}</dd>
          </div>
          <div>
            <dt className="text-foreground inline font-medium">Why it matters: </dt>
            <dd className="inline">{insight.why}</dd>
          </div>
        </dl>
      </details>
    </li>
  );
}

export function InsightList({
  insights,
  onOpenService,
}: {
  insights: Insight[];
  onOpenService?: (id: string) => void;
}) {
  return (
    <ul className="space-y-3">
      {insights.map((i) => (
        <InsightItem key={i.id} insight={i} onOpenService={onOpenService} />
      ))}
    </ul>
  );
}

export function InsightsPanel({
  summary,
  onOpenService,
}: {
  summary: Summary | undefined;
  onOpenService: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (summary && prefersMotion()) gsap.from('[data-insight]', { y: 8, autoAlpha: 0, stagger: 0.06, duration: 0.4 });
    },
    { scope: ref, dependencies: [summary] },
  );
  if (!summary) return <Skeleton className="h-[380px]" />;
  const alerts = summary.insights.filter((i) => i.severity !== 'info');
  const notes = summary.insights.filter((i) => i.severity === 'info');

  return (
    <Card ref={ref} className="gap-0 p-5 shadow-xs">
      <h3 className="text-foreground text-sm font-semibold">What needs attention</h3>
      <p className="text-muted-foreground text-xs">Week-over-week rules and each service's normal daily range</p>
      <div className="mt-4">
        {alerts.length > 0 ? (
          <InsightList insights={alerts} onOpenService={onOpenService} />
        ) : !summary.comparison ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
            No daily value left its normal range. Week-over-week rules compare two full weeks, so they need a period
            ending at least 14 days into the data.
          </p>
        ) : (
          <p className="text-good-text flex items-start gap-2 rounded-lg border p-4 text-sm">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
            No service crossed an alert threshold in this period.
          </p>
        )}
      </div>
      {notes.length > 0 && (
        <details className="mt-4 border-t pt-3">
          <summary className="text-foreground cursor-pointer text-sm font-medium">
            Data notes <span className="text-muted-foreground font-normal">({notes.length} services)</span>
          </summary>
          <div className="mt-3">
            <InsightList insights={notes} onOpenService={onOpenService} />
          </div>
        </details>
      )}
    </Card>
  );
}
