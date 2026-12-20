import { RotateCcw } from 'lucide-react';
import { addDays } from '@shared/dates';
import type { Period, ServiceInfo } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Filters } from '@/lib/api';
import { cn } from '@/lib/utils';

const ALL = 'all';

export function FilterBar({
  filters,
  services,
  coverage,
  onChange,
  onReset,
  canReset,
  showService = true,
}: {
  filters: Filters;
  services: ServiceInfo[];
  coverage: Period | undefined;
  onChange: (next: Partial<Filters>) => void;
  onReset: () => void;
  canReset: boolean;
  /** The Service Explorer picks its service itself. */
  showService?: boolean;
}) {
  const from = filters.from ?? coverage?.from ?? '';
  const to = filters.to ?? coverage?.to ?? '';
  const presets = coverage
    ? [
        { label: `All ${coverage.days} days`, from: null, to: null },
        { label: 'Last 14 days', from: addDays(coverage.to, -13), to: coverage.to },
        { label: 'Last 7 days', from: addDays(coverage.to, -6), to: coverage.to },
      ]
    : [];
  const isActive = (p: { from: string | null; to: string | null }) =>
    (p.from ?? coverage?.from) === from && (p.to ?? coverage?.to) === to;

  // Keep the range ordered: moving one end past the other drags the other end with it.
  const setFrom = (value: string) => {
    if (!value) return onChange({ from: null });
    onChange({ from: value, ...(to && value > to ? { to: value } : {}) });
  };
  const setTo = (value: string) => {
    if (!value) return onChange({ to: null });
    onChange({ to: value, ...(from && value < from ? { from: value } : {}) });
  };

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3" role="group" aria-label="Dashboard filters">
      {showService && (
        <label data-tour="service" className="flex flex-col gap-1 text-xs font-medium">
          <span className="text-muted-foreground">Service</span>
          <Select value={filters.service ?? ALL} onValueChange={(v) => onChange({ service: v === ALL ? null : v })}>
            <SelectTrigger className="w-48 bg-card" aria-label="Service">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All services ({services.length})</SelectItem>
              {services.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      )}

      <div data-tour="dates" className="flex items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium">
          <span className="text-muted-foreground">From</span>
          <Input
            type="date"
            name="from"
            className="w-38 bg-card"
            value={from}
            min={coverage?.from}
            max={coverage?.to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          <span className="text-muted-foreground">To</span>
          <Input
            type="date"
            name="to"
            className="w-38 bg-card"
            value={to}
            min={coverage?.from}
            max={coverage?.to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>

      <div data-tour="presets" className="flex flex-wrap gap-1.5" role="group" aria-label="Date presets">
        {presets.map((p) => (
          <Button
            key={p.label}
            size="sm"
            variant="outline"
            aria-pressed={isActive(p)}
            onClick={() => onChange({ from: p.from, to: p.to })}
            className={cn('bg-card', isActive(p) && 'border-brand bg-brand-soft text-foreground hover:bg-brand-soft')}
          >
            {p.label}
          </Button>
        ))}
      </div>

      <Button data-tour="reset" size="sm" variant="ghost" onClick={onReset} disabled={!canReset} className="ml-auto">
        <RotateCcw aria-hidden /> Reset filters
      </Button>
    </div>
  );
}
