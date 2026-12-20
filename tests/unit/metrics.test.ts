import { describe, expect, it } from 'vitest';
import { cleanDataset } from '../../src/server/services/cleaning.js';
import {
  compare,
  comparisonWindows,
  computeTotals,
  dailySeries,
  filterRecords,
  median,
} from '../../src/server/services/metrics.js';
import { row, series } from '../fixtures.js';

describe('filterRecords', () => {
  const { records } = cleanDataset([...series('alpha', 5), ...series('beta', 5)]);

  it('filters by service', () => {
    const out = filterRecords(records, { services: ['beta'], from: '2026-10-01', to: '2026-10-05' });
    expect(out).toHaveLength(5);
    expect(out.every((r) => r.service === 'beta')).toBe(true);
  });

  it('filters by an inclusive date range', () => {
    const out = filterRecords(records, { services: ['alpha', 'beta'], from: '2026-10-02', to: '2026-10-03' });
    expect(out.map((r) => r.date)).toEqual(['2026-10-02', '2026-10-02', '2026-10-03', '2026-10-03']);
  });
});

describe('computeTotals', () => {
  it('weights the error rate by requests instead of averaging daily rates', () => {
    const { records } = cleanDataset([
      row({ date: '2026-10-01', requests: 1_000, errors: 100 }), // 10%
      row({ date: '2026-10-02', requests: 9_000, errors: 0 }), // 0%
    ]);
    const totals = computeTotals(records, { services: ['alpha'], from: '2026-10-01', to: '2026-10-02' });
    expect(totals.errorRate).toBeCloseTo(0.01); // 100 / 10,000, not the 5% mean of daily rates
  });

  it('leaves days without a valid cost out of cost, and says so', () => {
    const { records } = cleanDataset([
      row({ date: '2026-10-01', cost_usd: 10.1 }),
      row({ date: '2026-10-02', cost_usd: -50 }),
      row({ date: '2026-10-03', cost_usd: 20.2 }),
    ]);
    const totals = computeTotals(records, { services: ['alpha'], from: '2026-10-01', to: '2026-10-03' });
    expect(totals.cost).toBe(30.3);
    expect(totals.costObservedServiceDays).toBe(2);
    expect(totals.requests).toBe(3_000); // the negative-cost day still counts for usage
  });
});

describe('dailySeries', () => {
  const rows = [...series('alpha', 3), ...series('beta', 3).filter((r) => r.date !== '2026-10-02')];
  const { records } = cleanDataset(rows);
  const filter = { services: ['alpha', 'beta'], from: '2026-10-01', to: '2026-10-03' };

  it('leaves an incomplete day empty rather than plotting a partial total', () => {
    const day = dailySeries(records, filter)[1];
    expect(day).toMatchObject({ date: '2026-10-02', requests: null, reported: 1, expected: 2, missing: ['beta'] });
  });

  it('sums complete days across services', () => {
    expect(dailySeries(records, filter)[0]?.requests).toBe(2_000);
  });

  it('only reports p95 for a single service, since p95 cannot be added up', () => {
    expect(dailySeries(records, filter)[0]?.p95_ms).toBeNull();
    expect(dailySeries(records, { ...filter, services: ['alpha'] })[0]?.p95_ms).toBe(100);
  });
});

describe('week-over-week comparison', () => {
  it('needs 14 days of history before the end date', () => {
    expect(comparisonWindows('2026-10-13', '2026-10-01')).toBeNull();
    expect(comparisonWindows('2026-10-14', '2026-10-01')).toEqual({
      current: { from: '2026-10-08', to: '2026-10-14', days: 7 },
      previous: { from: '2026-10-01', to: '2026-10-07', days: 7 },
    });
  });

  it('averages over observed days so a missing day is not a drop in traffic', () => {
    const rows = series('alpha', 14).filter((r) => r.date !== '2026-10-10');
    const { records } = cleanDataset(rows);
    const result = compare(records, ['alpha'], comparisonWindows('2026-10-14', '2026-10-01')!);
    expect(result.requestsPerDay).toEqual({ current: 1_000, previous: 1_000 });
  });
});

describe('median', () => {
  it('handles odd, even and empty inputs', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
