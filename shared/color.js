// Color science shared by the server (filtering, similarity) and the browser (analysis).

export function hexToRgb(hex) {
  let h = String(hex || '').trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function srgbToLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function rgbToLab([r, g, b]) {
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  const x = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  const y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
  const z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

// CIE76 distance: simple, fast, and good enough for "near this color" filtering.
export function deltaE(a, b) {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function rgbToHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

// Photographic mid-tones rather than pure hues: real frames are far less saturated than UI colors,
// so these sit close to what palettes extracted from film stills actually contain.
export const COLOR_SWATCHES = {
  Red: '#a8423a',
  Orange: '#c47a3e',
  Yellow: '#c4a54c',
  Green: '#55703f',
  Teal: '#3f8584',
  Blue: '#44678d',
  Purple: '#5a4570',
  Pink: '#c07a8e',
  Brown: '#6b4a32',
  Black: '#141414',
  White: '#e6e4df',
  Gray: '#7d7d7a',
};

export function colorName(rgb) {
  const [h, s, l] = rgbToHsl(rgb);
  if (l < 0.1) return 'Black';
  if (l > 0.93) return 'White';
  if (s < 0.12 || (l < 0.2 && s < 0.25)) {
    if (l > 0.8) return 'White';
    if (l < 0.18) return 'Black';
    return 'Gray';
  }
  if (h < 15 || h >= 345) return l < 0.3 && s < 0.55 ? 'Brown' : 'Red';
  if (h < 45) return l < 0.42 || s < 0.35 ? 'Brown' : 'Orange';
  if (h < 68) return l < 0.3 ? 'Brown' : 'Yellow';
  if (h < 165) return 'Green';
  if (h < 195) return 'Teal';
  if (h < 255) return 'Blue';
  if (h < 290) return 'Purple';
  return l < 0.3 ? 'Purple' : 'Pink';
}

function meanOf(points) {
  const m = [0, 0, 0];
  for (const p of points) {
    m[0] += p[0];
    m[1] += p[1];
    m[2] += p[2];
  }
  return m.map((v) => v / points.length);
}

// k-means in Lab space over a sample of pixels. `data` is RGBA (canvas ImageData.data).
export function extractPalette(data, k = 6) {
  const total = data.length / 4;
  const step = Math.max(1, Math.floor(total / 5000));
  const px = [];
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    if (data[o + 3] < 128) continue;
    px.push([data[o], data[o + 1], data[o + 2]]);
  }
  if (!px.length) return [];
  const labs = px.map(rgbToLab);

  // Farthest-point initialisation (deterministic).
  const centers = [meanOf(labs)];
  const dmin = labs.map((p) => deltaE(p, centers[0]));
  while (centers.length < k) {
    let bi = 0;
    for (let i = 1; i < labs.length; i++) if (dmin[i] > dmin[bi]) bi = i;
    if (dmin[bi] < 6) break;
    const c = labs[bi].slice();
    centers.push(c);
    for (let i = 0; i < labs.length; i++) dmin[i] = Math.min(dmin[i], deltaE(labs[i], c));
  }

  const assign = new Int32Array(labs.length).fill(-1);
  for (let it = 0; it < 14; it++) {
    let moved = false;
    for (let i = 0; i < labs.length; i++) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = deltaE(labs[i], centers[c]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      if (assign[i] !== best) {
        assign[i] = best;
        moved = true;
      }
    }
    if (!moved) break;
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < labs.length; i++) {
      const s = sums[assign[i]];
      s[0] += labs[i][0];
      s[1] += labs[i][1];
      s[2] += labs[i][2];
      s[3]++;
    }
    sums.forEach((s, c) => {
      if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }

  let clusters = centers.map(() => ({ r: 0, g: 0, b: 0, n: 0 }));
  px.forEach((p, i) => {
    const s = clusters[assign[i]];
    s.r += p[0];
    s.g += p[1];
    s.b += p[2];
    s.n++;
  });
  clusters = clusters
    .filter((s) => s.n > 0)
    .map((s) => ({ rgb: [s.r / s.n, s.g / s.n, s.b / s.n], n: s.n }))
    .sort((a, b) => b.n - a.n);

  // Merge near-identical clusters.
  const merged = [];
  for (const c of clusters) {
    const lab = rgbToLab(c.rgb);
    const twin = merged.find((m) => deltaE(m.lab, lab) < 9);
    if (twin) {
      const n = twin.n + c.n;
      twin.rgb = twin.rgb.map((v, j) => (v * twin.n + c.rgb[j] * c.n) / n);
      twin.n = n;
      twin.lab = rgbToLab(twin.rgb);
    } else merged.push({ ...c, lab });
  }

  return merged
    .map((c) => ({ hex: rgbToHex(c.rgb), pct: Math.round((c.n / px.length) * 1000) / 10 }))
    .filter((c) => c.pct >= 1)
    .sort((a, b) => b.pct - a.pct);
}

const r3 = (v) => Math.round(v * 1000) / 1000;

export function imageStats(data) {
  const total = data.length / 4;
  const step = Math.max(1, Math.floor(total / 8000));
  let n = 0;
  let sumL = 0;
  let sumL2 = 0;
  let sumS = 0;
  let sumW = 0;
  let dark = 0;
  let bright = 0;
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const s = mx === 0 ? 0 : (mx - mn) / mx;
    sumL += L;
    sumL2 += L * L;
    sumS += s * (mx / 255);
    sumW += (r - b) / 255;
    if (L < 0.08) dark++;
    if (L > 0.92) bright++;
    n++;
  }
  if (!n) return null;
  const mean = sumL / n;
  return {
    brightness: r3(mean),
    contrast: r3(Math.sqrt(Math.max(0, sumL2 / n - mean * mean))),
    saturation: r3(sumS / n),
    warmth: r3(sumW / n),
    dark: r3(dark / n),
    bright: r3(bright / n),
  };
}

export const ASPECT_LABELS = ['1.33:1', '1.50:1', '1.66:1', '1.78:1', '1.85:1', '2.00:1', '2.20:1', '2.39:1', '2.76:1', '1:1 Square', 'Vertical'];

export function aspectLabel(ar) {
  if (!ar || !Number.isFinite(ar)) return null;
  if (ar < 0.95) return 'Vertical';
  if (ar < 1.15) return '1:1 Square';
  const buckets = [1.33, 1.5, 1.66, 1.78, 1.85, 2.0, 2.2, 2.39, 2.76];
  let best = 0;
  for (let i = 1; i < buckets.length; i++) if (Math.abs(buckets[i] - ar) < Math.abs(buckets[best] - ar)) best = i;
  return ASPECT_LABELS[best];
}

// Tags the app derives from pixels rather than from a human.
export function deriveTags(stats, aspect) {
  const out = { color_tone: [], key: [], aspect: [] };
  const a = aspectLabel(aspect);
  if (a) out.aspect.push(a);
  if (!stats) return out;
  const { brightness, saturation, warmth } = stats;
  // Thresholds calibrated on graded stills: median saturation (value-weighted) is ~0.10.
  out.key.push(brightness >= 0.58 ? 'High Key' : brightness <= 0.27 ? 'Low Key' : 'Mid Key');
  if (saturation < 0.022) {
    out.color_tone.push('Black & White');
    return out;
  }
  if (saturation < 0.065) out.color_tone.push('Desaturated');
  else if (saturation > 0.17) out.color_tone.push('Saturated');
  if (warmth > 0.07) out.color_tone.push('Warm');
  else if (warmth < -0.025) out.color_tone.push('Cool');
  else out.color_tone.push('Neutral');
  return out;
}

export function paletteWithLab(palette) {
  return (palette || [])
    .map((p) => {
      const rgb = hexToRgb(p.hex);
      if (!rgb) return null;
      return { hex: p.hex, pct: p.pct, lab: rgbToLab(rgb), name: colorName(rgb) };
    })
    .filter(Boolean);
}

// 0..1, 1 = identical palettes. Each color is matched to its nearest counterpart, weighted by coverage.
export function paletteSimilarity(a, b) {
  if (!a?.length || !b?.length) return 0;
  const one = (p, q) => p.reduce((s, c) => s + (c.pct / 100) * Math.min(...q.map((x) => deltaE(c.lab, x.lab))), 0);
  const wa = a.reduce((s, c) => s + c.pct, 0) / 100 || 1;
  const wb = b.reduce((s, c) => s + c.pct, 0) / 100 || 1;
  const d = (one(a, b) / wa + one(b, a) / wb) / 2;
  return Math.max(0, 1 - d / 45);
}

// Share of the frame (0-100) covered by colors within `dist` of the target.
export function colorCoverage(labPalette, targetLab, dist) {
  let pct = 0;
  for (const p of labPalette) if (deltaE(p.lab, targetLab) <= dist) pct += p.pct;
  return pct;
}
