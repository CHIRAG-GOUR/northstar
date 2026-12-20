import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getInsights } from '../../src/server/services/dashboard.js';
import { cleanDataset } from '../../src/server/services/cleaning.js';
import { comparisonWindows } from '../../src/server/services/metrics.js';
import { trendInsights } from '../../src/server/services/insights.js';
import { series } from '../fixtures.js';

const windows = comparisonWindows('2026-10-14', '2026-10-01')!;

describe('trendInsights', () => {
  it('stays quiet when nothing changed', () => {
    const { records } = cleanDataset(series('alpha', 14));
    expect(trendInsights(records, 'alpha', windows)).toEqual([]);
  });

  it('flags a doubled error rate as critical and explains the rule', () => {
    const { records } = cleanDataset(series('alpha', 14, (d) => ({ errors: d >= 7 ? 30 : 10 })));
    const [insight] = trendInsights(records, 'alpha', windows);
    expect(insight).toMatchObject({ kind: 'error_rate_increase', severity: 'critical', service: 'alpha' });
    expect(insight?.detail).toContain('3.00%');
    expect(insight?.rule).toContain('Σ errors ÷ Σ requests');
  });

  it('flags a moderate latency rise as a warning', () => {
    const { records } = cleanDataset(series('alpha', 14, (d) => ({ p95_ms: d >= 7 ? 130 : 100 })));
    expect(trendInsights(records, 'alpha', windows)).toMatchObject([
      { kind: 'latency_regression', severity: 'warning' },
    ]);
  });

  it('flags a traffic drop', () => {
    const { records } = cleanDataset(
      series('alpha', 14, (d) => ({ requests: d >= 7 ? 500 : 1_000, errors: d >= 7 ? 5 : 10 })),
    );
    expect(trendInsights(records, 'alpha', windows)).toMatchObject([{ kind: 'traffic_drop', severity: 'warning' }]);
  });

  it('refuses to judge a window with fewer than 5 observed days', () => {
    const rows = series('alpha', 14, (d) => ({ errors: d >= 7 ? 100 : 10 })).filter((_, d) => d < 7 || d > 10);
    const { records } = cleanDataset(rows);
    expect(trendInsights(records, 'alpha', windows)).toEqual([]);
  });
});

describe('insights on the supplied dataset', () => {
  const data = cleanDataset(JSON.parse(readFileSync('service-usage.json', 'utf8')));

  it('identifies search as the only deteriorating service', () => {
    const insights = getInsights(data, { services: data.services, from: data.from, to: data.to });
    const alerts = insights.filter((i) => i.severity !== 'info');
    expect(alerts.map((i) => [i.service, i.kind, i.severity])).toEqual([
      ['search', 'error_rate_increase', 'critical'],
      ['search', 'latency_regression', 'critical'],
    ]);
  });

  it('produces no trend insights when the period ends too early to compare', () => {
    const insights = getInsights(data, { services: data.services, from: data.from, to: '2026-10-10' });
    expect(insights.every((i) => i.kind === 'data_quality')).toBe(true);
  });
});
