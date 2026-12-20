import path from 'node:path';
import express from 'express';
import { createApp } from './app.js';

// Local entry point: one process, one port. Dev mounts Vite as middleware (hot reload);
// `--prod` serves the built `dist/` folder instead. Vercel does not use this file.
const prod = process.argv.includes('--prod');
const port = Number(process.env.PORT) || 3000;
const app = createApp();

if (prod) {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.listen(port, () => {
  console.log(`NorthStar ${prod ? '(production build)' : '(dev)'} → http://localhost:${port}`);
});
