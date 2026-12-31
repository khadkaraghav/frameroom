import { ASPECT_LABELS } from './color.js';

// Hand-applied tags. `single` categories hold one value per shot.
export const WEDDING_SHOTS = ['Couple', 'Bride & Groom', 'Bride Solo', 'Bride Details', 'Groom Solo', 'Groom Details'];

export const TAG_CATEGORIES = [
  { key: 'wedding_shot', label: 'Wedding Shot', group: 'Wedding', values: WEDDING_SHOTS },
  { key: 'shot_type', label: 'Shot Type', group: 'Camera', single: true, values: ['Extreme Wide', 'Wide', 'Medium Wide', 'Medium', 'Medium Close-Up', 'Close-Up', 'Extreme Close-Up', 'Insert'] },
  { key: 'camera_angle', label: 'Camera Angle', group: 'Camera', single: true, values: ['Eye Level', 'Low Angle', 'High Angle', 'Overhead', 'Aerial', 'Dutch Angle'] },
  { key: 'lens', label: 'Lens Size', group: 'Camera', single: true, values: ['Ultra Wide', 'Wide', 'Medium', 'Long Lens', 'Telephoto', 'Macro'] },
  { key: 'framing', label: 'Composition', group: 'Camera', values: ['Centered', 'Symmetrical', 'Rule of Thirds', 'Left Heavy', 'Right Heavy', 'Balanced', 'Negative Space', 'Leading Lines', 'Frame in Frame'] },
  { key: 'lighting', label: 'Lighting', group: 'Lighting', values: ['Soft Light', 'Hard Light', 'High Contrast', 'Low Contrast', 'Backlight', 'Side Light', 'Top Light', 'Rim Light', 'Silhouette'] },
  { key: 'lighting_type', label: 'Light Source', group: 'Lighting', values: ['Daylight', 'Sunny', 'Overcast', 'Golden Hour', 'Window Light', 'Moonlight', 'Practical', 'Artificial', 'Firelight', 'Mixed'] },
  { key: 'time_of_day', label: 'Time of Day', group: 'Setting', single: true, values: ['Day', 'Night', 'Dawn', 'Sunrise', 'Dusk', 'Sunset'] },
  { key: 'int_ext', label: 'Interior / Exterior', group: 'Setting', single: true, values: ['Interior', 'Exterior'] },
  { key: 'location', label: 'Location', group: 'Setting', values: ['City', 'Street', 'Architecture', 'Station', 'Bridge', 'Road', 'Home', 'Bedroom', 'Office', 'Workshop', 'Concert', 'Venue', 'Coast', 'Ocean', 'Lake', 'River', 'Forest', 'Field', 'Mountains', 'Desert', 'Snow', 'Sky'] },
  { key: 'atmosphere', label: 'Weather & Atmosphere', group: 'Setting', values: ['Fog', 'Haze', 'Rain', 'Snow', 'Smoke'] },
  { key: 'people', label: 'Number of People', group: 'Subject', single: true, values: ['None', '1 Person', '2 People', '3 People', 'Group', 'Crowd'] },
];

// Derived from pixels.
export const COMPUTED_CATEGORIES = [
  { key: 'color_tone', label: 'Color Tone', group: 'Color', computed: true, values: ['Warm', 'Cool', 'Neutral', 'Saturated', 'Desaturated', 'Black & White'] },
  { key: 'key', label: 'Exposure Key', group: 'Lighting', computed: true, values: ['High Key', 'Mid Key', 'Low Key'] },
  { key: 'aspect', label: 'Aspect Ratio', group: 'Format', computed: true, values: ASPECT_LABELS },
];

// Inherited from the shot's title. Values are discovered from the library.
export const TITLE_CATEGORIES = [
  { key: 'title_type', label: 'Media Type', group: 'Title' },
  { key: 'genre', label: 'Genre', group: 'Title' },
  { key: 'decade', label: 'Decade', group: 'Title' },
  { key: 'title', label: 'Title', group: 'Title' },
  { key: 'director', label: 'Director', group: 'Credits' },
  { key: 'cinematographer', label: 'Cinematographer', group: 'Credits' },
];

export const ALL_CATEGORIES = [...TAG_CATEGORIES, ...COMPUTED_CATEGORIES, ...TITLE_CATEGORIES];
export const CATEGORY_BY_KEY = Object.fromEntries(ALL_CATEGORIES.map((c) => [c.key, c]));
export const FILTER_GROUPS = ['Wedding', 'Camera', 'Lighting', 'Color', 'Setting', 'Subject', 'Format', 'Title', 'Credits'];

export const TITLE_TYPES = ['Feature Film', 'Short Film', 'TV Series', 'Documentary', 'Music Video', 'Commercial', 'Wedding Film', 'Personal'];

// The two halves of the library. A title's type decides where it goes: anything that isn't a wedding film counts as a movie.
export const LIBRARIES = [
  { key: 'weddings', label: 'Weddings' },
  { key: 'movies', label: 'Movies' },
];
export const libraryOf = (titleType) => (titleType === 'Wedding Film' ? 'weddings' : 'movies');
export const cleanLibrary = (v) => (LIBRARIES.some((l) => l.key === v) ? v : '');

// Validates and cleans a tags object coming from a client.
export function cleanTags(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const c of TAG_CATEGORIES) {
    let v = input[c.key];
    if (v == null) continue;
    v = (Array.isArray(v) ? v : [v]).filter((x) => c.values.includes(x));
    if (c.single) v = v.slice(0, 1);
    if (v.length) out[c.key] = c.single ? v[0] : [...new Set(v)];
  }
  if (Array.isArray(input.keywords)) {
    const kw = input.keywords
      .map((k) => String(k).trim().toLowerCase().slice(0, 40))
      .filter(Boolean);
    if (kw.length) out.keywords = [...new Set(kw)].slice(0, 25);
  }
  return out;
}

export function tagValues(tags, key) {
  const v = tags?.[key];
  return Array.isArray(v) ? v : v ? [v] : [];
}
