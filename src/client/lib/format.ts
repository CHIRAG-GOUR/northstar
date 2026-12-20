const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usdCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });

const DASH = '—';

export const fmt = {
  compact: (n: number | null) => (n === null ? DASH : compact.format(n)),
  whole: (n: number | null) => (n === null ? DASH : whole.format(n)),
  usd: (n: number | null) => (n === null ? DASH : usd.format(n)),
  usdCents: (n: number | null) => (n === null ? DASH : usdCents.format(n)),
  rate: (n: number | null, digits = 2) => (n === null ? DASH : `${(n * 100).toFixed(digits)}%`),
  ms: (n: number | null) => (n === null ? DASH : `${whole.format(n)} ms`),
};

export function formatDay(date: string, withWeekday = false): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withWeekday ? { weekday: 'short' } : {}),
    timeZone: 'UTC',
  });
}

export function formatRange(from: string, to: string): string {
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const year = to.slice(0, 4);
  return sameMonth
    ? `${formatDay(from)}–${Number(to.slice(8))}, ${year}`
    : `${formatDay(from)} – ${formatDay(to)}, ${year}`;
}

/**
 * A fractional change shown in percent ('%') or percentage points (' pp'). Rounds once and returns the
 * rounded value with the text, so the arrow and colour always agree with what is printed (no "-0.00").
 */
export function signed(
  change: number | null,
  unit: '%' | ' pp',
  digits: number,
): { value: number | null; text: string } {
  if (change === null) return { value: null, text: DASH };
  const value = Number((change * 100).toFixed(digits)) || 0;
  return { value, text: `${value > 0 ? '+' : ''}${value.toFixed(digits)}${unit}` };
}

/** Relative change (e.g. +0.12 for +12%), or null when it cannot be computed honestly. */
export function relativeChange(current: number | null, previous: number | null): number | null {
  return current !== null && previous !== null && previous > 0 ? current / previous - 1 : null;
}
