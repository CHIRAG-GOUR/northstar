import type { ServiceRow, ServiceStatus, Summary, Totals } from '@shared/types';

const totals = (requests: number): Totals => ({
  requests,
  errors: requests / 100,
  errorRate: 0.01,
  cost: requests / 1000,
  costPer1kRequests: 1,
  observedServiceDays: 30,
  expectedServiceDays: 30,
  costObservedServiceDays: 30,
});

const row = (service: string, region: string, requests: number, status: ServiceStatus): ServiceRow => ({
  service,
  region,
  totals: totals(requests),
  requestsPerDay: requests / 30,
  share: null,
  medianP95: 100,
  comparison: null,
  status,
  issueCount: 0,
  since: status === 'healthy' ? null : '2026-10-21',
  trend: [1, 2, 3],
});

export function summary(): Summary {
  const rows = [
    row('auth-api', 'us-east-1', 3_000, 'healthy'),
    row('search', 'ap-southeast-1', 1_000, 'investigate'),
    row('ledger', 'eu-west-1', 2_000, 'watch'),
  ];
  return {
    period: { from: '2026-10-01', to: '2026-10-30', days: 30 },
    services: rows.map((r) => r.service),
    totals: totals(6_000),
    comparison: null,
    daily: [],
    rows,
    insights: [],
    onsets: [],
  };
}
