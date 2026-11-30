import { db, newId, tx, getSetting } from './db.js';
import { SEED_TITLES } from './seed-data.js';
import credits from './picsum-credits.json' with { type: 'json' };

function hash(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 2246822507) >>> 0;
  x ^= x >>> 13;
  return x >>> 0;
}

// Seeds the fictional demo library into an empty database, unless the demo was removed on purpose.
export function seedIfEmpty() {
  if (getSetting('demo_removed')) return false;
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM titles').get();
  if (n > 0) return false;

  const now = Date.now();
  const insTitle = db.prepare(`INSERT INTO titles (id, name, year, type, genres, director, cinematographer, production_designer, synopsis, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
  const insShot = db.prepare(`INSERT INTO shots (id, title_id, src, thumb, width, height, description, tags, palette, stats, credit, credit_url, popularity, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 1, ?)`);

  tx(() => {
    SEED_TITLES.forEach((t, ti) => {
      const titleId = newId();
      insTitle.run(titleId, t.name, t.year, t.type, JSON.stringify(t.genres), t.director, t.cinematographer, t.production_designer || '', t.synopsis, now - ti * 86400000);
      for (const s of t.shots) {
        const W = 1920;
        const H = Math.round(W / t.ar);
        const tw = 640;
        const th = Math.round(tw / t.ar);
        const tags = {
          shot_type: s.st,
          camera_angle: s.ang,
          framing: s.fr,
          lens: s.ln,
          lighting: s.li,
          lighting_type: s.lt,
          atmosphere: s.at || [],
          time_of_day: s.t,
          int_ext: s.ie,
          location: s.loc,
          people: s.pe,
          keywords: s.kw,
        };
        const h = hash(s.p);
        const c = credits[String(s.p)] || {};
        insShot.run(
          newId(),
          titleId,
          `https://picsum.photos/id/${s.p}/${W}/${H}`,
          `https://picsum.photos/id/${s.p}/${tw}/${th}`,
          W,
          H,
          s.d,
          JSON.stringify(tags),
          c.author ? `${c.author} / Unsplash` : 'Unsplash',
          c.url || '',
          40 + (h % 960),
          now - (h % 120) * 86400000 - (h % 1440) * 60000,
        );
      }
    });
  });
  return true;
}
