import {
  Activity,
  Database,
  ExternalLink,
  FileJson,
  Gauge,
  LayoutDashboard,
  ListChecks,
  Loader2,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
import type { DataQualityReport, ServiceInfo, Summary } from '@shared/types';
import { ErrorState, SectionHeading } from '@/components/common';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DataQualityPanel } from '@/features/DataQualityPanel';
import { FilterBar } from '@/features/FilterBar';
import { InsightsPanel } from '@/features/InsightsPanel';
import { KpiCards } from '@/features/KpiCards';
import { ServiceDetailSheet } from '@/features/ServiceDetailSheet';
import { ServiceTable } from '@/features/ServiceTable';
import { TrendChart } from '@/features/TrendChart';
import { toQuery, useApi, type Filters } from '@/lib/api';
import { formatRange } from '@/lib/format';

const NO_FILTERS: Filters = { service: null, from: null, to: null };

const NAV = [
  { href: '#overview', label: 'Overview', icon: LayoutDashboard },
  { href: '#trends', label: 'Trends & insights', icon: TrendingUp },
  { href: '#services', label: 'Services', icon: Gauge },
  { href: '#quality', label: 'Data quality', icon: ListChecks },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="bg-primary flex size-8 items-center justify-center rounded-lg">
        <Activity className="size-4.5 text-teal-300" aria-hidden />
      </div>
      <div className="leading-tight">
        <div className="text-foreground text-sm font-semibold">OpsPilot</div>
        <div className="text-muted-foreground text-xs">Service Intelligence</div>
      </div>
    </div>
  );
}

export default function App() {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState('');
  const [openService, setOpenService] = useState<string | null>(null);

  const query = toQuery(filters);
  const summary = useApi<Summary>(`/api/usage/summary${query}`);
  const services = useApi<ServiceInfo[]>('/api/services');
  const quality = useApi<DataQualityReport>('/api/data-quality');

  const coverage = quality.data?.coverage;
  const data = summary.data;
  const period = data?.period ?? coverage;
  const canReset = filters.service !== null || filters.from !== null || filters.to !== null || search !== '';
  const openRow = data?.rows.find((r) => r.service === openService);

  const update = (next: Partial<Filters>) => setFilters((f) => ({ ...f, ...next }));
  const reset = () => {
    setFilters(NO_FILTERS);
    setSearch('');
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
        <aside className="bg-card sticky top-0 hidden h-screen flex-col border-r p-5 lg:flex">
          <Logo />
          <nav aria-label="Sections" className="mt-8 space-y-0.5">
            {NAV.map(({ href, label, icon: Icon }) => (
              <a
                key={href}
                href={href}
                className="text-muted-foreground hover:bg-muted hover:text-foreground flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium"
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </a>
            ))}
          </nav>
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4">
                  <div className="lg:hidden">
                    <Logo />
                  </div>
                  <div>
                    <h1 className="text-foreground text-xl font-semibold tracking-tight">Service health</h1>
                    <p className="text-muted-foreground text-sm">
                      {period
                        ? `Reporting period ${formatRange(period.from, period.to)} · ${period.days} days`
                        : 'Loading…'}
                      {filters.service && ` · ${filters.service}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span aria-live="polite" className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    {summary.loading && data && (
                      <>
                        <Loader2 className="size-3.5 animate-spin" aria-hidden /> Updating…
                      </>
                    )}
                  </span>
                  <span className="text-muted-foreground text-xs">Demo data from a static file, not live</span>
                </div>
              </div>
              <FilterBar
                filters={filters}
                services={services.data ?? []}
                coverage={coverage}
                onChange={update}
                onReset={reset}
                canReset={canReset}
              />
            </div>
          </header>

          <main className="mx-auto max-w-[1400px] space-y-10 px-4 py-6 sm:px-6 lg:px-8">
            {summary.error && !summary.loading && <ErrorState message={summary.error} onRetry={summary.retry} />}

            <section aria-labelledby="overview" className="scroll-mt-48 space-y-4">
              <SectionHeading
                id="overview"
                title="Overview"
                description="Totals for the selected services and dates, with the latest week compared to the one before."
              />
              <KpiCards summary={data} coverageFrom={coverage?.from} />
            </section>

            <section aria-labelledby="trends" className="scroll-mt-48 space-y-4">
              <SectionHeading
                id="trends"
                title="Trends & insights"
                description="Daily values, and what changed in the latest week."
              />
              <div className="grid gap-4 xl:grid-cols-3">
                <div className="xl:col-span-2">
                  <TrendChart summary={data} />
                </div>
                <InsightsPanel summary={data} onOpenService={setOpenService} />
              </div>
            </section>

            <section aria-labelledby="services" className="scroll-mt-48 space-y-4">
              <SectionHeading
                id="services"
                title="Services"
                description="Which services carry the load, and how each is trending."
              />
              <ServiceTable summary={data} search={search} onSearch={setSearch} onOpenService={setOpenService} />
            </section>

            <section aria-labelledby="quality" className="scroll-mt-48 space-y-4">
              <SectionHeading
                id="quality"
                title="Data quality"
                description="What was wrong with the source data and what was done about it."
              />
              <DataQualityPanel report={quality.data} error={quality.error} onRetry={quality.retry} />
            </section>

            <footer className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-6 pb-4 text-xs">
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
            </footer>
          </main>
        </div>
      </div>

      <ServiceDetailSheet
        serviceId={openService}
        status={openRow?.status}
        from={filters.from}
        to={filters.to}
        onClose={() => setOpenService(null)}
        onFocus={(id) => {
          update({ service: id });
          setOpenService(null);
        }}
      />
    </TooltipProvider>
  );
}
