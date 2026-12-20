import { z } from 'zod';
import { isIsoDate } from '../shared/dates.js';
import type { CleanDataset } from './services/cleaning.js';
import type { Filter } from './services/metrics.js';
import { HttpError } from './middleware/errors.js';

const isoDate = z.string().refine(isIsoDate, 'Expected a real date in YYYY-MM-DD format');

const range = { from: isoDate.optional(), to: isoDate.optional() };
const isOrdered = (q: { from?: string | undefined; to?: string | undefined }) => !q.from || !q.to || q.from <= q.to;
const orderMessage = { message: '`from` must be on or before `to`', path: ['from'] };

export const periodQuerySchema = z.object(range).refine(isOrdered, orderMessage);

export const usageQuerySchema = z
  .object({ service: z.string().trim().toLowerCase().min(1).max(64).optional(), ...range })
  .refine(isOrdered, orderMessage);

/**
 * Turns validated query values into a concrete filter. Dates are clamped to the data's coverage
 * so a wider range just returns everything available; a range entirely outside it is an error.
 */
export function resolveFilter(
  data: CleanDataset,
  query: { service?: string | undefined; from?: string | undefined; to?: string | undefined },
): Filter {
  if (query.service !== undefined && !data.services.includes(query.service)) {
    throw new HttpError(400, 'unknown_service', `Unknown service "${query.service}".`, {
      validServices: data.services,
    });
  }
  const from = query.from && query.from > data.from ? query.from : data.from;
  const to = query.to && query.to < data.to ? query.to : data.to;
  if (from > to) {
    throw new HttpError(
      400,
      'range_outside_data',
      `The data covers ${data.from} to ${data.to}; the requested range has no days in it.`,
    );
  }
  return { services: query.service ? [query.service] : data.services, from, to };
}
