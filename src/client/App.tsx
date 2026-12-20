import {
  ArrowRight,
  Compass,
  Database,
  ExternalLink,
  FileJson,
  LayoutDashboard,
  ListChecks,
  Loader2,
  ScanSearch,
  TrendingUp,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { DataQualityReport, ServiceInfo, Summary } from '@shared/types';
import { Logo } from '@/components/brand';
import { ErrorState, SectionHeading, Skeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DataQualityPanel } from '@/features/DataQualityPanel';
import { FilterBar } from '@/features/FilterBar';
import { InsightsPage } from '@/features/InsightsPage';
import { InsightsPanel } from '@/features/InsightsPanel';
import { KpiCards } from '@/features/KpiCards';
import { ServiceTable } from '@/features/ServiceTable';
import { Tour, tourSeen } from '@/features/Tour';
import { toQuery, useApi, type Filters } from '@/lib/api';
import { formatRange } from '@/lib/format';
import { gsap, prefersMotion, useGSAP } from '@/lib/motion';
import { PATHS, useRoute, type Page } from '@/lib/router';
import { readViewState, writeViewState } from '@/lib/url';
import { cn } from '@/lib/utils';

// Recharts only loads with the chart and the explorer, so the KPIs and table paint first.
const TrendChart = lazy(() => import('@/features/TrendChart').then((m) => ({ default: m.TrendChart })));
const ServiceExplorer = lazy(() => import('@/features/ServiceExplorer').then((m) => ({ default: m.ServiceExplorer })));

const NO_FILTERS: Filters = { service: null, from: null, to: null };

const PAGES: { page: Page; label: string; icon: typeof LayoutDashboard; description: string }[] = [
  {
    page: 'overview',
    label: 'Overview',
    icon: LayoutDashboard,
    description: 'Where things stand across your services, and what needs a look first.',
  },
  {
    page: 'services',
    label: 'Service Explorer',
    icon: ScanSearch,
    description: 'Investigate one service: its daily history, last week against the week before, and what changed.',
  },
  {
    page: 'insights',
    label: 'Insights',
    icon: TrendingUp,
    description: 'Patterns found in the records by fixed rules, with the comparison behind each one.',
  },
  {
    page: 'quality',
    label: 'Data Quality',
    icon: ListChecks,
    description: 'What was wrong with the source file, and how each problem was handled.',
  },
];

export default function App() {
  const [route, navigate] = useRoute();
  const [initial] = useState(() => readViewState(window.location.search));
  const [filters, setFilters] = useState<Filters>(initial.filters);
  const [search, setSearch] = useState(initial.q);
  // First-time visitors get the tour on the overview, once the page has data to point at.
  const [tour, setTour] = useState<'auto' | 'open' | 'closed'>(() => (tourSeen() ? 'closed' : 'auto'));
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  // The address bar always holds the current filters, so a link reproduces the view.
  const viewQuery = writeViewState({ filters, q: search });
  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${viewQuery}${window.location.hash}`);
  }, [viewQuery]);

  useGSAP(
    () => {
      if (prefersMotion()) gsap.from('[data-intro]', { y: -6, autoAlpha: 0, duration: 0.5, stagger: 0.05 });
    },
    { scope: rootRef },
  );
  // Each page's blocks rise in when the page opens.
  useGSAP(
    () => {
      if (prefersMotion()) gsap.from('[data-page] > *', { y: 12, autoAlpha: 0, duration: 0.45, stagger: 0.06 });
    },
    { scope: mainRef, dependencies: [route.page] },
  );

  const query = toQuery(filters);
  const summary = useApi<Summary>(`/api/usage/summary${query}`);
  const services = useApi<ServiceInfo[]>('/api/services');
  const quality = useApi<DataQualityReport>('/api/data-quality');

  const coverage = quality.data?.coverage;
  const data = summary.data;
  const period = data?.period ?? coverage;
  const current = PAGES.find((p) => p.page === route.page)!;
  const canReset = filters.service !== null || filters.from !== null || filters.to !== null || search !== '';
  const showTour =
    tour === 'open' ||
    (tour === 'auto' && route.page === 'overview' && data !== undefined && quality.data !== undefined);

  const update = (next: Partial<Filters>) => setFilters((f) => ({ ...f, ...next }));
  const reset = () => {
    setFilters(NO_FILTERS);
    setSearch('');
  };
  const openService = (id: string) => navigate(`${PATHS.services}/${encodeURIComponent(id)}`);

  /** A real link (works in a new tab, keeps the filters), handled in-page for a plain click. */
  const pageLink = (path: string) => ({
    href: `${path}${viewQuery}`,
    onClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(path);
    },
  });

  const nav = (className: string) => (
    <nav aria-label="Pages" data-tour="nav" className={className}>
      {PAGES.map(({ page, label, icon: Icon }) => (
        <a
          key={page}
          {...pageLink(PATHS[page])}
          aria-current={route.page === page ? 'page' : undefined}
          className={cn(
            'text-muted-foreground hover:bg-muted hover:text-foreground relative flex shrink-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors',
            'aria-[current=page]:bg-muted aria-[current=page]:text-foreground',
            'before:bg-brand before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:opacity-0 before:transition-opacity aria-[current=page]:before:opacity-100',
          )}
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </a>
      ))}
    </nav>
  );

  let body: ReactNode;
  if (route.page === 'services') {
    body = (
      <Suspense fallback={<Skeleton className="h-[520px]" />}>
        <ServiceExplorer
          serviceId={route.id}
          from={filters.from}
          to={filters.to}
          onSelect={openService}
          onFocus={(id) => {
            update({ service: id });
            navigate(PATHS.overview);
          }}
        />
      </Suspense>
    );
  } else if (route.page === 'insights') {
    body = <InsightsPage summary={data} onOpenService={openService} />;
  } else if (route.page === 'quality') {
    body = <DataQualityPanel report={quality.data} error={quality.error} onRetry={quality.retry} />;
  } else {
    body = (
      <>
        <section aria-labelledby="at-a-glance" className="space-y-4">
          <SectionHeading
            id="at-a-glance"
            title="At a glance"
            description="Totals for the selected services and dates, with the latest week compared to the one before."
          />
          <div data-tour="kpis">
            <KpiCards summary={data} coverageFrom={coverage?.from} />
          </div>
        </section>

        <section aria-labelledby="trend" className="space-y-4">
          <SectionHeading
            id="trend"
            title="Trend and attention"
            description="Daily values, and what changed in the latest week."
            action={
              <a
                {...pageLink(PATHS.insights)}
                className="text-foreground hover:text-brand inline-flex items-center gap-1 text-sm font-medium"
              >
                All insights <ArrowRight className="size-3.5" aria-hidden />
              </a>
            }
          />
          <div className="grid gap-4 xl:grid-cols-3">
            <div data-tour="chart" className="self-start xl:col-span-2">
              <Suspense fallback={<Skeleton className="h-[380px]" />}>
                <TrendChart summary={data} />
              </Suspense>
            </div>
            <div data-tour="insights" className="self-start">
              <InsightsPanel summary={data} onOpenService={openService} />
            </div>
          </div>
        </section>

        <section aria-labelledby="by-service" className="space-y-4">
          <SectionHeading
            id="by-service"
            title="By service"
            description="Which services carry the load, and how each is trending. Select one to explore it."
          />
          <div data-tour="table">
            <ServiceTable summary={data} search={search} onSearch={setSearch} onOpenService={openService} />
          </div>
        </section>
      </>
    );
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div ref={rootRef} className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
        <aside className="bg-card sticky top-0 hidden h-screen flex-col border-r p-5 lg:flex">
          <a {...pageLink(PATHS.overview)} aria-label="NorthStar overview" className="rounded-md">
            <Logo />
          </a>
          {nav('mt-8 space-y-0.5')}
          <div className="bg-muted/60 mt-auto rounded-lg p-3 text-xs">
            <div className="text-foreground flex items-center gap-1.5 font-medium">
              <Database className="size-3.5" aria-hidden /> Dataset
            </div>
            <dl className="text-muted-foreground mt-2 space-y-1">
              <div className="flex justify-between gap-2">
                <dt>File</dt>
                <dd className="text-foreground font-mono text-[11px]">service-usage.json</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Records</dt>
                <dd className="text-foreground">{quality.data?.sourceRecords ?? '…'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Services</dt>
                <dd className="text-foreground">{services.data?.length ?? '…'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Coverage</dt>
                <dd className="text-foreground">{coverage ? formatRange(coverage.from, coverage.to) : '…'}</dd>
              </div>
            </dl>
            <p className="text-muted-foreground mt-2 border-t pt-2">Read-only demo data. Not live.</p>
          </div>
        </aside>

        <div className="min-w-0">
          <header className="bg-background/90 top-0 z-20 border-b backdrop-blur lg:sticky">
            <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
              <div className="flex items-center justify-between gap-3 lg:hidden">
                <Logo />
              </div>
              {nav('-mx-1 flex gap-1 overflow-x-auto pb-1 lg:hidden')}
              <div data-intro className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-foreground text-xl font-semibold tracking-tight">{current.label}</h1>
                  <p className="text-muted-foreground text-sm">
                    {route.page === 'overview'
                      ? period
                        ? `Reporting period ${formatRange(period.from, period.to)} · ${period.days} days${filters.service ? ` · ${filters.service}` : ''}`
                        : 'Loading…'
                      : current.description}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span aria-live="polite" className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    {summary.loading && data && (
                      <>
                        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Updating…
                      </>
                    )}
                  </span>
                  <span className="text-muted-foreground hidden text-xs sm:inline">
                    Demo data from a static file, not live
                  </span>
                  <Button
                    data-tour="tour-button"
                    variant="outline"
                    size="sm"
                    className="bg-card"
                    onClick={() => {
                      navigate(PATHS.overview);
                      setTour('open');
                    }}
                  >
                    <Compass aria-hidden /> Tour
                  </Button>
                </div>
              </div>
              {route.page !== 'quality' && (
                <div data-intro>
                  <FilterBar
                    filters={filters}
                    services={services.data ?? []}
                    coverage={coverage}
                    onChange={update}
                    onReset={reset}
                    canReset={canReset}
                    showService={route.page !== 'services'}
                  />
                </div>
              )}
            </div>
          </header>

          <main ref={mainRef} className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
            {summary.error && !summary.loading && route.page !== 'quality' && (
              <div className="mb-6">
                <ErrorState message={summary.error} onRetry={summary.retry} />
              </div>
            )}

            <div key={route.page} data-page className="space-y-10">
              {body}
            </div>

            <footer className="text-muted-foreground mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-6 pb-4 text-xs">
              <span className="text-foreground flex items-center gap-1.5 font-medium">
                <FileJson className="size-3.5" aria-hidden /> This view in the API:
              </span>
              {[`/api/usage/summary${query}`, `/api/insights${query}`, `/api/usage${query}`, '/api/data-quality'].map(
                (href) => (
                  <a
                    key={href}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-foreground inline-flex items-center gap-1 font-mono underline-offset-4 hover:underline"
                  >
                    {href}
                    <ExternalLink className="size-3" aria-hidden />
                  </a>
                ),
              )}
              <span className="ml-auto">NorthStar · Find direction in your data.</span>
            </footer>
          </main>
        </div>
      </div>

      {showTour && <Tour onClose={() => setTour('closed')} />}
    </TooltipProvider>
  );
}
