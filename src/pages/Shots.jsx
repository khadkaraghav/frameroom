import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import { CATEGORY_BY_KEY, cleanLibrary } from '../../shared/taxonomy.js';
import SearchBar from '../components/SearchBar.jsx';
import LibraryTabs from '../components/LibraryTabs.jsx';
import FilterPanel from '../components/FilterPanel.jsx';
import ShotGrid from '../components/ShotGrid.jsx';
import Slideshow from '../components/Slideshow.jsx';
import DeckMenu from '../components/DeckMenu.jsx';
import { CloseIcon, FilterIcon, SelectIcon, SlideshowIcon, ChevronDown, PromptIcon } from '../components/Icons.jsx';
import { copyPromptsFor } from '../components/PromptPanel.jsx';

const UI_PARAMS = ['shot', 'size', 'group', 'panel'];
// Filters that describe a title or a wedding, so they rarely carry over from one library to the other.
const LIBRARY_FILTERS = ['wedding_shot', 'title_type', 'genre', 'decade', 'title', 'director', 'cinematographer'];
const SIZES = { s: 140, m: 210, l: 320 };
const SORTS = [
  ['relevance', 'Best match'],
  ['popular', 'Most popular'],
  ['newest', 'Release date (newest first)'],
  ['oldest', 'Release date (oldest first)'],
  ['recent', 'Recently added'],
  ['random', 'Random'],
];

export default function Shots() {
  const [params, setParams] = useSearchParams();
  const { setNavList, libraryVersion, toast } = useApp();
  const [result, setResult] = useState(null);
  const [shots, setShots] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [deckMenu, setDeckMenu] = useState(false);
  const [slideshow, setSlideshow] = useState(false);
  const sentinel = useRef();
  const reqId = useRef(0);

  const size = params.get('size') || 'm';
  const group = params.get('group') === '1';
  const [narrow] = useState(() => window.matchMedia('(max-width: 860px)').matches);
  const panelOpen = params.has('panel') ? params.get('panel') !== '0' : !narrow;
  const setPanel = (open) => update((p) => p.set('panel', open ? '1' : '0'), { keepShot: true });

  // Query string sent to the API (everything except view-only params).
  const apiQS = useMemo(() => {
    const p = new URLSearchParams(params);
    UI_PARAMS.forEach((k) => p.delete(k));
    return p.toString();
  }, [params]);

  const filters = useMemo(() => {
    const out = {};
    for (const raw of params.getAll('f')) {
      const i = raw.indexOf('~');
      if (i < 1) continue;
      (out[raw.slice(0, i)] ||= new Set()).add(raw.slice(i + 1));
    }
    return out;
  }, [params]);

  const fetchPage = useCallback(
    async (pg) => {
      const id = ++reqId.current;
      setLoading(true);
      try {
        const sep = apiQS ? '&' : '';
        const data = await api.get(`/api/shots?${apiQS}${sep}page=${pg}&limit=60`);
        if (id !== reqId.current) return;
        setError('');
        setResult(data);
        setShots((prev) => (pg === 1 ? data.shots : [...prev, ...data.shots]));
        setPage(pg);
      } catch (e) {
        if (id === reqId.current) setError(e.message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [apiQS],
  );

  useEffect(() => {
    fetchPage(1);
    window.scrollTo({ top: 0 });
  }, [fetchPage, libraryVersion]);

  const ordered = useMemo(() => {
    if (!group) return shots;
    const by = new Map();
    for (const s of shots) {
      if (!by.has(s.titleId)) by.set(s.titleId, []);
      by.get(s.titleId).push(s);
    }
    return [...by.values()];
  }, [shots, group]);

  useEffect(() => setNavList((group ? ordered.flat() : shots).map((s) => s.id)), [shots, ordered, group, setNavList]);

  // Infinite scroll
  const hasMore = result && page < result.pages;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && !loading && fetchPage(page + 1), { rootMargin: '900px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loading, page, fetchPage]);

  const update = (mutate, { keepShot = false } = {}) => {
    const p = new URLSearchParams(params);
    mutate(p);
    if (!keepShot) p.delete('shot');
    setParams(p);
  };

  const toggleFilter = (key, value) =>
    update((p) => {
      const token = `${key}~${value}`;
      const all = p.getAll('f');
      p.delete('f');
      (all.includes(token) ? all.filter((x) => x !== token) : [...all, token]).forEach((x) => p.append('f', x));
    });

  const lib = cleanLibrary(params.get('lib'));
  const setLibrary = (key) =>
    update((p) => {
      key ? p.set('lib', key) : p.delete('lib');
      if (!key) return;
      const keep = p.getAll('f').filter((x) => !LIBRARY_FILTERS.includes(x.split('~')[0]));
      p.delete('f');
      keep.forEach((x) => p.append('f', x));
    });

  const clearAll = () =>
    update((p) => {
      ['f', 'color', 'dist', 'prop', 'similar', 'pal', 'br', 'sat', 'con', 'q'].forEach((k) => p.delete(k));
    });

  const setColor = ({ color, dist, prop }) =>
    update((p) => {
      p.set('color', color);
      p.set('dist', dist);
      p.set('prop', prop);
    });
  const clearColor = () => update((p) => ['color', 'dist', 'prop'].forEach((k) => p.delete(k)));

  const q = params.get('q') || '';
  const sort = params.get('sort') || (result?.sort ?? 'popular');
  const color = { color: params.get('color'), dist: params.get('dist'), prop: params.get('prop') };
  const similar = params.get('similar');
  const imageSearch = params.get('pal');
  const activeCount = params.getAll('f').length + (color.color ? 1 : 0) + (similar ? 1 : 0) + (imageSearch ? 1 : 0) + (q ? 1 : 0);
  const imagePreview = imageSearch ? sessionStorage.getItem('frameroom:image-search') : null;

  const chips = [];
  if (q) chips.push({ key: 'q', label: `“${q}”`, remove: () => update((p) => p.delete('q')) });
  if (similar) chips.push({ key: 'sim', label: 'Similar to a shot', remove: () => update((p) => p.delete('similar')) });
  if (imageSearch) chips.push({ key: 'img', label: 'Similar to your image', remove: () => update((p) => ['pal', 'br', 'sat', 'con'].forEach((k) => p.delete(k))) });
  if (color.color)
    chips.push({ key: 'color', label: <><span className="dot" style={{ background: '#' + color.color }} /> Color #{color.color}</>, remove: clearColor });
  for (const [key, set] of Object.entries(filters))
    for (const v of set) {
      const label = key === 'title' ? result?.facets?.title?.find((f) => f.value === v)?.label || 'Title' : v;
      chips.push({ key: key + v, label: `${CATEGORY_BY_KEY[key]?.label || key}: ${label}`, remove: () => toggleFilter(key, v) });
    }

  const toggleSel = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const countLine = result
    ? activeCount
      ? `Showing ${result.total} shot${result.total === 1 ? '' : 's'} from ${result.titleCount} title${result.titleCount === 1 ? '' : 's'}`
      : `Showing all ${result.libraryTotal} shots from ${result.libraryTitles} titles`
    : 'Loading…';

  return (
    <div className={'shots-page' + (panelOpen ? '' : ' panel-closed')}>
      {panelOpen && (
        <FilterPanel
          facets={result?.facets}
          filters={filters}
          onToggle={toggleFilter}
          onClearAll={clearAll}
          color={color}
          onColor={setColor}
          onClearColor={clearColor}
          activeCount={activeCount}
          onClose={() => setPanel(false)}
        />
      )}
      <div className="shots-main">
        <LibraryTabs value={lib} counts={result?.libraries} onChange={setLibrary} />
        <div className="toolbar">
          <button className={'btn btn-sm' + (panelOpen ? ' active' : '')} onClick={() => setPanel(!panelOpen)}>
            <FilterIcon size={16} /> Filters{activeCount ? ` (${activeCount})` : ''}
          </button>
          <div className="toolbar-search">
            <SearchBar variant="compact" initial={q} onSearch={(v) => update((p) => (v ? p.set('q', v) : p.delete('q')))} />
          </div>
          <label className="select">
            <span className="sr-only">Sort</span>
            <select value={sort} onChange={(e) => update((p) => p.set('sort', e.target.value))}>
              {SORTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          <div className="seg" role="group" aria-label="Thumbnail size">
            {Object.keys(SIZES).map((k) => (
              <button key={k} className={size === k ? 'on' : ''} onClick={() => update((p) => p.set('size', k), { keepShot: true })} title={{ s: 'Small', m: 'Medium', l: 'Large' }[k] + ' thumbnails'}>
                {k.toUpperCase()}
              </button>
            ))}
          </div>
          <button className={'btn btn-sm' + (group ? ' active' : '')} onClick={() => update((p) => (group ? p.delete('group') : p.set('group', '1')), { keepShot: true })}>
            Group by title
          </button>
          <button
            className={'btn btn-sm' + (selectMode ? ' active' : '')}
            onClick={() => {
              setSelectMode((m) => !m);
              setSelected(new Set());
            }}
          >
            <SelectIcon size={16} /> Select
          </button>
          <button className="btn btn-sm" onClick={() => setSlideshow(true)} disabled={!shots.length}>
            <SlideshowIcon size={16} /> Slideshow
          </button>
        </div>

        <div className="results-line">
          {imagePreview && <img src={imagePreview} alt="Your reference" className="ref-thumb" />}
          <span>{countLine}</span>
          {chips.map((c) => (
            <button key={c.key} className="chip chip-active" onClick={c.remove} title="Remove filter">
              {c.label} <CloseIcon size={12} />
            </button>
          ))}
          {chips.length > 1 && (
            <button className="link-quiet small" onClick={clearAll}>
              Clear all
            </button>
          )}
        </div>

        {error && (
          <div className="state">
            <h3>We couldn't load these shots</h3>
            <p className="muted">{error}</p>
            <button className="btn" onClick={() => fetchPage(1)}>
              Retry
            </button>
          </div>
        )}

        {!error && result && result.total === 0 && (
          <div className="state">
            <h3>No shots found</h3>
            <p className="muted">Try removing some filters, widening the color distance, or describing the shot differently.</p>
            <button className="btn" onClick={clearAll}>
              Clear filters
            </button>
          </div>
        )}

        {group
          ? ordered.map((list) => (
              <section key={list[0].titleId} className="group">
                <Link to={`/titles/${list[0].titleId}`} className="group-head">
                  {list[0].titleName} {list[0].year && <span className="muted">({list[0].year})</span>}
                  <span className="muted small"> · {list.length}</span>
                </Link>
                <ShotGrid shots={list} rowHeight={SIZES[size]} selectable={selectMode} selected={selected} onToggle={toggleSel} />
              </section>
            ))
          : shots.length > 0 && <ShotGrid shots={shots} rowHeight={SIZES[size]} selectable={selectMode} selected={selected} onToggle={toggleSel} />}

        <div ref={sentinel} className="sentinel">
          {loading && <span className="spinner" aria-label="Loading" />}
        </div>
      </div>

      {selectMode && (
        <div className="select-bar">
          <span>
            {selected.size} shot{selected.size === 1 ? '' : 's'} selected
          </span>
          <button className="link-quiet small" onClick={() => setSelected(new Set(shots.map((s) => s.id)))}>
            Select all loaded
          </button>
          <button className="link-quiet small" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <button
            className="btn btn-sm"
            disabled={!selected.size}
            title="Copy a prompt for each selected shot"
            onClick={() => copyPromptsFor(shots.filter((s) => selected.has(s.id)), 'full', toast).catch((e) => toast(e.message, { tone: 'error' }))}
          >
            <PromptIcon size={15} /> Copy prompts
          </button>
          <div className="menu-anchor">
            <button className="btn btn-primary btn-sm" disabled={!selected.size} onClick={() => setDeckMenu((m) => !m)}>
              Add to deck
            </button>
            {deckMenu && (
              <DeckMenu
                shotIds={[...selected]}
                onClose={() => setDeckMenu(false)}
                onChange={() => {
                  setSelected(new Set());
                  setSelectMode(false);
                }}
                align="up"
              />
            )}
          </div>
          <button className="icon-btn" onClick={() => setSelectMode(false)} aria-label="Exit select mode">
            <CloseIcon size={16} />
          </button>
        </div>
      )}

      {slideshow && <Slideshow shots={group ? ordered.flat() : shots} onClose={() => setSlideshow(false)} />}
    </div>
  );
}
