import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, UPLOAD_DIR } from './db.js';
import { seedIfEmpty } from './seed.js';
import { createApi } from './api.js';
import { getIndex } from './engine.js';

const prod = process.argv.includes('--prod');
const PORT = Number(process.env.PORT) || 5180;

if (seedIfEmpty()) console.log('Seeded the demo library (12 titles, 105 frames).');

const app = express();
app.disable('x-powered-by');
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));
app.use('/api', createApi());

if (prod) {
  const dist = path.join(ROOT, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('No production build found. Run "npm run build" first.');
    process.exit(1);
  }
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Frameroom is running at http://localhost:${PORT}`);
  // Build the search index now so the first search doesn't wait for it.
  setImmediate(() => {
    const t = Date.now();
    const { shots, titles } = getIndex();
    console.log(`Search index ready: ${shots.length} frames, ${titles.size} titles (${Date.now() - t} ms)`);
  });
});
