import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import { cleanLibrary } from '../../shared/taxonomy.js';
import LibraryTabs from '../components/LibraryTabs.jsx';
import { TitleCard } from '../components/Row.jsx';
import { ChevronDown, GridIcon, ListIcon, SearchIcon } from '../components/Icons.jsx';

const SORTS = [
  ['popular', 'Most popular'],
  ['newest', 'Release date (newest first)'],
  ['oldest', 'Release date (oldest first)'],
  ['az', 'Alphabetical A–Z'],
  ['za', 'Alphabetical Z–A'],
  ['recent', 'Recently added'],
];

export default function Titles() {
  const [params, setParams] = useSearchParams();
  const { libraryVersion } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState(params.get('q') || '');
  const sort = params.get('sort') || 'popular';
  const type = params.get('type') || '';
  const lib = cleanLibrary(params.get('lib'));
  const view = params.get('view') || 'grid';

  useEffect(() => {
    const p = new URLSearchParams({ sort });
    if (lib) p.set('lib', lib);
    if (type) p.set('type', type);
    if (params.get('q')) p.set('q', params.get('q'));
    api
      .get('/api/titles?' + p)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [params, sort, type, lib, libraryVersion]);

  const set = (k, v) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    setParams(p, { replace: true });
  };

  const setLibrary = (key) => {
    const p = new URLSearchParams(params);
    key ? p.set('lib', key) : p.delete('lib');
    p.delete('type');
    setParams(p, { replace: true });
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Titles</h1>
          <p className="muted">{data ? `${data.total} title${data.total === 1 ? '' : 's'} in your library` : ' '}</p>
        </div>
        <Link to="/upload" className="btn">
          New title
        </Link>
      </div>
      <LibraryTabs value={lib} counts={data?.libraries} onChange={setLibrary} />
      <div className="toolbar">
        <form
          className="search search-compact"
          onSubmit={(e) => {
            e.preventDefault();
            set('q', q.trim());
          }}
        >
          <SearchIcon size={17} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, directors, cinematographers" aria-label="Search titles" />
        </form>
        <label className="select">
          <select value={sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort titles">
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        <div className="seg" role="group" aria-label="View">
          <button className={view === 'grid' ? 'on' : ''} onClick={() => set('view', '')} title="Thumbnails">
            <GridIcon size={15} />
          </button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => set('view', 'list')} title="List">
            <ListIcon size={15} />
          </button>
        </div>
      </div>
      {data?.types?.length > 1 && (
        <div className="chips type-chips">
          <button className={'chip' + (!type ? ' chip-on' : '')} onClick={() => set('type', '')}>
            All
          </button>
          {data.types.map((t) => (
            <button key={t} className={'chip' + (type === t ? ' chip-on' : '')} onClick={() => set('type', t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div className="state">
          <h3>Unable to load titles</h3>
          <p className="muted">{error}</p>
        </div>
      )}
      {data && !data.titles.length && (
        <div className="state">
          <h3>No titles found</h3>
          <p className="muted">Try a different search, or add your own frames.</p>
        </div>
      )}
      {data && view === 'grid' && (
        <div className="title-grid">
          {data.titles.map((t) => (
            <TitleCard key={t.id} title={t} wide />
          ))}
        </div>
      )}
      {data && view === 'list' && (
        <table className="table">
          <thead>
            <tr>
              <th />
              <th>Name</th>
              <th>Year</th>
              <th>Type</th>
              <th>Director</th>
              <th>Cinematographer</th>
              <th className="num">Shots</th>
            </tr>
          </thead>
          <tbody>
            {data.titles.map((t) => (
              <tr key={t.id}>
                <td className="table-thumb">{t.cover && <img src={t.cover.thumb} alt="" loading="lazy" />}</td>
                <td>
                  <Link to={`/titles/${t.id}`}>{t.name}</Link>
                </td>
                <td>{t.year || '—'}</td>
                <td>{t.type}</td>
                <td>{t.director || '—'}</td>
                <td>{t.cinematographer || '—'}</td>
                <td className="num">{t.shotCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
