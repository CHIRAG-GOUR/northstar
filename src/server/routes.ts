import { Router } from 'express';
import { getDataset } from './data/dataset.js';
import { getDataQuality, getInsights, getServiceDetail, getSummary } from './services/dashboard.js';
import { filterRecords, toPeriod } from './services/metrics.js';
import { periodQuerySchema, resolveFilter, usageQuerySchema } from './validation.js';
import { HttpError } from './middleware/errors.js';
import type { CleanDataset } from './services/cleaning.js';

export function createRouter(loadData: () => CleanDataset = getDataset): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const data = loadData();
    res.json({ data: { status: 'ok', records: data.records.length, coverage: toPeriod(data.from, data.to) } });
  });

  router.get('/services', (_req, res) => {
    const data = loadData();
    res.json({
      data: data.services.map((id) => {
        const rows = data.records.filter((r) => r.service === id);
        return { id, region: rows[0]?.region ?? '', observedDays: rows.length };
      }),
    });
  });

  router.get('/services/:serviceId', (req, res) => {
    const data = loadData();
    const serviceId = req.params.serviceId.toLowerCase();
    if (!data.services.includes(serviceId)) {
      throw new HttpError(404, 'service_not_found', `No service with id "${req.params.serviceId}".`, {
        validServices: data.services,
      });
    }
    const filter = resolveFilter(data, { ...periodQuerySchema.parse(req.query), service: serviceId });
    res.json({ data: getServiceDetail(data, filter) });
  });

  router.get('/usage', (req, res) => {
    const data = loadData();
    const filter = resolveFilter(data, usageQuerySchema.parse(req.query));
    const records = filterRecords(data.records, filter);
    res.json({
      data: records,
      meta: { ...toPeriod(filter.from, filter.to), services: filter.services, count: records.length },
    });
  });

  router.get('/usage/summary', (req, res) => {
    const data = loadData();
    res.json({ data: getSummary(data, resolveFilter(data, usageQuerySchema.parse(req.query))) });
  });

  router.get('/insights', (req, res) => {
    const data = loadData();
    res.json({ data: getInsights(data, resolveFilter(data, usageQuerySchema.parse(req.query))) });
  });

  router.get('/data-quality', (_req, res) => {
    res.json({ data: getDataQuality(loadData()) });
  });

  return router;
}
