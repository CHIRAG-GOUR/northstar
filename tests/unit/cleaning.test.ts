import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanDataset } from '../../src/server/services/cleaning.js';
import { row, series } from '../fixtures.js';

const kinds = (issues: { kind: string }[]) => issues.map((i) => i.kind);

describe('cleanDataset: the supplied service-usage.json', () => {
  const source = JSON.parse(readFileSync('service-usage.json', 'utf8')) as unknown[];
  const snapshot = structuredClone(source);
  const data = cleanDataset(source);

  it('does not mutate the source records', () => {
    expect(source).toEqual(snapshot);
  });

  it('keeps one record per service per day across 8 canonical services', () => {
    expect(data.sourceCount).toBe(241);
    expect(data.records).toHaveLength(239); // 8 services × 30 days, minus web-gateway's missing day
    expect(data.services).toEqual([
      'auth-api',
      'ledger',
      'media-resize',
      'notifications',
      'payments-api',
      'reports',
      'search',
      'web-gateway',
    ]);
    expect([data.from, data.to]).toEqual(['2026-10-01', '2026-10-30']);
  });

  it('finds exactly the issues present in the file', () => {
    expect(kinds(data.issues).sort()).toEqual(
      [
        'conflicting_record', // "Payments-API" on 10-19 clashes with payments-api
        'duplicate_record', // payments-api 10-12 appears twice
        'invalid_value', // search 10-09 negative cost
        'missing_observation', // web-gateway 10-19
        'missing_value', // auth-api 10-15 p95
        'missing_value', // media-resize 10-05 p95
        'out_of_order', // ledger 10-25 after a 10-26 row
      ].sort(),
    );
  });

  it('does not merge the re-cased "Payments-API" row into payments-api', () => {
    const payments = data.records.find((r) => r.service === 'payments-api' && r.date === '2026-10-19');
    // Source row 147, not the 588,035-request "Payments-API" row (which matches web-gateway's profile).
    expect(payments).toMatchObject({ requests: 95_398, errors: 445, p95_ms: 183, cost_usd: 96.98 });
  });

  it('removes the negative cost but keeps the rest of that day', () => {
    const day = data.records.find((r) => r.service === 'search' && r.date === '2026-10-09');
    expect(day).toMatchObject({ cost_usd: null, requests: 273_809, errors: 1_695, p95_ms: 248 });
  });

  it('points every field-level issue at its source row so it can be inspected', () => {
    const fieldIssues = data.issues.filter((i) => i.kind === 'missing_value' || i.kind === 'invalid_value');
    expect(fieldIssues.map((i) => [i.service, i.field, i.sourceRow])).toEqual([
      ['media-resize', 'p95_ms', 38],
      ['search', 'cost_usd', 67],
      ['auth-api', 'p95_ms', 114],
    ]);
    expect(fieldIssues.every((i) => i.source !== null)).toBe(true);
  });
});

describe('cleanDataset: edge cases', () => {
  it('drops an exact duplicate but keeps the original', () => {
    const data = cleanDataset([row(), row()]);
    expect(data.records).toHaveLength(1);
    expect(data.issues).toMatchObject([{ kind: 'duplicate_record', action: 'excluded', sourceRow: 2 }]);
  });

  it('normalizes service name case and whitespace when there is no clash', () => {
    const data = cleanDataset([row({ service: '  Alpha ' })]);
    expect(data.records[0]?.service).toBe('alpha');
    expect(kinds(data.issues)).toEqual(['inconsistent_name']);
  });

  it('keeps the canonical record when a re-cased name conflicts with it', () => {
    const data = cleanDataset([row({ service: 'ALPHA', requests: 9_999 }), row({ requests: 1_000 })]);
    expect(data.records).toHaveLength(1);
    expect(data.records[0]?.requests).toBe(1_000);
    expect(data.issues[0]).toMatchObject({ kind: 'conflicting_record', sourceRow: 1 });
  });

  it('keeps a legitimate zero as zero, and a null as missing', () => {
    const data = cleanDataset([row({ requests: 0, errors: 0, p95_ms: null })]);
    expect(data.records[0]).toMatchObject({ requests: 0, errors: 0, p95_ms: null });
    expect(data.issues).toMatchObject([{ kind: 'missing_value', field: 'p95_ms', action: 'left_missing' }]);
  });

  it('excludes records that fail validation, including impossible dates', () => {
    const data = cleanDataset([
      row({ date: '2026-02-30' }),
      row({ date: '2026-10-02', errors: 2_000 }), // more errors than requests
      row({ date: '2026-10-03', requests: -5 }),
      { date: '2026-10-04', service: 'alpha' },
      row({ date: '2026-10-05' }),
    ]);
    expect(data.records.map((r) => r.date)).toEqual(['2026-10-05']);
    expect(kinds(data.issues)).toEqual(['invalid_record', 'invalid_record', 'invalid_record', 'invalid_record']);
  });

  it('reports a missing day as a gap without inventing a record', () => {
    const rows = [...series('alpha', 3), ...series('beta', 3).filter((r) => r.date !== '2026-10-02')];
    const data = cleanDataset(rows);
    expect(data.records).toHaveLength(5);
    const gaps = data.issues.filter((i) => i.kind === 'missing_observation');
    expect(gaps).toMatchObject([{ service: 'beta', date: '2026-10-02', action: 'left_missing' }]);
  });

  it('rejects a source that is not an array', () => {
    expect(() => cleanDataset({ records: [] })).toThrow(/JSON array/);
  });
});
