import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { db, newId, tx, UPLOAD_DIR } from './db.js';
import { getIndex, invalidate, queryShots, parseFilters, parsePalette, fullShot, lightShot, lightTitle, similarShots, discover, countLibraries } from './engine.js';
import { cleanLibrary, cleanTags, libraryOf, TITLE_TYPES } from '../shared/taxonomy.js';
import { buildPrompt, promptInputFromIndex } from '../shared/prompt.js';
import { hexToRgb } from '../shared/color.js';

const now = () => Date.now();
const str = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const notFound = (what) => new HttpError(404, `${what} not found`);

function cleanPalette(input) {
  if (!Array.isArray(input)) return null;
  const out = input
    .slice(0, 8)
    .map((p) => ({ hex: String(p?.hex || '').toLowerCase(), pct: Math.round(Number(p?.pct) * 10) / 10 }))
    .filter((p) => hexToRgb(p.hex) && p.pct > 0 && p.pct <= 100);
  return out.length ? out : null;
}

function cleanStats(input) {
  if (!input || typeof input !== 'object') return null;
  const keys = ['brightness', 'contrast', 'saturation', 'warmth', 'dark', 'bright'];
  const out = {};
  for (const k of keys) {
    const v = Number(input[k]);
    if (!Number.isFinite(v)) return null;
    out[k] = Math.round(v * 1000) / 1000;
  }
  return out;
}

function cleanTitle(body, partial = false) {
  const out = {};
  if (!partial || 'name' in body) {
    out.name = str(body.name, 160);
    if (!out.name) throw new HttpError(400, 'Title name is required');
  }
  if (!partial || 'year' in body) {
    const y = parseInt(body.year, 10);
    out.year = Number.isFinite(y) && y > 1850 && y < 2200 ? y : null;
  }
  if (!partial || 'type' in body) out.type = TITLE_TYPES.includes(body.type) ? body.type : 'Personal';
  if (!partial || 'genres' in body) {
    const g = Array.isArray(body.genres) ? body.genres : String(body.genres || '').split(',');
    out.genres = JSON.stringify([...new Set(g.map((x) => str(x, 40)).filter(Boolean))].slice(0, 8));
  }
  for (const k of ['director', 'cinematographer', 'production_designer']) if (!partial || k in body) out[k] = str(body[k], 200);
  if (!partial || 'synopsis' in body) out.synopsis = str(body.synopsis, 2000);
  return out;
}

function removeLocalFile(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const file = path.join(UPLOAD_DIR, path.basename(url));
  fs.rm(file, { force: true }, () => {});
}

function deckSummary(d) {
  const thumbs = db
    .prepare('SELECT s.id, s.thumb FROM deck_shots ds JOIN shots s ON s.id = ds.shot_id WHERE ds.deck_id = ? ORDER BY ds.position LIMIT 4')
    .all(d.id);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM deck_shots WHERE deck_id = ?').get(d.id);
  return { id: d.id, name: d.name, description: d.description || '', createdAt: d.created_at, updatedAt: d.updated_at, count: n, thumbs };
}

function getDeck(id) {
  const d = db.prepare('SELECT * FROM decks WHERE id = ?').get(id);
  if (!d) throw notFound('Deck');
  return d;
}

const touchDeck = (id) => db.prepare('UPDATE decks SET updated_at = ? WHERE id = ?').run(now(), id);

export function createApi() {
  const r = express.Router();
  r.use(express.json({ limit: '1mb' }));

  const upload = multer({
    storage: multer.diskStorage({
      destination: UPLOAD_DIR,
      filename: (req, file, cb) => {
        const ext = (path.extname(file.originalname || '') || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6) || '.jpg';
        cb(null, `${Date.now().toString(36)}-${newId(6).toLowerCase()}${file.fieldname === 'thumb' ? '-t' : ''}${ext}`);
      },
    }),
    limits: { fileSize: 80 * 1024 * 1024, files: 2 },
    fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif|avif|bmp|tiff)$/.test(file.mimetype)),
  });

  /* ------------------------------ discover ------------------------------ */
  r.get('/discover', (req, res) => res.json(discover()));

  /* ------------------------------- shots -------------------------------- */
  r.get('/shots', (req, res) => {
    const p = req.query;
    const f = [].concat(p.f || []);
    if (p.title) f.push('title~' + p.title);
    res.json(
      queryShots({
        lib: p.lib,
        q: str(p.q, 300),
        filters: parseFilters(f),
        color: p.color ? '#' + String(p.color).replace(/^#/, '') : null,
        dist: p.dist,
        prop: p.prop,
        similar: p.similar,
        palette: parsePalette(p.pal),
        brightness: p.br,
        saturation: p.sat,
        contrast: p.con,
        sort: p.sort,
        seed: Number(p.seed) || 1,
        page: p.page,
        limit: p.limit,
      }),
    );
  });

  r.get('/shots/:id', (req, res) => {
    const idx = getIndex();
    const s = idx.byId.get(req.params.id);
    if (!s) throw notFound('Shot');
    db.prepare('UPDATE shots SET views = views + 1 WHERE id = ?').run(s.id);
    s.views++;
    const sameTitle = idx.shots.filter((x) => x.titleId === s.titleId && x.id !== s.id);
    res.json({
      shot: fullShot(s),
      similar: similarShots(s, 18).map(lightShot),
      moreFromTitle: sameTitle.slice(0, 18).map(lightShot),
      titleShotCount: sameTitle.length + 1,
    });
  });

  r.patch('/shots/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM shots WHERE id = ?').get(req.params.id);
    if (!row) throw notFound('Shot');
    const b = req.body || {};
    const sets = [];
    const vals = [];
    if ('description' in b) {
      sets.push('description = ?');
      vals.push(str(b.description, 1000));
    }
    if ('tags' in b) {
      sets.push('tags = ?');
      vals.push(JSON.stringify(cleanTags(b.tags)));
    }
    if ('titleId' in b) {
      if (!db.prepare('SELECT 1 FROM titles WHERE id = ?').get(b.titleId)) throw new HttpError(400, 'Unknown title');
      sets.push('title_id = ?');
      vals.push(b.titleId);
    }
    if (sets.length) db.prepare(`UPDATE shots SET ${sets.join(', ')} WHERE id = ?`).run(...vals, row.id);
    invalidate();
    res.json({ shot: fullShot(getIndex().byId.get(row.id)) });
  });

  r.delete('/shots/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM shots WHERE id = ?').get(req.params.id);
    if (!row) throw notFound('Shot');
    db.prepare('DELETE FROM shots WHERE id = ?').run(row.id);
    removeLocalFile(row.src);
    removeLocalFile(row.thumb);
    invalidate();
    res.status(204).end();
  });

  r.post(
    '/shots',
    upload.fields([
      { name: 'image', maxCount: 1 },
      { name: 'thumb', maxCount: 1 },
    ]),
    (req, res) => {
      const image = req.files?.image?.[0];
      const thumb = req.files?.thumb?.[0];
      const cleanup = () => [image, thumb].forEach((f) => f && fs.rm(f.path, { force: true }, () => {}));
      try {
        if (!image) throw new HttpError(400, 'An image file (JPEG, PNG, WebP, GIF, AVIF, BMP or TIFF) is required');
        let meta;
        try {
          meta = JSON.parse(req.body.meta || '{}');
        } catch {
          throw new HttpError(400, 'Invalid metadata');
        }
        if (!db.prepare('SELECT 1 FROM titles WHERE id = ?').get(meta.titleId)) throw new HttpError(400, 'Choose a title for this frame');
        const width = parseInt(meta.width, 10);
        const height = parseInt(meta.height, 10);
        if (!(width > 0 && height > 0)) throw new HttpError(400, 'Missing image dimensions');
        const id = newId();
        const src = '/uploads/' + image.filename;
        db.prepare(
          `INSERT INTO shots (id, title_id, src, thumb, width, height, description, tags, palette, stats, credit, credit_url, popularity, is_demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, ?)`,
        ).run(
          id,
          meta.titleId,
          src,
          thumb ? '/uploads/' + thumb.filename : src,
          width,
          height,
          str(meta.description, 1000),
          JSON.stringify(cleanTags(meta.tags)),
          JSON.stringify(cleanPalette(meta.palette)),
          JSON.stringify(cleanStats(meta.stats)),
          str(meta.credit, 200),
          now(),
        );
        invalidate();
        res.status(201).json({ shot: fullShot(getIndex().byId.get(id)) });
      } catch (e) {
        cleanup();
        throw e;
      }
    },
  );

  /* --------------------------- color analysis --------------------------- */
  r.get('/analysis/pending', (req, res) => {
    res.json(db.prepare('SELECT id, thumb FROM shots WHERE stats IS NULL OR palette IS NULL OR palette = \'null\' ORDER BY created_at DESC').all());
  });

  r.put('/shots/:id/analysis', (req, res) => {
    const palette = cleanPalette(req.body?.palette);
    const stats = cleanStats(req.body?.stats);
    if (!palette || !stats) throw new HttpError(400, 'palette and stats are required');
    const out = db.prepare('UPDATE shots SET palette = ?, stats = ? WHERE id = ?').run(JSON.stringify(palette), JSON.stringify(stats), req.params.id);
    if (!out.changes) throw notFound('Shot');
    invalidate();
    res.status(204).end();
  });

  /* ------------------------------- prompts ------------------------------ */
  // Text prompts for image/video generators, built from each shot's tags, palette and era.
  r.post('/prompts', (req, res) => {
    const ids = [].concat(req.body?.shotIds || []).map(String).slice(0, 500);
    const mode = req.body?.mode === 'look' ? 'look' : 'full';
    const { byId } = getIndex();
    res.json(
      ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((s) => ({ id: s.id, prompt: buildPrompt(promptInputFromIndex(s), mode) })),
    );
  });

  /* ------------------------------ searches ------------------------------ */
  r.post('/searches', (req, res) => {
    const q = str(req.body?.q, 120);
    if (q.length >= 2) db.prepare('INSERT INTO searches (q, at) VALUES (?, ?)').run(q, now());
    res.status(204).end();
  });

  r.get('/searches/recent', (req, res) => {
    res.json(db.prepare('SELECT q, MAX(at) AS at FROM searches GROUP BY lower(q) ORDER BY at DESC LIMIT 8').all());
  });

  /* ------------------------------- titles ------------------------------- */
  r.get('/titles', (req, res) => {
    const { shots, titles } = getIndex();
    const lib = cleanLibrary(req.query.lib);
    const inLibrary = [...titles.values()].filter((t) => !lib || libraryOf(t.type) === lib);
    let list = inLibrary.map((t) => lightTitle(t, shots));
    const q = str(req.query.q, 100).toLowerCase();
    if (q) list = list.filter((t) => [t.name, t.director, t.cinematographer, t.type, ...t.genres].join(' ').toLowerCase().includes(q));
    if (req.query.type) list = list.filter((t) => t.type === req.query.type);
    const sorters = {
      popular: (a, b) => b.popularity - a.popularity,
      newest: (a, b) => (b.year || 0) - (a.year || 0),
      oldest: (a, b) => (a.year || 9999) - (b.year || 9999),
      az: (a, b) => a.name.localeCompare(b.name),
      za: (a, b) => b.name.localeCompare(a.name),
      recent: (a, b) => b.createdAt - a.createdAt,
    };
    list.sort(sorters[req.query.sort] || sorters.popular);
    const types = [...new Set(inLibrary.map((t) => t.type).filter(Boolean))].sort();
    res.json({ total: list.length, types, libraries: countLibraries([...titles.values()], (t) => t.type), titles: list });
  });

  r.get('/titles/:id', (req, res) => {
    const { shots, titles } = getIndex();
    const t = titles.get(req.params.id);
    if (!t) throw notFound('Title');
    const own = shots.filter((s) => s.titleId === t.id).sort((a, b) => b.popularity + b.views * 5 - (a.popularity + a.views * 5));
    res.json({ title: lightTitle(t, shots), shots: own.map(lightShot) });
  });

  r.post('/titles', (req, res) => {
    const t = cleanTitle(req.body || {});
    const id = newId();
    db.prepare(
      'INSERT INTO titles (id, name, year, type, genres, director, cinematographer, production_designer, synopsis, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)',
    ).run(id, t.name, t.year, t.type, t.genres, t.director, t.cinematographer, t.production_designer, t.synopsis, now());
    invalidate();
    const { shots, titles } = getIndex();
    res.status(201).json({ title: lightTitle(titles.get(id), shots) });
  });

  r.patch('/titles/:id', (req, res) => {
    if (!db.prepare('SELECT 1 FROM titles WHERE id = ?').get(req.params.id)) throw notFound('Title');
    const t = cleanTitle(req.body || {}, true);
    const keys = Object.keys(t);
    if (keys.length) db.prepare(`UPDATE titles SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE id = ?`).run(...keys.map((k) => t[k]), req.params.id);
    invalidate();
    const { shots, titles } = getIndex();
    res.json({ title: lightTitle(titles.get(req.params.id), shots) });
  });

  r.delete('/titles/:id', (req, res) => {
    if (!db.prepare('SELECT 1 FROM titles WHERE id = ?').get(req.params.id)) throw notFound('Title');
    const files = db.prepare('SELECT src, thumb FROM shots WHERE title_id = ?').all(req.params.id);
    db.prepare('DELETE FROM titles WHERE id = ?').run(req.params.id);
    files.forEach((f) => {
      removeLocalFile(f.src);
      removeLocalFile(f.thumb);
    });
    invalidate();
    res.status(204).end();
  });

  /* -------------------------------- decks ------------------------------- */
  r.get('/decks', (req, res) => {
    res.json(db.prepare('SELECT * FROM decks ORDER BY updated_at DESC').all().map(deckSummary));
  });

  r.post('/decks', (req, res) => {
    const name = str(req.body?.name, 120);
    if (!name) throw new HttpError(400, 'Deck name is required');
    const id = newId();
    db.prepare('INSERT INTO decks (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, name, str(req.body?.description, 1000), now(), now());
    res.status(201).json(deckSummary(getDeck(id)));
  });

  r.get('/decks/:id', (req, res) => {
    const d = getDeck(req.params.id);
    const { byId } = getIndex();
    const rows = db.prepare('SELECT shot_id, caption, position FROM deck_shots WHERE deck_id = ? ORDER BY position').all(d.id);
    const shots = rows
      .map((row) => {
        const s = byId.get(row.shot_id);
        return s ? { ...lightShot(s), caption: row.caption || '' } : null;
      })
      .filter(Boolean);
    res.json({ deck: deckSummary(d), shots });
  });

  r.patch('/decks/:id', (req, res) => {
    const d = getDeck(req.params.id);
    const name = 'name' in (req.body || {}) ? str(req.body.name, 120) : d.name;
    if (!name) throw new HttpError(400, 'Deck name is required');
    const description = 'description' in (req.body || {}) ? str(req.body.description, 1000) : d.description;
    db.prepare('UPDATE decks SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(name, description, now(), d.id);
    res.json(deckSummary(getDeck(d.id)));
  });

  r.delete('/decks/:id', (req, res) => {
    getDeck(req.params.id);
    db.prepare('DELETE FROM decks WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  r.post('/decks/:id/duplicate', (req, res) => {
    const d = getDeck(req.params.id);
    const id = newId();
    tx(() => {
      db.prepare('INSERT INTO decks (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, `${d.name} (copy)`, d.description, now(), now());
      db.prepare('INSERT INTO deck_shots (deck_id, shot_id, position, caption, added_at) SELECT ?, shot_id, position, caption, ? FROM deck_shots WHERE deck_id = ?').run(id, now(), d.id);
    });
    res.status(201).json(deckSummary(getDeck(id)));
  });

  r.post('/decks/:id/shots', (req, res) => {
    const d = getDeck(req.params.id);
    const ids = [].concat(req.body?.shotIds || []).map(String).slice(0, 500);
    const { byId } = getIndex();
    let { m } = db.prepare('SELECT COALESCE(MAX(position), -1) AS m FROM deck_shots WHERE deck_id = ?').get(d.id);
    let added = 0;
    tx(() => {
      const ins = db.prepare('INSERT OR IGNORE INTO deck_shots (deck_id, shot_id, position, caption, added_at) VALUES (?, ?, ?, \'\', ?)');
      for (const id of ids) {
        if (!byId.has(id)) continue;
        added += ins.run(d.id, id, ++m, now()).changes;
      }
    });
    touchDeck(d.id);
    res.json({ added, deck: deckSummary(getDeck(d.id)) });
  });

  r.delete('/decks/:id/shots/:shotId', (req, res) => {
    const d = getDeck(req.params.id);
    db.prepare('DELETE FROM deck_shots WHERE deck_id = ? AND shot_id = ?').run(d.id, req.params.shotId);
    touchDeck(d.id);
    res.status(204).end();
  });

  r.patch('/decks/:id/shots/:shotId', (req, res) => {
    const d = getDeck(req.params.id);
    db.prepare('UPDATE deck_shots SET caption = ? WHERE deck_id = ? AND shot_id = ?').run(str(req.body?.caption, 500), d.id, req.params.shotId);
    touchDeck(d.id);
    res.status(204).end();
  });

  r.put('/decks/:id/order', (req, res) => {
    const d = getDeck(req.params.id);
    const ids = [].concat(req.body?.shotIds || []).map(String);
    tx(() => {
      const up = db.prepare('UPDATE deck_shots SET position = ? WHERE deck_id = ? AND shot_id = ?');
      ids.forEach((id, i) => up.run(i, d.id, id));
    });
    touchDeck(d.id);
    res.status(204).end();
  });

  /* ------------------------------- errors ------------------------------- */
  r.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  r.use((err, req, res, next) => {
    const status = err.status || (err instanceof multer.MulterError ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side' : err.message });
  });

  return r;
}
