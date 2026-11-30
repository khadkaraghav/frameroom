// Turns a shot's tags, palette and era into a text prompt for an image or video generator (e.g. Higgsfield).
// Built only from the frame's descriptive data: no film titles or names.
import { hexToRgb, rgbToHsl, colorName } from './color.js';

const SHOT = {
  'Extreme Wide': 'extreme wide shot',
  Wide: 'wide shot',
  'Medium Wide': 'medium wide shot framed from the knees up',
  Medium: 'medium shot framed from the waist up',
  'Medium Close-Up': 'medium close-up framed from the chest up',
  'Close-Up': 'close-up',
  'Extreme Close-Up': 'extreme close-up',
  Insert: 'insert shot of a detail',
};
const ANGLE = {
  'Eye Level': 'eye-level camera',
  'Low Angle': 'low-angle camera looking up',
  'High Angle': 'high-angle camera looking down',
  Overhead: 'top-down overhead camera',
  Aerial: 'aerial drone view',
  'Dutch Angle': 'tilted Dutch angle',
};
const LENS = {
  'Ultra Wide': 'ultra-wide 14mm lens',
  Wide: 'wide 24mm lens',
  Medium: '35-50mm lens',
  'Long Lens': '85mm lens with a compressed background',
  Telephoto: '135mm telephoto lens with shallow depth of field',
  Macro: 'macro lens',
};
const FRAMING = {
  Centered: 'centered subject',
  Symmetrical: 'symmetrical composition',
  'Rule of Thirds': 'rule-of-thirds composition',
  'Left Heavy': 'subject weighted to the left',
  'Right Heavy': 'subject weighted to the right',
  Balanced: 'balanced composition',
  'Negative Space': 'generous negative space',
  'Leading Lines': 'strong leading lines',
  'Frame in Frame': 'frame-within-a-frame composition',
};
const LIGHTING = {
  'Soft Light': 'soft diffused light',
  'Hard Light': 'hard light with crisp shadows',
  'High Contrast': 'high-contrast chiaroscuro lighting',
  'Low Contrast': 'low-contrast, gentle lighting',
  Backlight: 'backlit subject',
  'Side Light': 'side light',
  'Top Light': 'top light',
  'Rim Light': 'rim light tracing the subject',
  Silhouette: 'subject in silhouette',
};
const SOURCE = {
  Daylight: 'natural daylight',
  Sunny: 'bright direct sun',
  Overcast: 'overcast sky',
  'Golden Hour': 'warm golden-hour sun',
  'Window Light': 'window light',
  Moonlight: 'cool moonlight',
  Practical: 'practical lamps in frame',
  Artificial: 'artificial studio lighting',
  Firelight: 'firelight or candlelight',
  Mixed: 'mixed light sources',
};
const TIME = { Day: 'daytime', Night: 'night', Dawn: 'dawn', Sunrise: 'sunrise', Dusk: 'dusk, blue hour', Sunset: 'sunset' };
const ATMOS = { Fog: 'fog', Haze: 'haze in the air', Rain: 'rain', Snow: 'falling snow', Smoke: 'drifting smoke' };
const PEOPLE = { None: 'no people', '1 Person': 'a single person', '2 People': 'two people', '3 People': 'three people', Group: 'a small group of people', Crowd: 'a crowd' };
const TONE = {
  'Black & White': 'black-and-white',
  Desaturated: 'desaturated, muted colors',
  Saturated: 'rich saturated colors',
  Warm: 'warm color grade',
  Cool: 'cool color grade',
  Neutral: 'neutral color balance',
};
const KEY = { 'High Key': 'bright high-key exposure', 'Low Key': 'low-key exposure with deep shadows' };
const ASPECT = {
  '1.33:1': '1.33:1 Academy-ratio frame',
  '1.50:1': '3:2 frame',
  '1.66:1': '1.66:1 frame',
  '1.78:1': '16:9 frame',
  '1.85:1': '1.85:1 widescreen frame',
  '2.00:1': '2:1 frame',
  '2.20:1': '2.20:1 widescreen frame',
  '2.39:1': '2.39:1 anamorphic widescreen frame',
  '2.76:1': '2.76:1 ultra-widescreen frame',
  '1:1 Square': 'square frame',
  Vertical: 'vertical frame',
};

const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const map = (dict, v) => arr(v).map((x) => dict[x]).filter(Boolean);
const sentence = (items) => {
  const s = items.filter(Boolean).join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
};

function describeColor(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [, s, l] = rgbToHsl(rgb);
  const name = colorName(rgb).toLowerCase();
  if (name === 'black' || name === 'white' || name === 'gray') {
    const n = l < 0.15 ? 'near-black' : l > 0.85 ? 'off-white' : l < 0.4 ? 'charcoal gray' : l > 0.65 ? 'light gray' : 'mid gray';
    return `${n} ${hex}`;
  }
  const adj = l < 0.28 ? 'deep ' : l > 0.75 ? 'pale ' : s < 0.3 ? 'muted ' : s > 0.65 ? 'vivid ' : '';
  return `${adj}${name} ${hex}`;
}

const NEUTRAL = new Set(['black', 'white', 'gray']);
const TINT = { orange: 'amber', brown: 'sepia', yellow: 'amber', red: 'rose', pink: 'rose', blue: 'blue', teal: 'cyan', green: 'green', purple: 'violet' };

// Dominant non-neutral hue of a low-saturation palette, e.g. the amber or blue tint of a silent-era print.
function tintOf(palette) {
  const counts = {};
  for (const p of palette || []) {
    const rgb = hexToRgb(p.hex);
    if (!rgb) continue;
    const n = colorName(rgb).toLowerCase();
    if (!NEUTRAL.has(n)) counts[n] = (counts[n] || 0) + p.pct;
  }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= 25 ? TINT[top[0]] || null : null;
}

function eraLook(year, mono, tint, genres) {
  const g = arr(genres).map((x) => String(x).toLowerCase());
  if (g.includes('animation')) return year >= 1990 ? '3D animated feature-film render with cinematic lighting' : 'vintage hand-drawn cel animation look';
  if (!year) return 'shot on 35mm film';
  const decade = `${Math.floor(year / 10) * 10}s`;
  const silent = 'orthochromatic film, soft halation, gentle vignette, visible film grain';
  if (year <= 1930 && mono) return `${decade} silent-era black-and-white film look, ${silent}`;
  if (year <= 1930 && tint) return `${decade} silent-era black-and-white film with a ${tint} tint, ${silent}`;
  if (year <= 1930) return `${decade} silent-era film look, ${silent}`;
  if (mono) return `${decade} classic black-and-white 35mm film look, fine grain`;
  if (year < 1970) return `${decade} vintage Technicolor film look, rich dyes, soft grain`;
  if (year < 2000) return `${decade} 35mm color film look`;
  return 'modern digital cinema look';
}

// Accepts a shot from the API (full shot) or from the server index; see promptInput* helpers below.
export function buildPrompt(input, mode = 'full') {
  const t = input.tags || {};
  const look = mode === 'look';
  const tone = arr(input.colorTone);
  const named = (input.palette || []).map((p) => hexToRgb(p.hex)).filter(Boolean).map((rgb) => colorName(rgb).toLowerCase());
  // Black-and-white if tagged so, or if every palette colour is a neutral (catches faded or slightly toned prints).
  const bw = tone.includes('Black & White') || (named.length > 0 && named.every((n) => NEUTRAL.has(n)));
  const tint = bw ? null : tintOf(input.palette);
  const out = [];

  const desc = String(input.description || '').trim().replace(/\.+$/, '');
  out.push(look ? 'Cinematic film still of [your subject]' : `Cinematic film still. ${desc ? desc[0].toUpperCase() + desc.slice(1) : 'A scene'}`);

  out.push(sentence([...map(SHOT, t.shot_type), ...map(ANGLE, t.camera_angle), ...map(LENS, t.lens)]));
  out.push(sentence(map(FRAMING, t.framing)));
  if (!look) {
    const place = [...arr(t.int_ext).map((x) => x.toLowerCase()), ...arr(t.location).map((x) => x.toLowerCase())];
    if (place.length) out.push(`Setting: ${place.join(', ')}`);
    const people = map(PEOPLE, t.people)[0];
    if (people) out.push(people === 'no people' ? 'No people in frame' : `Featuring ${people}`);
  }
  out.push(sentence([...map(LIGHTING, t.lighting), ...map(SOURCE, t.lighting_type), ...map(TIME, t.time_of_day), ...map(ATMOS, t.atmosphere)]));

  const toneWords = bw ? ['black-and-white'] : tone.filter((x) => x !== 'Black & White').map((x) => TONE[x]);
  out.push(sentence([...toneWords, ...map(KEY, input.key)]));
  const colours = [...new Set((input.palette || []).slice(0, 5).map((p) => describeColor(p.hex)).filter(Boolean))].slice(0, 4);
  if (colours.length && !bw) out.push(`Color palette: ${colours.join(', ')}`);
  if (colours.length && bw) out.push(`Tonal range: ${[...new Set(colours.map((c) => c.replace(/ #[0-9a-f]{6}$/i, '')))].join(', ')}`);

  out.push(sentence([...map(ASPECT, input.aspect), eraLook(input.year, bw, tint, input.genres)]));
  return out.filter(Boolean).join('. ') + '.';
}

// From the API's full shot object (shot modal).
export function promptInputFromShot(shot) {
  return {
    description: shot.description,
    tags: shot.tags,
    colorTone: shot.computed?.color_tone,
    key: shot.computed?.key,
    aspect: shot.computed?.aspect?.[0],
    palette: shot.palette,
    year: shot.year || shot.title?.year,
    genres: shot.title?.genres,
  };
}

// From the server's in-memory index entry.
export function promptInputFromIndex(s) {
  return {
    description: s.description,
    tags: s.tags,
    colorTone: s.facets.color_tone,
    key: s.facets.key,
    aspect: s.facets.aspect[0],
    palette: s.palette,
    year: s.title?.year,
    genres: s.title?.genres,
  };
}
