import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDays, sustainedRuns } from '../../src/server/services/anomalies.js';
import { cleanDataset } from '../../src/server/services/cleaning.js';
import { getInsights } from '../../src/server/services/dashboard.js';
import { addDays } from '../../src/shared/dates.js';
import { series } from '../fixtures.js';

// Small deterministic wobble so the history has a realistic, non-zero spread.
const wobble = (day: number) => ((day * 7) % 5) - 2;
const flagged = (checks: ReturnType<typeof checkDays>, metric: string) =>
  checks.filter((c) => c.metric === metric && c.anomalous).map((c) => c.date);

describe('checkDays', () => {
  it('flags nothing in a stable series', () => {
    const { records } = cleanDataset(series('alpha', 30, (d) => ({ p95_ms: 100 + wobble(d) })));
    expect(flagged(checkDays(records, 'alpha'), 'p95_ms')).toEqual([]);
  });

  it('flags a step change from its first day, and keeps flagging it while it lasts', () => {
    const { records } = cleanDataset(series('alpha', 30, (d) => ({ p95_ms: (d >= 20 ? 200 : 100) + wobble(d) })));
    const days = flagged(checkDays(records, 'alpha'), 'p95_ms');
    // Flagged days stay out of later baselines, so the incident never becomes "normal".
    expect(days).toEqual(Array.from({ length: 10 }, (_, i) => addDays('2026-10-21', i)));
  });

  it('compares weekdays with weekdays for requests, so a normal weekend is not an anomaly', () => {
    // 2026-10-03 is a Saturday; weekends carry about 40% less traffic, as in the real data.
    const weekend = (d: number) => [2, 3].includes(d % 7);
    const { records } = cleanDataset(
      series('alpha', 30, (d) => ({ requests: (weekend(d) ? 600 : 1_000) + wobble(d) * 5, errors: 5 })),
    );
    expect(flagged(checkDays(records, 'alpha'), 'requests')).toEqual([]);
  });

  it('waits for enough history before judging a day', () => {
    const { records } = cleanDataset(series('alpha', 7, (d) => ({ p95_ms: d === 6 ? 900 : 100 + wobble(d) })));
    expect(checkDays(records, 'alpha').filter((c) => c.metric === 'p95_ms')).toEqual([]);
  });
});

describe('sustainedRuns', () => {
  it('ignores a one-day spike but keeps a run of two or more days', () => {
    const { records } = cleanDataset(
      series('alpha', 30, (d) => ({ p95_ms: (d === 15 ? 400 : d >= 25 ? 300 : 100) + wobble(d) })),
    );
    expect(sustainedRuns(checkDays(records, 'alpha'))).toMatchObject([
      { metric: 'p95_ms', direction: 'up', from: '2026-10-26', to: '2026-10-30' },
    ]);
  });
});

describe('daily detection on the supplied dataset', () => {
  const data = cleanDataset(JSON.parse(readFileSync('service-usage.json', 'utf8')));
  const all = (to: string) => ({ services: data.services, from: data.from, to });

  it('finds sustained runs only for search, both starting Oct 21', () => {
    const runs = data.services.flatMap((s) => sustainedRuns(checkDays(data.records, s)).map((r) => ({ s, ...r })));
    expect(runs.map((r) => [r.s, r.metric, r.direction, r.from, r.to])).toEqual([
      ['search', 'errorRate', 'up', '2026-10-21', '2026-10-30'],
      ['search', 'p95_ms', 'up', '2026-10-21', '2026-10-30'],
    ]);
  });

  it('warns about search on Oct 22, before the week-over-week rules can fire', () => {
    const alerts = getInsights(data, all('2026-10-22')).filter((i) => i.severity !== 'info');
    expect(alerts.map((i) => [i.service, i.kind, i.severity, i.since])).toEqual([
      ['search', 'sustained_anomaly', 'warning', '2026-10-21'],
      ['search', 'sustained_anomaly', 'warning', '2026-10-21'],
    ]);
  });

  it('adds the start date to the week-over-week alerts instead of duplicating them', () => {
    const alerts = getInsights(data, all('2026-10-30')).filter((i) => i.severity !== 'info');
    expect(alerts.map((i) => [i.kind, i.since])).toEqual([
      ['error_rate_increase', '2026-10-21'],
      ['latency_regression', '2026-10-21'],
    ]);
  });

  it('raises nothing before the change began', () => {
    expect(getInsights(data, all('2026-10-20')).filter((i) => i.severity !== 'info')).toEqual([]);
  });
});
