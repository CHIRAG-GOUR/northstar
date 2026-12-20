import type { DataQualityIssue, DataQualityReport, IssueAction, IssueKind } from '@shared/types';
import { ErrorState, Skeleton } from '@/components/common';
import { Card } from '@/components/ui/card';
import { formatDay } from '@/lib/format';

const KIND: Record<IssueKind, { label: string; decision: string }> = {
  invalid_record: {
    label: 'Invalid record',
    decision:
      'Records that fail validation (impossible date, negative counts, more errors than requests) are excluded.',
  },
  duplicate_record: {
    label: 'Duplicate record',
    decision: 'Exact copies are counted once. Counting both would double that day’s usage.',
  },
  conflicting_record: {
    label: 'Conflicting record',
    decision:
      'When two different records claim the same service and day, the one with the canonical name is kept and the other is excluded. Adding or averaging them would invent a number neither record reported.',
  },
  inconsistent_name: {
    label: 'Inconsistent name',
    decision: 'Service names are trimmed and lower-cased so differently-cased spellings count as one service.',
  },
  invalid_value: {
    label: 'Invalid value',
    decision:
      'An impossible value (such as a negative cost) is removed from that field only; the rest of the day is kept.',
  },
  missing_value: {
    label: 'Missing value',
    decision: 'Missing values stay empty. They are never replaced with 0, which would look like a real measurement.',
  },
  missing_observation: {
    label: 'Missing day',
    decision:
      'A day with no record is a gap: not imputed, not counted as zero usage, and charts don’t draw through it.',
  },
  out_of_order: {
    label: 'Out of order',
    decision: 'Records are sorted by date when loaded. No values change.',
  },
};

const ACTION: Record<IssueAction, string> = {
  excluded: 'Excluded',
  value_removed: 'Value removed',
  normalized: 'Normalized',
  left_missing: 'Left empty',
  sorted: 'Sorted',
};

export function IssueList({ issues }: { issues: DataQualityIssue[] }) {
  return (
    <ul className="divide-y rounded-lg border">
      {issues.map((issue) => (
        <li key={issue.id} className="space-y-1 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="text-foreground font-semibold">{KIND[issue.kind].label}</span>
            <span className="text-muted-foreground">→ {ACTION[issue.action]}</span>
            {issue.service && <span className="text-muted-foreground">{issue.service}</span>}
            {issue.date && <span className="text-muted-foreground">{formatDay(issue.date)}</span>}
            {issue.sourceRow && <span className="text-muted-foreground">source row {issue.sourceRow}</span>}
          </div>
          <p className="text-muted-foreground leading-relaxed">{issue.message}</p>
          {issue.source !== null && (
            <details className="text-xs">
              <summary className="text-foreground cursor-pointer font-medium">Show source record</summary>
              {/* Rendered as text by React, never as HTML. */}
              <pre className="bg-muted mt-1.5 overflow-x-auto rounded-md p-2 font-mono text-[11px] leading-relaxed">
                {JSON.stringify(issue.source, null, 2)}
              </pre>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export function DataQualityPanel({
  report,
  error,
  onRetry,
}: {
  report: DataQualityReport | undefined;
  error: string | null;
  onRetry: () => void;
}) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (!report) return <Skeleton className="h-64" />;

  const missingValues = report.issues.filter((i) => i.kind === 'missing_value').length;
  const stats = [
    ['Source records', report.sourceRecords],
    ['Used in metrics', report.validRecords],
    ['Excluded', report.excludedRecords],
    ['Values removed', report.valuesRemoved],
    ['Missing values', missingValues],
    ['Missing days', report.missingObservations],
  ] as const;
  const kindsPresent = [...new Set(report.issues.map((i) => i.kind))];

  return (
    <Card className="gap-0 p-5 shadow-xs">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([label, value]) => (
          <div key={label} className="bg-muted/50 rounded-lg p-3">
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="text-foreground mt-0.5 text-xl font-semibold tabular">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground mt-3 text-xs">
        The source file is never modified. Cleaning runs in memory when the API starts, and every change is listed
        below.
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="dq-decisions" className="lg:col-span-2">
          <h3 id="dq-decisions" className="text-sm font-semibold">
            Cleaning decisions
          </h3>
          <ul className="mt-2 space-y-2.5 text-sm">
            {kindsPresent.map((kind) => (
              <li key={kind}>
                <span className="text-foreground font-medium">{KIND[kind].label}. </span>
                <span className="text-muted-foreground">{KIND[kind].decision}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="dq-issues" className="lg:col-span-3">
          <h3 id="dq-issues" className="text-sm font-semibold">
            Every issue found ({report.issues.length})
          </h3>
          <div className="mt-2">
            {report.issues.length > 0 ? (
              <IssueList issues={report.issues} />
            ) : (
              <p className="text-muted-foreground text-sm">No issues found in the source data.</p>
            )}
          </div>
        </section>
      </div>
    </Card>
  );
}
