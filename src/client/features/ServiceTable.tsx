import { ArrowDown, ArrowUp, ArrowUpDown, Search, TriangleAlert, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ServiceRow, ServiceStatus, Summary } from '@shared/types';
import { Delta, Skeleton, StatusBadge } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { fmt, formatDay, relativeChange, signed } from '@/lib/format';
import { Flip, gsap, prefersMotion, useGSAP } from '@/lib/motion';

type SortKey = 'service' | 'status' | 'requests' | 'change' | 'errorRate' | 'p95' | 'cost';

const statusRank: Record<ServiceStatus, number> = { investigate: 0, watch: 1, healthy: 2 };
const requestChange = (r: ServiceRow) =>
  r.comparison && relativeChange(r.comparison.requestsPerDay.current, r.comparison.requestsPerDay.previous);

// null sorts last in either direction: a missing value is not "smallest".
const SORT_VALUE: Record<SortKey, (r: ServiceRow) => string | number | null> = {
  service: (r) => r.service,
  status: (r) => statusRank[r.status],
  requests: (r) => r.totals.requests,
  change: requestChange,
  errorRate: (r) => r.totals.errorRate,
  p95: (r) => r.medianP95,
  cost: (r) => r.totals.cost,
};

/** Small week-over-week line under a cell; red only when the metric got worse. */
function WeekChange({ row, metric }: { row: ServiceRow; metric: 'errorRate' | 'medianP95' }) {
  const change = row.comparison?.[metric];
  if (!change || change.current === null || change.previous === null) return null;
  const value =
    metric === 'errorRate' ? change.current - change.previous : relativeChange(change.current, change.previous);
  if (value === null) return null;
  return (
    <div className="text-xs">
      <Delta {...(metric === 'errorRate' ? signed(value, ' pp', 2) : signed(value, '%', 0))} upIsBad />
    </div>
  );
}

/** 30-day requests line; breaks at days the service did not report. */
function Sparkline({ values }: { values: (number | null)[] }) {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < 2) return null;
  const [w, h] = [88, 24];
  const min = Math.min(...present);
  const range = Math.max(...present) - min || 1;
  const segments: string[] = [];
  let current: string[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length) segments.push(current.join(' '));
      current = [];
      return;
    }
    current.push(`${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / range) * (h - 4)).toFixed(1)}`);
  });
  if (current.length) segments.push(current.join(' '));
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="overflow-visible">
      {segments.map((points) => (
        <polyline
          key={points}
          data-spark
          points={points}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
}: {
  label: string;
  sortKey: SortKey;
  sort: { key: SortKey; desc: boolean };
  onSort: (key: SortKey) => void;
  align?: 'left' | 'right';
}) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.desc ? ArrowDown : ArrowUp;
  return (
    <TableHead
      aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
      className={align === 'right' ? 'text-right' : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="hover:text-foreground focus-visible:ring-ring/50 inline-flex items-center gap-1 rounded outline-none focus-visible:ring-2"
      >
        {label}
        <Icon className={active ? 'size-3.5' : 'size-3.5 opacity-40'} aria-hidden />
      </button>
    </TableHead>
  );
}

export function ServiceTable({
  summary,
  search,
  onSearch,
  onOpenService,
}: {
  summary: Summary | undefined;
  search: string;
  onSearch: (value: string) => void;
  onOpenService: (id: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'status', desc: false });
  const tableRef = useRef<HTMLDivElement>(null);
  const flipState = useRef<Flip.FlipState | null>(null);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matches = (summary?.rows ?? []).filter(
      (r) => !needle || r.service.includes(needle) || r.region.toLowerCase().includes(needle),
    );
    const value = SORT_VALUE[sort.key];
    return [...matches].sort((a, b) => {
      const [va, vb] = [value(a), value(b)];
      if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
      const order = va < vb ? -1 : va > vb ? 1 : 0;
      // Ties (e.g. same status) fall back to the busiest service first.
      return (sort.desc ? -order : order) || b.totals.requests - a.totals.requests;
    });
  }, [summary, search, sort]);

  const onSort = (key: SortKey) => {
    // Record where each row is now, so the re-sorted rows glide to their new places.
    if (prefersMotion() && tableRef.current)
      flipState.current = Flip.getState(tableRef.current.querySelectorAll('tr[data-row]'));
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'service' && key !== 'status' }));
  };

  useLayoutEffect(() => {
    if (!flipState.current) return;
    Flip.from(flipState.current, { duration: 0.45, ease: 'power2.inOut' });
    flipState.current = null;
  }, [sort]);

  // New data: share bars grow from zero and sparklines draw left to right.
  useGSAP(
    () => {
      if (!summary || !prefersMotion()) return;
      gsap.from('[data-bar]', { scaleX: 0, transformOrigin: 'left center', duration: 0.6, stagger: 0.03 });
      gsap.utils.toArray<SVGPolylineElement>('[data-spark]').forEach((line) => {
        const length = line.getTotalLength();
        gsap.fromTo(
          line,
          { strokeDasharray: length, strokeDashoffset: length },
          { strokeDashoffset: 0, duration: 0.9, clearProps: 'strokeDasharray,strokeDashoffset' },
        );
      });
    },
    { scope: tableRef, dependencies: [summary] },
  );

  return (
    <Card ref={tableRef} className="gap-0 py-0 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-muted-foreground text-sm">
          Select a service for its history, week-over-week comparison and data notes.
        </p>
        <div className="relative w-full sm:w-64">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            name="service-search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search services or regions"
            aria-label="Search services or regions"
            className="pl-8"
          />
        </div>
      </div>
      {!summary ? (
        <div className="space-y-2 p-4 pt-0">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 border-t p-8 text-sm">
          No services match “{search}”.
          <Button variant="outline" size="sm" onClick={() => onSearch('')}>
            <X aria-hidden /> Clear search
          </Button>
        </div>
      ) : (
        <Table className="tabular">
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <SortHeader label="Service" sortKey="service" sort={sort} onSort={onSort} />
              <SortHeader label="Status" sortKey="status" sort={sort} onSort={onSort} />
              <SortHeader label="Requests" sortKey="requests" sort={sort} onSort={onSort} align="right" />
              <TableHead>Share</TableHead>
              <TableHead>30-day trend</TableHead>
              <SortHeader label="Req/day WoW" sortKey="change" sort={sort} onSort={onSort} align="right" />
              <SortHeader label="Error rate" sortKey="errorRate" sort={sort} onSort={onSort} align="right" />
              <SortHeader label="p95 (median)" sortKey="p95" sort={sort} onSort={onSort} align="right" />
              <SortHeader label="Cost" sortKey="cost" sort={sort} onSort={onSort} align="right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const change = requestChange(r);
              return (
                <TableRow
                  key={r.service}
                  data-row
                  data-flip-id={r.service}
                  className="cursor-pointer"
                  onClick={() => onOpenService(r.service)}
                >
                  <TableCell>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenService(r.service);
                      }}
                      className="text-foreground hover:text-brand focus-visible:ring-ring/50 rounded text-left font-medium outline-none focus-visible:ring-2"
                    >
                      {r.service}
                    </button>
                    <div className="text-muted-foreground flex items-center gap-1 text-xs">
                      {r.region}
                      {r.issueCount > 0 && (
                        <span
                          className="text-warning-text inline-flex items-center gap-0.5"
                          title="Has data quality notes"
                        >
                          <TriangleAlert className="size-3" aria-hidden />
                          {r.issueCount} data note{r.issueCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={r.status} />
                    {r.since && <div className="text-muted-foreground text-xs">since {formatDay(r.since)}</div>}
                  </TableCell>
                  <TableCell className="text-right">{fmt.compact(r.totals.requests)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="bg-muted h-1.5 w-16 overflow-hidden rounded-full" aria-hidden>
                        <div
                          data-bar
                          className="bg-chart-1 h-full rounded-full"
                          style={{ width: `${(r.share ?? 0) * 100}%` }}
                        />
                      </div>
                      <span className="text-muted-foreground w-11 text-xs">{fmt.rate(r.share, 1)}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Sparkline values={r.trend} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Delta {...signed(change, '%', 1)} />
                  </TableCell>
                  <TableCell className="text-right">
                    {fmt.rate(r.totals.errorRate)}
                    <WeekChange row={r} metric="errorRate" />
                  </TableCell>
                  <TableCell className="text-right">
                    {fmt.ms(r.medianP95)}
                    <WeekChange row={r} metric="medianP95" />
                  </TableCell>
                  <TableCell className="text-right">{fmt.usd(r.totals.cost)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
