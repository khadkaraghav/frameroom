// In-memory index over the library: text search, faceted filtering, color filtering and similarity.
import { db } from './db.js';
import { TAG_CATEGORIES, COMPUTED_CATEGORIES, TITLE_CATEGORIES, ALL_CATEGORIES, LIBRARIES, cleanLibrary, libraryOf, tagValues } from '../shared/taxonomy.js';
import { deriveTags, paletteWithLab, paletteSimilarity, colorCoverage, hexToRgb, rgbToLab, COLOR_SWATCHES } from '../shared/color.js';

let cache = null;
export function invalidate() {
  cache = null;
}

const parse = (json, fallback) => {
  try {
    return json ? JSON.parse(json) : fallback;
  } catch {
    return fallback;
  }
};

const splitPeople = (s) =>
  String(s || '')
    .split(/,|&|\band\b/)
    .map((x) => x.trim())
    .filter(Boolean);

/* ----------------------------- text search ----------------------------- */

const STOP = new Set(
  'a an the of in on at to with and or for from by is are was were be as into onto over under shot shots scene scenes image images frame frames photo photos picture pictures looking look that this these those some their his her its them they he she it while who which there here very just like show me find'.split(
    ' ',
  ),
);

export function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function stem(w) {
  if (w.length <= 3 || /^\d+$/.test(w)) return w;
  let s = w;
  if (s.endsWith('ations')) s = s.slice(0, -5);
  else if (s.endsWith('ation')) s = s.slice(0, -4);
  else if (s.endsWith('ings')) s = s.slice(0, -4);
  else if (s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.endsWith('ies') || s.endsWith('ied')) s = s.slice(0, -3) + 'y';
  else if (/(ss|ch|sh|x)es$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length < 3) return w;
  if (/([^aeiouls])\1$/.test(s)) s = s.slice(0, -1);
  return s;
}

const norm = (text) => words(text).join(' ');

const RAW_SYNONYMS = {
  woman: ['woman', 'women', 'girl', 'female', 'lady', 'bride'],
  girl: ['girl', 'woman', 'women'],
  man: ['man', 'men', 'guy', 'male', 'groom'],
  person: ['person', 'people', 'man', 'woman', 'figure', 'silhouette', 'hiker', '~1 person'],
  figure: ['figure', 'person', 'silhouette', 'man', 'woman'],
  people: ['people', 'person', 'crowd', 'group', 'figure', 'couple', 'commuter'],
  couple: ['couple', '~2 people', 'romance', 'love', 'together', 'bride', 'groom'],
  crowd: ['crowd', 'group', 'people', 'concert', 'commuter', 'pedestrian'],
  party: ['party', 'celebration', 'sparkler', 'concert', 'festive', 'firework', 'crowd', 'rave', 'festival'],
  celebrate: ['celebration', 'party', 'sparkler', 'festive', 'joy', 'firework'],
  celebration: ['celebration', 'party', 'sparkler', 'festive', 'joy', 'firework'],
  wedding: ['wedding', 'bride', 'groom', 'ceremony', 'couple', 'celebration'],
  bride: ['bride', 'wedding', 'woman'],
  groom: ['groom', 'wedding', 'man'],
  sunset: ['sunset', '~golden hour', 'dusk'],
  sunrise: ['sunrise', 'dawn', '~golden hour'],
  golden: ['golden', '~golden hour', 'warm'],
  dusk: ['dusk', 'sunset', '~blue hour'],
  dawn: ['dawn', 'sunrise', 'morning'],
  morning: ['morning', 'dawn', 'sunrise'],
  evening: ['evening', 'dusk', 'sunset'],
  night: ['night', 'moonlight', '~city lights', 'dark'],
  sea: ['sea', 'ocean', 'coast', 'beach', 'wave', 'surf'],
  ocean: ['ocean', 'sea', 'coast', 'wave', 'surf'],
  beach: ['beach', 'coast', 'sand', 'shore', 'sea'],
  coast: ['coast', 'beach', 'shore', 'cliff', 'sea'],
  water: ['water', 'sea', 'lake', 'river', 'ocean', 'wave', 'stream', 'canal'],
  city: ['city', 'urban', 'skyline', 'street', 'downtown', 'skyscraper'],
  urban: ['urban', 'city', 'street', 'skyline'],
  street: ['street', 'road', 'city', 'alley', 'avenue'],
  road: ['road', 'highway', 'street', 'path', 'lane', 'track'],
  car: ['car', 'van', 'vehicle', 'traffic', 'tram'],
  fog: ['fog', 'mist', 'misty', 'foggy'],
  mist: ['mist', 'fog', 'misty'],
  misty: ['misty', 'mist', 'fog'],
  foggy: ['fog', 'mist'],
  hazy: ['haze', 'fog', 'mist'],
  forest: ['forest', 'wood', 'tree', 'pine', 'jungle'],
  woods: ['wood', 'forest', 'tree'],
  tree: ['tree', 'forest', 'pine'],
  mountain: ['mountain', 'peak', 'ridge', 'alpine', 'summit'],
  snow: ['snow', 'winter', 'ice'],
  snowy: ['snow', 'winter'],
  rainy: ['rain', 'wet', 'umbrella'],
  cloudy: ['cloud', 'overcast'],
  stormy: ['storm', 'dramatic sky', 'cloud', 'overcast'],
  sunny: ['sunny', 'sun', 'bright'],
  winter: ['winter', 'snow', 'cold'],
  rain: ['rain', 'raindrop', 'umbrella', 'wet'],
  alone: ['alone', 'lone', '~1 person', 'solitary'],
  lone: ['lone', 'alone', '~1 person'],
  silhouette: ['silhouette', 'backlight', 'shadow'],
  happy: ['joy', 'celebration', 'laugh', 'smile', 'jumping', 'freedom'],
  joy: ['joy', 'celebration', 'jumping', 'freedom'],
  sad: ['melancholy', 'fog', 'alone', 'rain', 'overcast'],
  romantic: ['romance', 'love', 'couple', '~2 people'],
  romance: ['romance', 'love', 'couple'],
  love: ['love', 'romance', 'couple'],
  warm: ['warm', '~golden hour', 'orange'],
  cold: ['cold', 'cool', 'snow', 'winter', 'blue'],
  dark: ['dark', '~low key', 'night', 'shadow'],
  bright: ['bright', '~high key', 'sunny'],
  moody: ['moody', '~low key', 'fog', 'overcast', 'mist'],
  drone: ['drone', 'aerial', 'overhead'],
  aerial: ['aerial', 'drone', 'overhead'],
  animal: ['animal', 'wildlife', 'wolf', 'deer', 'bird', 'monkey', 'dog', 'pelican', 'stag'],
  bird: ['bird', 'gull', 'seagull', 'pelican', 'flock'],
  building: ['building', 'architecture', 'skyscraper', 'tower', 'facade'],
  skyscraper: ['skyscraper', 'tower', 'building', 'skyline'],
  window: ['window', '~window light'],
  neon: ['neon', '~city lights', 'artificial'],
  closeup: ['~close up', '~extreme close up'],
  wide: ['wide', '~extreme wide', '~medium wide'],
  dancing: ['dance', 'party', 'celebration', 'concert'],
  dance: ['dance', 'party', 'celebration', 'concert'],
  hug: ['hug', 'embrace', 'together', 'couple'],
  running: ['run', 'jumping', 'leap'],
  walking: ['walk', 'path'],
};
const SYNONYMS = {};
for (const [k, alts] of Object.entries(RAW_SYNONYMS)) {
  SYNONYMS[stem(k)] = [...new Set(alts.map((a) => (a.startsWith('~') ? a : stem(a))))];
}

function buildTerms(s) {
  const m = new Map();
  const put = (k, w) => {
    if ((m.get(k) || 0) < w) m.set(k, w);
  };
  const add = (text, w) => {
    for (const word of words(text)) if (!STOP.has(word)) put(stem(word), w);
  };
  const addPhrase = (text, w) => {
    const p = norm(text);
    if (p.includes(' ')) put('~' + p, w);
    add(text, w);
  };
  add(s.description, 2);
  s.keywords.forEach((k) => addPhrase(k, 3));
  for (const c of TAG_CATEGORIES) s.facets[c.key].forEach((v) => addPhrase(v, 2.5));
  for (const k of ['color_tone', 'key']) s.facets[k].forEach((v) => addPhrase(v, 2));
  s.labPalette.filter((p) => p.pct >= 10).forEach((p) => add(p.name, 1.5));
  if (s.title) {
    addPhrase(s.title.name, 2.5);
    addPhrase(s.title.type, 1);
    s.title.genres.forEach((g) => addPhrase(g, 1.5));
    addPhrase(s.title.director, 1.5);
    addPhrase(s.title.cinematographer, 1.5);
    if (s.title.year) put(String(s.title.year), 2);
  }
  add(s.credit, 1);
  return m;
}

function parseQuery(q, phrases) {
  let text = ' ' + norm(q).replace(/\bone\b/g, '1').replace(/\btwo\b/g, '2').replace(/\bthree\b/g, '3').replace(/\bcloseup\b/g, 'close up') + ' ';
  const units = [];
  for (const p of phrases) {
    if (text.includes(' ' + p + ' ')) {
      units.push({ alts: ['~' + p] });
      text = text.replace(' ' + p + ' ', ' ');
    }
  }
  for (const w of text.split(' ').filter(Boolean)) {
    if (STOP.has(w)) continue;
    const st = stem(w);
    units.push({ alts: [st, ...(SYNONYMS[st] || []).filter((a) => a !== st)] });
  }
  return units;
}

function scoreTerms(terms, units) {
  let score = 0;
  let matched = 0;
  for (const u of units) {
    let best = 0;
    u.alts.forEach((a, i) => {
      const w = terms.get(a);
      if (w) best = Math.max(best, w * (i === 0 ? 1 : 0.55));
    });
    if (best > 0) {
      score += best;
      matched++;
    }
  }
  // Coverage is squared so a shot that matches every idea in the query beats one that matches a few strongly.
  const coverage = units.length ? matched / units.length : 0;
  return { score: score * coverage * coverage, matched };
}

/* ------------------------------- loading ------------------------------- */

function load() {
  const titles = new Map();
  for (const r of db.prepare('SELECT * FROM titles').all()) {
    titles.set(r.id, {
      id: r.id,
      name: r.name,
      year: r.year,
      type: r.type || '',
      genres: parse(r.genres, []),
      director: r.director || '',
      cinematographer: r.cinematographer || '',
      productionDesigner: r.production_designer || '',
      synopsis: r.synopsis || '',
      link: r.link || '',
      isDemo: !!r.is_demo,
      createdAt: r.created_at,
    });
  }
  const shots = [];
  const phraseSet = new Set();
  for (const r of db.prepare('SELECT * FROM shots').all()) {
    const title = titles.get(r.title_id) || null;
    const tags = parse(r.tags, {});
    const palette = parse(r.palette, []);
    const stats = parse(r.stats, null);
    const aspect = r.width && r.height ? r.width / r.height : 1.78;
    const computed = deriveTags(stats, aspect);
    const facets = {};
    for (const c of TAG_CATEGORIES) facets[c.key] = tagValues(tags, c.key);
    facets.color_tone = computed.color_tone;
    facets.key = computed.key;
    facets.aspect = computed.aspect;
    facets.title_type = title?.type ? [title.type] : [];
    facets.genre = title?.genres || [];
    facets.decade = title?.year ? [`${Math.floor(title.year / 10) * 10}s`] : [];
    facets.title = title ? [title.id] : [];
    facets.director = splitPeople(title?.director);
    facets.cinematographer = splitPeople(title?.cinematographer);
    const shot = {
      id: r.id,
      titleId: r.title_id,
      src: r.src,
      thumb: r.thumb,
      width: r.width,
      height: r.height,
      aspect,
      description: r.description || '',
      tags,
      keywords: tagValues(tags, 'keywords'),
      palette,
      stats,
      credit: r.credit || '',
      creditUrl: r.credit_url || '',
      timecode: r.timecode || '',
      license: r.license || '',
      popularity: r.popularity || 0,
      views: r.views || 0,
      createdAt: r.created_at,
      isDemo: !!r.is_demo,
      facets,
      labPalette: paletteWithLab(palette),
      title,
    };
    shot.terms = buildTerms(shot);
    for (const k of shot.terms.keys()) if (k.startsWith('~')) phraseSet.add(k.slice(1));
    shots.push(shot);
  }
  const phrases = [...phraseSet].sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length);
  cache = { titles, shots, byId: new Map(shots.map((s) => [s.id, s])), phrases };
  return cache;
}

export function getIndex() {
  return cache || load();
}

/* ------------------------------ serialisers ----------------------------- */

export function lightShot(s) {
  return {
    id: s.id,
    src: s.src,
    thumb: s.thumb,
    width: s.width,
    height: s.height,
    aspect: s.aspect,
    description: s.description,
    titleId: s.titleId,
    titleName: s.title?.name || '',
    year: s.title?.year || null,
    palette: s.palette.slice(0, 6),
  };
}

export function lightTitle(t, shots) {
  const own = shots.filter((s) => s.titleId === t.id);
  const cover = [...own].sort((a, b) => b.popularity + b.views * 5 - (a.popularity + a.views * 5))[0];
  return {
    ...t,
    shotCount: own.length,
    popularity: own.reduce((n, s) => n + s.popularity + s.views * 5, 0),
    cover: cover ? { id: cover.id, thumb: cover.thumb, src: cover.src, aspect: cover.aspect } : null,
    aspect: own[0] ? own[0].facets.aspect[0] || null : null,
  };
}

export function fullShot(s) {
  const computed = { color_tone: s.facets.color_tone, key: s.facets.key, aspect: s.facets.aspect };
  const decks = db
    .prepare('SELECT d.id, d.name FROM deck_shots ds JOIN decks d ON d.id = ds.deck_id WHERE ds.shot_id = ? ORDER BY d.name')
    .all(s.id);
  return {
    ...lightShot(s),
    tags: s.tags,
    computed,
    palette: s.palette,
    stats: s.stats,
    credit: s.credit,
    creditUrl: s.creditUrl,
    timecode: s.timecode,
    license: s.license,
    popularity: s.popularity,
    views: s.views,
    createdAt: s.createdAt,
    isDemo: s.isDemo,
    analyzed: !!s.stats,
    title: s.title,
    decks,
  };
}

/* ------------------------------ similarity ------------------------------ */

function tagSet(s) {
  const set = new Set();
  for (const c of TAG_CATEGORIES) for (const v of s.facets[c.key]) set.add(c.key + ':' + v);
  for (const k of s.keywords) set.add('kw:' + k);
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function statSimilarity(a, b) {
  if (!a || !b) return 0;
  const d = Math.abs(a.brightness - b.brightness) * 1.6 + Math.abs(a.saturation - b.saturation) * 1.2 + Math.abs(a.contrast - b.contrast);
  return Math.max(0, 1 - d);
}

export function similarity(a, b) {
  const pal = paletteSimilarity(a.labPalette, b.labPalette);
  const tags = jaccard(a._tagSet || (a._tagSet = tagSet(a)), b._tagSet || (b._tagSet = tagSet(b)));
  const st = statSimilarity(a.stats, b.stats);
  const hasColor = a.labPalette.length && b.labPalette.length;
  return hasColor ? 0.45 * pal + 0.4 * tags + 0.15 * st : tags;
}

export function similarShots(shot, limit = 18, pool) {
  const { shots } = getIndex();
  return (pool || shots)
    .filter((s) => s.id !== shot.id)
    .map((s) => ({ s, score: similarity(shot, s) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.s);
}

/* ------------------------------- querying ------------------------------- */

export function parseFilters(list) {
  const filters = {};
  for (const raw of list || []) {
    const i = String(raw).indexOf('~');
    if (i < 1) continue;
    const key = raw.slice(0, i);
    const value = raw.slice(i + 1);
    if (!ALL_CATEGORIES.some((c) => c.key === key) || !value) continue;
    (filters[key] ||= new Set()).add(value);
  }
  return filters;
}

export function parsePalette(str) {
  if (!str) return null;
  const out = String(str)
    .split('.')
    .map((part) => {
      const [hex, pct] = part.split('-');
      return { hex: '#' + hex, pct: Number(pct) || 0 };
    })
    .filter((p) => hexToRgb(p.hex) && p.pct > 0);
  return out.length ? out : null;
}

const POP = (s) => s.popularity + s.views * 5;

function seededRank(id, seed) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

// How many items fall in each library, plus the total. `typeOf` returns an item's title type.
export function countLibraries(items, typeOf) {
  const out = { all: items.length };
  for (const l of LIBRARIES) out[l.key] = 0;
  for (const x of items) out[libraryOf(typeOf(x))]++;
  return out;
}

export function queryShots(opts) {
  const { shots: allShots, titles, phrases, byId } = getIndex();
  const lib = cleanLibrary(opts.lib);
  const shots = lib ? allShots.filter((s) => libraryOf(s.title?.type) === lib) : allShots;
  const filters = opts.filters || {};
  let base = shots;
  const relevance = new Map();

  // 1. text query
  const q = (opts.q || '').trim();
  if (q) {
    const units = parseQuery(q, phrases);
    if (units.length) {
      const need = Math.max(1, Math.ceil(units.length * 0.5));
      base = base.filter((s) => {
        const r = scoreTerms(s.terms, units);
        if (r.matched >= need) {
          relevance.set(s.id, r.score);
          return true;
        }
        return false;
      });
    }
  }

  // 2. color filter
  if (opts.color) {
    const rgb = hexToRgb(opts.color);
    if (rgb) {
      const lab = rgbToLab(rgb);
      const dist = Math.max(2, Math.min(80, Number(opts.dist) || 20));
      const prop = Math.max(0, Math.min(90, Number(opts.prop) || 8));
      base = base.filter((s) => {
        const cov = colorCoverage(s.labPalette, lab, dist);
        if (cov >= prop) {
          relevance.set(s.id, (relevance.get(s.id) || 0) + cov / 10);
          return true;
        }
        return false;
      });
    }
  }

  // 3. similarity ranking (to a shot, or to an uploaded image's palette)
  let simRef = null;
  if (opts.similar && byId.has(opts.similar)) simRef = byId.get(opts.similar);
  else if (opts.palette) {
    simRef = {
      id: '__query__',
      labPalette: paletteWithLab(opts.palette),
      stats: opts.brightness != null ? { brightness: Number(opts.brightness), saturation: Number(opts.saturation) || 0.2, contrast: Number(opts.contrast) || 0.2 } : null,
      facets: {},
      keywords: [],
      _tagSet: new Set(),
    };
  }
  if (simRef) {
    base = base.filter((s) => s.id !== simRef.id);
    for (const s of base) {
      const score = simRef.id === '__query__' ? 0.75 * paletteSimilarity(simRef.labPalette, s.labPalette) + 0.25 * statSimilarity(simRef.stats, s.stats) : similarity(simRef, s);
      relevance.set(s.id, (relevance.get(s.id) || 0) + score * 10);
    }
  }

  // 4. facets (OR within a category, AND across categories)
  const active = Object.entries(filters).filter(([, set]) => set.size);
  const pass = (s, skipKey) => active.every(([key, set]) => key === skipKey || s.facets[key].some((v) => set.has(v)));
  const result = base.filter((s) => pass(s, null));

  const facets = {};
  for (const c of ALL_CATEGORIES) {
    const counts = new Map();
    for (const v of c.values || []) counts.set(v, 0);
    for (const s of base) {
      if (!pass(s, c.key)) continue;
      for (const v of s.facets[c.key]) counts.set(v, (counts.get(v) || 0) + 1);
    }
    for (const v of filters[c.key] || []) if (!counts.has(v)) counts.set(v, 0);
    let list = [...counts].map(([value, count]) => ({
      value,
      label: c.key === 'title' ? titles.get(value)?.name || value : value,
      count,
    }));
    if (!c.values) list.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    facets[c.key] = list;
  }

  // 5. sort
  const hasRelevance = relevance.size > 0;
  const sort = opts.sort && opts.sort !== 'relevance' ? opts.sort : hasRelevance ? 'relevance' : 'popular';
  const year = (s) => s.title?.year || 0;
  const sorters = {
    relevance: (a, b) => (relevance.get(b.id) || 0) - (relevance.get(a.id) || 0) || POP(b) - POP(a),
    popular: (a, b) => POP(b) - POP(a),
    newest: (a, b) => year(b) - year(a) || POP(b) - POP(a),
    oldest: (a, b) => year(a) - year(b) || POP(b) - POP(a),
    recent: (a, b) => b.createdAt - a.createdAt,
    random: (a, b) => seededRank(a.id, opts.seed || 1) - seededRank(b.id, opts.seed || 1),
  };
  result.sort(sorters[sort] || sorters.popular);

  const limit = Math.max(1, Math.min(200, Number(opts.limit) || 60));
  const page = Math.max(1, Number(opts.page) || 1);
  const start = (page - 1) * limit;
  return {
    total: result.length,
    titleCount: new Set(result.map((s) => s.titleId)).size,
    libraryTotal: shots.length,
    libraryTitles: countLibraries([...titles.values()], (t) => t.type)[lib || 'all'],
    libraries: countLibraries(allShots, (s) => s.title?.type),
    page,
    pages: Math.max(1, Math.ceil(result.length / limit)),
    sort,
    shots: result.slice(start, start + limit).map(lightShot),
    facets,
  };
}

/* ------------------------------- discover ------------------------------- */

export function discover() {
  const { shots, titles } = getIndex();
  const byPop = [...shots].sort((a, b) => POP(b) - POP(a));

  const heroes = byPop.filter((s) => s.aspect >= 1.7).slice(0, 8);
  const recent = [...shots].sort((a, b) => b.createdAt - a.createdAt).slice(0, 24);
  const titleList = [...titles.values()].map((t) => lightTitle(t, shots)).filter((t) => t.shotCount);
  const trendingTitles = [...titleList].sort((a, b) => b.popularity - a.popularity).slice(0, 12);

  // Colors: aggregate named colors across analyzed palettes.
  const agg = new Map();
  for (const s of shots) {
    for (const p of s.labPalette) {
      if (p.pct < 8) continue;
      const e = agg.get(p.name) || { name: p.name, shots: [], weight: 0 };
      e.weight += p.pct;
      e.shots.push({ s, pct: p.pct, hex: p.hex });
      agg.set(p.name, e);
    }
  }
  const colors = [...agg.values()]
    .map((e) => {
      const uniq = new Map();
      for (const x of e.shots.sort((a, b) => b.pct - a.pct)) if (!uniq.has(x.s.id)) uniq.set(x.s.id, x);
      const top = [...uniq.values()];
      return {
        name: e.name,
        hex: COLOR_SWATCHES[e.name],
        sample: top[0]?.hex,
        count: top.length,
        thumbs: top.slice(0, 3).map((x) => ({ id: x.s.id, thumb: x.s.thumb })),
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const count = (fn) => {
    const m = new Map();
    for (const s of shots) for (const v of fn(s)) m.set(v, (m.get(v) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).map(([value, n]) => ({ value, count: n }));
  };
  const searches = db
    .prepare('SELECT q, COUNT(*) AS n FROM searches GROUP BY lower(q) ORDER BY n DESC, MAX(at) DESC LIMIT 12')
    .all()
    .map((r) => ({ value: r.q, count: r.n }));

  // One card per library, with a few wide frames from its most popular titles.
  const libraryShots = countLibraries(shots, (s) => s.title?.type);
  const libraryTitles = countLibraries(titleList, (t) => t.type);
  const libraries = LIBRARIES.map((l) => ({
    ...l,
    shots: libraryShots[l.key],
    titles: libraryTitles[l.key],
    thumbs: titleList
      .filter((t) => libraryOf(t.type) === l.key && t.cover?.aspect >= 1.3)
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 3)
      .map((t) => t.cover),
  })).filter((l) => l.shots);

  const featured = trendingTitles.length ? trendingTitles[Math.floor(Date.now() / 86400000) % Math.min(5, trendingTitles.length)] : null;

  return {
    stats: { shots: shots.length, titles: titles.size, analyzed: shots.filter((s) => s.stats).length },
    libraries,
    heroes: heroes.map(lightShot),
    recent: recent.map(lightShot),
    trendingTitles,
    colors,
    topTags: {
      searches,
      director: count((s) => s.facets.director).slice(0, 12),
      cinematographer: count((s) => s.facets.cinematographer).slice(0, 12),
      location: count((s) => s.facets.location).slice(0, 14),
      lighting: count((s) => [...s.facets.lighting, ...s.facets.lighting_type]).slice(0, 14),
    },
    featured: featured
      ? {
          ...featured,
          shots: byPop
            .filter((s) => s.titleId === featured.id)
            .slice(0, 6)
            .map(lightShot),
        }
      : null,
    examples: [
      'Woman on a staircase',
      'A man in a hat in a dark room',
      'Cowboys riding horses in the desert',
      'Couple embracing',
      'A woman looking out a window',
      'Man smoking a cigarette',
      'A train at the station',
      'A crowd in the street',
    ],
  };
}

export { TITLE_CATEGORIES, COMPUTED_CATEGORIES };
