import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Info, OctagonAlert, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ServiceStatus, Severity } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

// Status colours never carry meaning alone: every status pairs an icon with a text label.
const STATUS = {
  investigate: { label: 'Investigate', icon: OctagonAlert, className: 'text-critical-text' },
  watch: { label: 'Watch', icon: AlertTriangle, className: 'text-warning-text' },
  healthy: { label: 'Healthy', icon: CheckCircle2, className: 'text-good-text' },
} as const;

const SEVERITY = {
  critical: { label: 'Critical', icon: OctagonAlert, className: 'text-critical-text' },
  warning: { label: 'Warning', icon: AlertTriangle, className: 'text-warning-text' },
  info: { label: 'Data note', icon: Info, className: 'text-muted-foreground' },
} as const;

export function StatusBadge({ status, size = 'sm' }: { status: ServiceStatus; size?: 'sm' | 'xs' }) {
  const { label, icon: Icon, className } = STATUS[status];
  return (
    <span
      className={cn('inline-flex items-center gap-1 font-medium', size === 'xs' ? 'text-xs' : 'text-sm', className)}
    >
      <Icon className={size === 'xs' ? 'size-3' : 'size-3.5'} aria-hidden />
      {label}
    </span>
  );
}

export function SeverityLabel({ severity }: { severity: Severity }) {
  const { label, icon: Icon, className } = SEVERITY[severity];
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold', className)}>
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}

/**
 * A change with an arrow. `upIsBad` colours the direction that hurts; neutral metrics (traffic, spend)
 * stay in ink colours because more traffic is not inherently good or bad.
 */
export function Delta({ value, text, upIsBad }: { value: number | null; text: string; upIsBad?: boolean }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const up = value > 0;
  const flat = Math.abs(value) < 1e-9;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const tone =
    upIsBad === undefined || flat ? 'text-foreground' : up === upIsBad ? 'text-critical-text' : 'text-good-text';
  return (
    <span className={cn('inline-flex items-center gap-0.5 font-medium tabular', tone)}>
      {!flat && <Icon className="size-3.5" aria-hidden />}
      {text}
    </span>
  );
}

export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex rounded-full outline-none focus-visible:ring-2"
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-left leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('bg-muted animate-pulse rounded-md', className)} />;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-lg border border-critical/30 bg-critical/5 p-4 text-sm"
    >
      <p className="text-critical-text font-medium">Couldn’t load this section. {message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RotateCw aria-hidden /> Try again
      </Button>
    </div>
  );
}

export function SectionHeading({
  id,
  title,
  description,
  action,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id={id} className="text-foreground text-base font-semibold">
          {title}
        </h2>
        {description && <p className="text-muted-foreground mt-0.5 text-sm">{description}</p>}
      </div>
      {action}
    </div>
  );
}
