import { isIsoDate } from '@shared/dates';
import type { Filters } from './api';

export interface ViewState {
  filters: Filters;
  /** Service table search text. */
  q: string;
  /** Service whose detail panel is open. */
  open: string | null;
}

const SERVICE_ID = /^[a-z0-9-]{1,64}$/;
const service = (v: string | null) => (v && SERVICE_ID.test(v) ? v : null);
const date = (v: string | null) => (v && isIsoDate(v) ? v : null);

/** Reads a shared link. Malformed values are dropped; the API still checks the rest (unknown service, range). */
export function readViewState(search: string): ViewState {
  const p = new URLSearchParams(search);
  return {
    filters: { service: service(p.get('service')), from: date(p.get('from')), to: date(p.get('to')) },
    q: (p.get('q') ?? '').slice(0, 64),
    open: service(p.get('open')),
  };
}

export function writeViewState({ filters, q, open }: ViewState): string {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, q: q.trim(), open })) if (value) p.set(key, value);
  const query = p.toString();
  return query ? `?${query}` : '';
}
