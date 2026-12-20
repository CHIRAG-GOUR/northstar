import { z } from 'zod';
import { eachDay, isIsoDate } from '../../shared/dates.js';
import type { DataQualityIssue, UsageRecord } from '../../shared/types.js';

/**
 * Turns the raw source array into clean records plus a list of every issue found.
 * Deterministic and pure: the same input always gives the same output, and the input is never mutated.
 */

const rawRecordSchema = z
  .object({
    date: z.string().refine(isIsoDate, 'must be a real YYYY-MM-DD date'),
    service: z.string().trim().min(1),
    region: z.string().trim().min(1),
    requests: z.number().int().nonnegative(),
    errors: z.number().int().nonnegative(),
    // Field-level problems (null, negative) are handled below so one bad field doesn't discard a whole day.
    p95_ms: z.number().nullish(),
    cost_usd: z.number().nullish(),
  })
  .refine((r) => r.errors <= r.requests, { message: 'errors cannot exceed requests', path: ['errors'] });

export interface CleanDataset {
  records: UsageRecord[];
  issues: DataQualityIssue[];
  sourceCount: number;
  services: string[];
  from: string;
  to: string;
}

interface Candidate {
  record: UsageRecord;
  sourceRow: number;
  rawName: string;
  raw: unknown;
  fingerprint: string;
}

export function canonicalServiceId(name: string): string {
  return name.trim().toLowerCase();
}

export function cleanDataset(source: unknown): CleanDataset {
  if (!Array.isArray(source)) throw new Error('Dataset must be a JSON array of records');

  const issues: DataQualityIssue[] = [];
  const report = (issue: Omit<DataQualityIssue, 'id'>) =>
    issues.push({ id: `${issue.kind}-${issues.length + 1}`, ...issue });

  // 1. Validate each record and group by (date, canonical service).
  const groups = new Map<string, Candidate[]>();
  let latestDateSeen = '';
  source.forEach((raw: unknown, index) => {
    const sourceRow = index + 1;
    const parsed = rawRecordSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      report({
        kind: 'invalid_record',
        action: 'excluded',
        service: null,
        date: null,
        sourceRow,
        field: first?.path.join('.') || null,
        message: `Record failed validation (${first?.path.join('.') || 'record'}: ${first?.message ?? 'invalid'}). Excluded.`,
        source: raw,
      });
      return;
    }
    const r = parsed.data;
    const service = canonicalServiceId(r.service);

    if (r.date < latestDateSeen) {
      report({
        kind: 'out_of_order',
        action: 'sorted',
        service,
        date: r.date,
        sourceRow,
        field: 'date',
        message: `Record for ${r.date} appears after a ${latestDateSeen} record. Records are sorted by date on load; no values change.`,
        source: raw,
      });
    }
    if (r.date > latestDateSeen) latestDateSeen = r.date;

    const record: UsageRecord = {
      date: r.date,
      service,
      region: r.region,
      requests: r.requests,
      errors: r.errors,
      p95_ms: r.p95_ms ?? null,
      cost_usd: r.cost_usd ?? null,
    };
    const key = `${r.date}|${service}`;
    const fingerprint = JSON.stringify([
      r.service,
      r.region,
      r.requests,
      r.errors,
      r.p95_ms ?? null,
      r.cost_usd ?? null,
    ]);
    const group = groups.get(key) ?? [];
    group.push({ record, sourceRow, rawName: r.service, raw, fingerprint });
    groups.set(key, group);
  });

  // 2. One record per (date, service): drop exact duplicates, refuse to guess between conflicting ones.
  const kept: Candidate[] = [];
  for (const group of groups.values()) {
    const distinct: Candidate[] = [];
    for (const candidate of group) {
      const original = distinct.find((d) => d.fingerprint === candidate.fingerprint);
      if (original) {
        report({
          kind: 'duplicate_record',
          action: 'excluded',
          service: candidate.record.service,
          date: candidate.record.date,
          sourceRow: candidate.sourceRow,
          field: null,
          message: `Exact copy of source row ${original.sourceRow}. Counted once.`,
          source: candidate.raw,
        });
      } else {
        distinct.push(candidate);
      }
    }

    // Prefer a record whose name was already canonical; a re-cased name is the less trustworthy one.
    const winner = distinct.find((c) => c.rawName === c.record.service) ?? distinct[0];
    if (!winner) continue;
    kept.push(winner);
    for (const candidate of distinct) {
      if (candidate === winner) continue;
      const { service, date } = candidate.record;
      report({
        kind: 'conflicting_record',
        action: 'excluded',
        service,
        date,
        sourceRow: candidate.sourceRow,
        field: 'service',
        message:
          candidate.rawName !== service
            ? `Service name "${candidate.rawName}" normalizes to "${service}", which already has a different record for ${date} (source row ${winner.sourceRow}). The two cannot both be right, so this one is excluded rather than merged.`
            : `Second, different record for ${service} on ${date}. Kept source row ${winner.sourceRow}; excluded this one.`,
        source: candidate.raw,
      });
    }
    if (winner.rawName !== winner.record.service) {
      report({
        kind: 'inconsistent_name',
        action: 'normalized',
        service: winner.record.service,
        date: winner.record.date,
        sourceRow: winner.sourceRow,
        field: 'service',
        message: `Service name "${winner.rawName}" normalized to "${winner.record.service}".`,
        source: winner.raw,
      });
    }
  }

  // 3. Field-level checks on the records we keep.
  for (const { record, sourceRow, raw } of kept) {
    const ctx = { service: record.service, date: record.date, sourceRow, source: raw };
    if (record.p95_ms === null) {
      report({
        ...ctx,
        kind: 'missing_value',
        action: 'left_missing',
        field: 'p95_ms',
        message: `No p95 latency reported for ${record.service} on ${record.date}. Left empty, not treated as 0 ms.`,
      });
    } else if (record.p95_ms < 0) {
      report({
        ...ctx,
        kind: 'invalid_value',
        action: 'value_removed',
        field: 'p95_ms',
        message: `Negative p95 latency (${record.p95_ms} ms) removed; other fields kept.`,
      });
      record.p95_ms = null;
    }
    if (record.cost_usd === null) {
      report({
        ...ctx,
        kind: 'missing_value',
        action: 'left_missing',
        field: 'cost_usd',
        message: `No cost reported for ${record.service} on ${record.date}. Left empty, not treated as $0.`,
      });
    } else if (record.cost_usd < 0) {
      report({
        ...ctx,
        kind: 'invalid_value',
        action: 'value_removed',
        field: 'cost_usd',
        message: `Negative daily cost (${record.cost_usd} USD) is not a valid spend figure (a refund or credit would need its own field). Removed from cost totals; requests, errors and latency for the day are kept.`,
      });
      record.cost_usd = null;
    }
  }

  const records = kept.map((c) => c.record);
  records.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  const services = [...new Set(records.map((r) => r.service))].sort();
  const from = records[0]?.date ?? '';
  const to = records.at(-1)?.date ?? '';

  // 4. Expected days with no record at all: a gap, never imputed and never counted as zero usage.
  if (records.length > 0) {
    const present = new Set(records.map((r) => `${r.date}|${r.service}`));
    for (const service of services) {
      for (const date of eachDay(from, to)) {
        if (present.has(`${date}|${service}`)) continue;
        report({
          kind: 'missing_observation',
          action: 'left_missing',
          service,
          date,
          sourceRow: null,
          field: null,
          message: `No record for ${service} on ${date}. Shown as a gap; not filled in and not counted as zero usage.`,
          source: null,
        });
      }
    }
  }

  return { records, issues, sourceCount: source.length, services, from, to };
}
