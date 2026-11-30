import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { PrintIcon } from '../components/Icons.jsx';

const PER_PAGE = { 1: 'One per page', 2: 'Two per page', 4: 'Four per page', 6: 'Six per page' };

export default function DeckExport() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [opts, setOpts] = useState({ perPage: 2, titles: true, captions: true, pageNumbers: true, light: false, link: false });

  useEffect(() => {
    api.get(`/api/decks/${id}`).then(setData);
  }, [id]);

  if (!data) return <div className="page"><span className="spinner" /></div>;

  const pages = [];
  for (let i = 0; i < data.shots.length; i += opts.perPage) pages.push(data.shots.slice(i, i + opts.perPage));
  const set = (k) => (e) => setOpts((o) => ({ ...o, [k]: e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value) }));

  return (
    <div className={'export' + (opts.light ? ' export-light' : '')}>
      <div className="export-controls no-print">
        <Link to={`/decks/${id}`} className="link-quiet small">
          ← Back to deck
        </Link>
        <h2>Export “{data.deck.name}”</h2>
        <label className="field">
          <span>Layout</span>
          <select className="input" value={opts.perPage} onChange={set('perPage')}>
            {Object.entries(PER_PAGE).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {[
          ['titles', 'Show titles'],
          ['captions', 'Show captions'],
          ['pageNumbers', 'Show page numbers'],
          ['link', 'Show link to deck'],
          ['light', 'Light mode'],
        ].map(([k, l]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={opts[k]} onChange={set(k)} /> {l}
          </label>
        ))}
        <button className="btn btn-primary" onClick={() => window.print()}>
          <PrintIcon size={16} /> Print / Save as PDF
        </button>
        <p className="muted small">In the print dialog, choose “Save as PDF” and landscape orientation.</p>
      </div>

      <div className="export-pages">
        <section className="export-page export-cover">
          <h1>{data.deck.name}</h1>
          {data.deck.description && <p>{data.deck.description}</p>}
          <p className="export-meta">
            {data.shots.length} shots · {new Date().toLocaleDateString()}
          </p>
          {opts.link && <p className="export-meta">{window.location.origin}/decks/{id}</p>}
        </section>
        {pages.map((list, pi) => (
          <section key={pi} className={`export-page per-${opts.perPage}`}>
            <div className="export-grid">
              {list.map((s) => (
                <figure key={s.id}>
                  <div className="export-img">
                    <img src={s.src} alt={s.description} />
                  </div>
                  {(opts.titles || (opts.captions && s.caption)) && (
                    <figcaption>
                      {opts.titles && (
                        <strong>
                          {s.titleName}
                          {s.year ? ` (${s.year})` : ''}
                        </strong>
                      )}
                      {opts.captions && s.caption && <span>{s.caption}</span>}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
            {opts.pageNumbers && <div className="export-pnum">{pi + 2}</div>}
          </section>
        ))}
      </div>
    </div>
  );
}
