import { addDays } from '../src/shared/dates.js';

export interface RawRow {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
}

export function row(overrides: Partial<RawRow> = {}): RawRow {
  return {
    date: '2026-10-01',
    service: 'alpha',
    region: 'eu-west-1',
    requests: 1000,
    errors: 10,
    p95_ms: 100,
    cost_usd: 5,
    ...overrides,
  };
}

/** `days` consecutive daily rows for one service, starting 2026-10-01; `make` customises each day. */
export function series(service: string, days: number, make: (day: number) => Partial<RawRow> = () => ({})): RawRow[] {
  return Array.from({ length: days }, (_, i) => row({ service, date: addDays('2026-10-01', i), ...make(i) }));
}
