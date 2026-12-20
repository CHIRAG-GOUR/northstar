import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.js';
import type { Summary, UsageRecord } from '../../src/shared/types.js';

const app = createApp();

describe('API', () => {
  it('GET /api/health reports the dataset coverage', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.data).toEqual({
      status: 'ok',
      records: 239,
      coverage: { from: '2026-10-01', to: '2026-10-30', days: 30 },
    });
  });

  it('GET /api/usage filters by service and date range', async () => {
    const res = await request(app).get('/api/usage?service=Search&from=2026-10-10&to=2026-10-16').expect(200);
    const records = res.body.data as UsageRecord[];
    expect(records).toHaveLength(7);
    expect(records.every((r) => r.service === 'search' && r.date >= '2026-10-10' && r.date <= '2026-10-16')).toBe(true);
    expect(res.body.meta).toMatchObject({ from: '2026-10-10', to: '2026-10-16', count: 7, services: ['search'] });
  });

  it('summary totals agree with the raw records for the same filter', async () => {
    const query = '?from=2026-10-15&to=2026-10-30';
    const [usage, summary] = await Promise.all([
      request(app).get(`/api/usage${query}`).expect(200),
      request(app).get(`/api/usage/summary${query}`).expect(200),
    ]);
    const records = usage.body.data as UsageRecord[];
    const data = summary.body.data as Summary;
    expect(data.totals.requests).toBe(records.reduce((s, r) => s + r.requests, 0));
    expect(data.rows.reduce((s, r) => s + r.totals.requests, 0)).toBe(data.totals.requests);
    expect(data.rows.find((r) => r.service === 'search')?.status).toBe('investigate');
  });

  it('GET /api/services/:id returns detail with its insights and issues', async () => {
    const res = await request(app).get('/api/services/web-gateway').expect(200);
    expect(res.body.data.service).toMatchObject({ id: 'web-gateway', observedDays: 29 });
    expect(res.body.data.issues).toMatchObject([{ kind: 'missing_observation', date: '2026-10-19' }]);
  });

  it('GET /api/data-quality summarizes cleaning', async () => {
    const res = await request(app).get('/api/data-quality').expect(200);
    expect(res.body.data).toMatchObject({
      sourceRecords: 241,
      validRecords: 239,
      excludedRecords: 2,
      valuesRemoved: 1,
      missingObservations: 1,
    });
  });

  it.each([
    ['/api/usage?from=2026-02-30', 400, 'invalid_query'],
    ['/api/usage?from=2026-10-20&to=2026-10-01', 400, 'invalid_query'],
    ['/api/usage?service=unknown', 400, 'unknown_service'],
    ['/api/usage?from=2027-01-01', 400, 'range_outside_data'],
    ['/api/services/unknown', 404, 'service_not_found'],
    ['/api/does-not-exist', 404, 'not_found'],
  ])('GET %s → %i %s', async (url, status, code) => {
    const res = await request(app).get(url).expect(status);
    expect(res.body.error.code).toBe(code);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(typeof res.body.error.message).toBe('string');
  });

  it('returns a generic 500 without internal details when the data cannot load', async () => {
    const broken = createApp(() => {
      throw new Error('ENOENT: /secret/path/service-usage.json');
    });
    const original = console.error;
    console.error = () => {};
    const res = await request(broken).get('/api/health').expect(500);
    console.error = original;
    expect(res.body).toEqual({ error: { code: 'internal_error', message: 'Something went wrong on our side.' } });
  });
});
