import express from 'express';
import { errorHandler, notFound } from './middleware/errors.js';
import { createRouter } from './routes.js';
import type { CleanDataset } from './services/cleaning.js';

/** The Express app, shared by the local server (src/server/local.ts) and the Vercel function (api/index.ts). */
export function createApp(loadData?: () => CleanDataset) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_req, res, next) => {
    // The data is static, so let browsers and the CDN cache responses briefly.
    res.set('Cache-Control', 'public, max-age=60, s-maxage=300');
    next();
  });
  app.use('/api', createRouter(loadData), notFound);
  app.use(errorHandler);
  return app;
}
