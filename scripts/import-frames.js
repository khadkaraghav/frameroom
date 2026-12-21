// Stage 3: import the selected, tagged frames into Frameroom.
// Reads data/frame-work/final/<slug>/frames.json, copies images into data/uploads,
// reads each frame's palette with the same code the browser uses, and creates titles and shots.
// Safe to re-run: frames already in the library are skipped.
//
//   node scripts/import-frames.js
// Restart the Frameroom server afterwards so its search index picks up the new frames.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { db, newId, tx, ROOT, UPLOAD_DIR } from '../server/db.js';
import { extractPalette, imageStats } from '../shared/color.js';
import { cleanTags } from '../shared/taxonomy.js';

// --dir <folder> imports from another work folder, e.g. data/wedding-work/final from import_wedding.py.
const dirArg = process.argv.indexOf('--dir');
const FINAL = dirArg > 0 ? path.resolve(ROOT, process.argv[dirArg + 1]) : path.join(ROOT, 'data', 'frame-work', 'final');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'film-metadata.json'), 'utf8'));
const sources = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'film-sources.json'), 'utf8'));

function analyze(file, w, h) {
  const W = 120;
  const H = Math.max(2, Math.round((h * W) / w));
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 24 });
  const data = new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.length);
  return { palette: extractPalette(data, 6), stats: imageStats(data) };
}

const findTitle = db.prepare('SELECT id FROM titles WHERE name = ? AND year = ?');
const insTitle = db.prepare(
  `INSERT INTO titles (id, name, year, type, genres, director, cinematographer, production_designer, synopsis, link, is_demo, created_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, ?)`,
);
const hasShot = db.prepare('SELECT 1 FROM shots WHERE src = ?');
const insShot = db.prepare(
  `INSERT INTO shots (id, title_id, src, thumb, width, height, description, tags, palette, stats, credit, credit_url, popularity, is_demo, created_at, timecode, license)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
);

const dirs = fs.existsSync(FINAL) ? fs.readdirSync(FINAL).filter((d) => fs.existsSync(path.join(FINAL, d, 'frames.json'))) : [];
let added = 0;
let skipped = 0;
let titlesAdded = 0;
const now = Date.now();

for (const dir of dirs.sort()) {
  const film = JSON.parse(fs.readFileSync(path.join(FINAL, dir, 'frames.json'), 'utf8'));
  const m = meta[`${film.title} (${film.year})`] || meta[film.title] || {};
  const link = m.wikipedia || (m.wikidata ? `https://www.wikidata.org/wiki/${m.wikidata}` : '');
  const src = sources.find((s) => s.title === film.title) || {};
  let titleId = findTitle.get(film.title, film.year)?.id;
  if (!titleId) {
    titleId = newId();
    insTitle.run(
      titleId,
      film.title,
      film.year,
      film.title_type || (film.duration > 2400 ? 'Feature Film' : 'Short Film'),
      JSON.stringify(film.genres || m.genres || []),
      film.director ?? m.director ?? '',
      film.cinematographer ?? m.cinematographer ?? '',
      film.synopsis || m.synopsis || '',
      link,
      now,
    );
    titlesAdded++;
  }
  let n = 0;
  tx(() => {
    film.frames.forEach((f, i) => {
      const srcUrl = '/uploads/' + f.file;
      if (hasShot.get(srcUrl)) {
        skipped++;
        return;
      }
      fs.copyFileSync(path.join(FINAL, dir, f.file), path.join(UPLOAD_DIR, f.file));
      fs.copyFileSync(path.join(FINAL, dir, f.thumb), path.join(UPLOAD_DIR, f.thumb));
      const { palette, stats } = analyze(path.join(UPLOAD_DIR, f.thumb), f.width, f.height);
      insShot.run(
        newId(),
        titleId,
        srcUrl,
        '/uploads/' + f.thumb,
        f.width,
        f.height,
        f.description,
        JSON.stringify(cleanTags(f.tags)),
        JSON.stringify(palette),
        JSON.stringify(stats),
        film.credit || `${film.title} (${film.year}) · ${src.source || 'Wikimedia Commons'}`,
        film.source_page || src.page || '',
        Math.max(40, Math.min(1000, Math.round(150 + (f.quality || 0.5) * 700))),
        now - i * 1000,
        f.timecode,
        film.license || src.license || '',
      );
      n++;
    });
  });
  added += n;
  console.log(`${film.title} (${film.year}): ${n} frames imported`);
}

// CLIP is weak at counting people; the caption is usually right. Correct auto-tagged people counts from it.
const PERSON = /\b(a|an|the|one) (man|woman|boy|girl|person|child|baby|soldier|cowboy|lady|figure|gentleman|sailor|policeman|officer)\b/g;
function peopleFromCaption(desc) {
  const d = String(desc || '').toLowerCase();
  if (/\b(crowd|audience|crowded)\b/.test(d)) return 'Crowd';
  if (/\bthree (people|men|women|boys|girls)\b/.test(d)) return '3 People';
  if (/\b(group of|several|many|four|five|six) /.test(d)) return 'Group';
  if (/\btwo (people|men|women|boys|girls|children|cowboys|soldiers)\b|\bcouple\b/.test(d)) return '2 People';
  const singles = d.match(PERSON)?.length || 0;
  if (singles >= 3) return 'Group';
  if (singles === 2) return '2 People';
  if (singles === 1) return '1 Person';
  if (/\bpeople\b/.test(d)) return 'Group';
  return null;
}
let corrected = 0;
const upd = db.prepare('UPDATE shots SET tags = ? WHERE id = ?');
tx(() => {
  for (const row of db.prepare("SELECT id, description, tags FROM shots WHERE tags LIKE '%auto-tagged%'").all()) {
    const tags = JSON.parse(row.tags);
    const fromCaption = peopleFromCaption(row.description);
    if (fromCaption && tags.people !== fromCaption) {
      tags.people = fromCaption;
      upd.run(JSON.stringify(tags), row.id);
      corrected++;
    }
  }
});

console.log(`\nDone: ${added} frames added, ${skipped} already present, ${titlesAdded} new titles, ${corrected} people counts corrected from captions.`);
console.log('Restart the Frameroom server (npm run dev) to load them into search.');
