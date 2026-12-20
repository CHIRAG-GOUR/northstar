// Response shapes shared by the API (producer) and the dashboard (consumer).

/** One cleaned observation: one service on one day. */
export interface UsageRecord {
  date: string;
  /** Canonical service id: trimmed, lower-case. */
  service: string;
  region: string;
  requests: number;
  errors: number;
  /** null = not reported or invalid in the source. Never 0 as a stand-in. */
  p95_ms: number | null;
  /** null = not reported or invalid in the source. Never 0 as a stand-in. */
  cost_usd: number | null;
}

export type IssueKind =
  | 'invalid_record'
  | 'duplicate_record'
  | 'conflicting_record'
  | 'inconsistent_name'
  | 'invalid_value'
  | 'missing_value'
  | 'missing_observation'
  | 'out_of_order';

/** What cleaning did about an issue. */
export type IssueAction = 'excluded' | 'value_removed' | 'normalized' | 'left_missing' | 'sorted';

export interface DataQualityIssue {
  id: string;
  kind: IssueKind;
  action: IssueAction;
  service: string | null;
  date: string | null;
  /** 1-based position of the record in the source file, when the issue is about one record. */
  sourceRow: number | null;
  field: string | null;
  message: string;
  /** The untouched source record, when there is one. */
  source: unknown;
}

export interface Period {
  from: string;
  to: string;
  days: number;
}

export interface ServiceInfo {
  id: string;
  region: string;
  observedDays: number;
}

export interface Totals {
  requests: number;
  errors: number;
  /** errors / requests over the period (a weighted rate, not an average of daily rates). */
  errorRate: number | null;
  /** Sum of valid daily costs; days with no valid cost are left out, see costObservedServiceDays. */
  cost: number | null;
  costPer1kRequests: number | null;
  observedServiceDays: number;
  expectedServiceDays: number;
  costObservedServiceDays: number;
}

export interface Change {
  current: number | null;
  previous: number | null;
}

/** Last 7 days of the period vs the 7 days before them (same weekday mix in both). */
export interface Comparison {
  current: Period;
  previous: Period;
  requestsPerDay: Change;
  errorRate: Change;
  costPerDay: Change;
  /** Median of daily p95 values. Only for a single service: p95 cannot be combined across services. */
  medianP95: Change | null;
}

/** A day's value checked against the normal range built from the service's own recent history. */
export interface NormalRange {
  low: number;
  high: number;
  outside: boolean;
}

/** A run of 2+ consecutive days outside the normal range, for chart markers. */
export interface Onset {
  service: string;
  metric: AnomalyMetric;
  direction: 'up' | 'down';
  from: string;
  to: string;
}

export interface DailyPoint {
  date: string;
  /** Aggregates are null when a selected service did not report that day, so a partial sum never looks like a real dip. */
  requests: number | null;
  errors: number | null;
  errorRate: number | null;
  cost: number | null;
  /** Only when exactly one service is selected. */
  p95_ms: number | null;
  reported: number;
  expected: number;
  missing: string[];
  /** Only when exactly one service is selected. */
  normal?: Partial<Record<AnomalyMetric, NormalRange>>;
}

/** Metrics checked day by day against their own normal range. */
export type AnomalyMetric = 'requests' | 'errorRate' | 'p95_ms';

export type Severity = 'critical' | 'warning' | 'info';
export type ServiceStatus = 'investigate' | 'watch' | 'healthy';

export type InsightKind =
  | 'error_rate_increase'
  | 'latency_regression'
  | 'traffic_drop'
  | 'traffic_surge'
  | 'sustained_anomaly'
  | 'data_quality';

export interface Insight {
  id: string;
  kind: InsightKind;
  severity: Severity;
  service: string;
  title: string;
  /** What happened, with the numbers. */
  detail: string;
  /** The rule and calculation that produced it. */
  rule: string;
  /** Why it deserves attention. */
  why: string;
  /** First day the daily values left their normal range, when daily detection backs this insight up. */
  since?: string;
}

export interface ServiceRow {
  service: string;
  region: string;
  totals: Totals;
  requestsPerDay: number | null;
  /** Share of all requests in the current selection. */
  share: number | null;
  medianP95: number | null;
  comparison: Comparison | null;
  status: ServiceStatus;
  issueCount: number;
  /** First day of an ongoing alert-worthy change, from daily detection. */
  since: string | null;
  /** Daily requests for the sparkline; null where the service did not report. */
  trend: (number | null)[];
}

export interface Summary {
  period: Period;
  services: string[];
  totals: Totals;
  comparison: Comparison | null;
  daily: DailyPoint[];
  rows: ServiceRow[];
  insights: Insight[];
  onsets: Onset[];
}

export interface ServiceDetail {
  service: ServiceInfo;
  period: Period;
  totals: Totals;
  comparison: Comparison | null;
  daily: DailyPoint[];
  insights: Insight[];
  onsets: Onset[];
  issues: DataQualityIssue[];
}

export interface DataQualityReport {
  sourceRecords: number;
  validRecords: number;
  excludedRecords: number;
  valuesRemoved: number;
  missingObservations: number;
  coverage: Period;
  issues: DataQualityIssue[];
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}
