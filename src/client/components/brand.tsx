import { cn } from '@/lib/utils';

// Small-size cut of the NorthStar symbol (public/favicon.svg). The detached north blade is the fixed point of reference.
const NORTH = 'M16 2.5 18.7 13.4 16 15 13.3 13.4Z';
const BASE = 'M3 18.4 13.1 16.1 16 17.6 18.9 16.1 29 18.4 18.9 20.7 16 30 13.1 20.7Z';

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('shrink-0', className)} aria-hidden>
      <path d={BASE} fill="var(--foreground)" />
      <path d={NORTH} fill="var(--brand)" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className="size-8" />
      <div className="leading-tight">
        <div className="text-foreground text-[15px] font-semibold tracking-tight">NorthStar</div>
        <div className="text-muted-foreground text-[9.5px] font-medium tracking-[0.08em] whitespace-nowrap uppercase">
          Operations Intelligence
        </div>
      </div>
    </div>
  );
}
