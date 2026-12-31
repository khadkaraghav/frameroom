import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import SearchBar from '../components/SearchBar.jsx';
import Row, { RowShot, TitleCard } from '../components/Row.jsx';

const TAG_TABS = [
  { key: 'searches', label: 'Searches', link: (v) => `/shots?q=${encodeURIComponent(v)}` },
  { key: 'director', label: 'Directors', link: (v) => `/shots?f=${encodeURIComponent('director~' + v)}` },
  { key: 'cinematographer', label: 'Cinematographers', link: (v) => `/shots?f=${encodeURIComponent('cinematographer~' + v)}` },
  { key: 'location', label: 'Locations', link: (v) => `/shots?f=${encodeURIComponent('location~' + v)}` },
  { key: 'lighting', label: 'Lighting', link: (v) => `/shots?q=${encodeURIComponent(v)}` },
];

export default function Discover() {
  const { libraryVersion, openShot, setNavList } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [hero, setHero] = useState(0);
  const [tab, setTab] = useState('location');

  useEffect(() => {
    api
      .get('/api/discover')
      .then((d) => {
        setData(d);
        setError('');
        if (d.topTags.searches.length && tab === 'location') setTab('searches');
      })
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryVersion]);

  useEffect(() => {
    if (!data?.heroes?.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setHero((h) => (h + 1) % data.heroes.length), 8000);
    return () => clearInterval(t);
  }, [data]);

  const open = (list) => (id) => {
    setNavList(list.map((s) => s.id));
    openShot(id);
  };

  if (error)
    return (
      <div className="state page">
        <h3>We couldn't load Discover</h3>
        <p className="muted">{error}</p>
        <button className="btn" onClick={() => window.location.reload()}>
          Retry
        </button>
      </div>
    );

  const heroShot = data?.heroes?.[hero];

  return (
    <div className="discover">
      <section className="hero">
        <div className="hero-media">
          {data?.heroes?.map((s, i) => (
            <img key={s.id} src={s.src} alt="" className={i === hero ? 'on' : ''} loading={i === 0 ? 'eager' : 'lazy'} />
          ))}
          <div className="hero-shade" />
        </div>
        <div className="hero-content">
          <h1>Every frame worth stealing from.</h1>
          <p className="hero-sub">A searchable library of cinematic stills, tagged by shot, light, color and place, plus your own frames.</p>
          <SearchBar variant="hero" />
          <div className="hero-examples">
            {data?.examples?.slice(0, 4).map((q) => (
              <Link key={q} to={`/shots?q=${encodeURIComponent(q)}`} className="chip chip-glass">
                {q}
              </Link>
            ))}
          </div>
        </div>
        {heroShot && (
          <button className="hero-credit" onClick={() => open(data.heroes)(heroShot.id)}>
            {heroShot.titleName} <span className="muted">({heroShot.year})</span>
          </button>
        )}
      </section>

      {!data && <div className="discover-skeleton" />}

      {data && (
        <div className="discover-body">
          <section className="section lib-cards">
            {data.libraries.map((l) => (
              <Link key={l.key} to={`/shots?lib=${l.key}`} className="lib-card">
                <div className="lib-card-thumbs">
                  {l.thumbs.map((t) => (
                    <img key={t.id} src={t.thumb} alt="" />
                  ))}
                </div>
                <div className="lib-card-foot">
                  <h2>{l.label}</h2>
                  <span className="muted small">
                    {l.shots.toLocaleString()} shots from {l.titles.toLocaleString()} titles
                  </span>
                </div>
              </Link>
            ))}
          </section>

          <Row title="Recently added" viewAll="/shots?sort=recent">
            {data.recent.map((s) => (
              <RowShot key={s.id} shot={s} onOpen={open(data.recent)} height={160} />
            ))}
          </Row>

          <Row title="Trending titles" viewAll="/titles">
            {data.trendingTitles.map((t) => (
              <TitleCard key={t.id} title={t} />
            ))}
          </Row>

          <section className="section">
            <div className="section-head">
              <h2>Trending colors</h2>
              {data.stats.analyzed < data.stats.shots && <span className="muted small">Reading colors from {data.stats.shots - data.stats.analyzed} frames…</span>}
            </div>
            <div className="color-tiles">
              {data.colors.map((c) => (
                <Link key={c.name} to={`/shots?color=${(c.sample || c.hex).slice(1)}&dist=22&prop=10`} className="color-tile">
                  <div className="color-tile-thumbs">
                    {c.thumbs.map((t) => (
                      <img key={t.id} src={t.thumb} alt="" loading="lazy" />
                    ))}
                  </div>
                  <div className="color-tile-foot">
                    <span className="dot" style={{ background: c.sample || c.hex }} />
                    <span>{c.name}</span>
                    <span className="muted small">{c.count}</span>
                  </div>
                </Link>
              ))}
              {!data.colors.length && <p className="muted">Colors appear here once frames have been analyzed.</p>}
            </div>
          </section>

          <section className="section search-pitch">
            <div>
              <h2>Describe the shot you need.</h2>
              <p className="muted">Plain-language search reads descriptions, tags, credits and colors together, so you can type what you picture.</p>
            </div>
            <div className="chips">
              {data.examples.map((q) => (
                <Link key={q} to={`/shots?q=${encodeURIComponent(q)}`} className="chip chip-lg">
                  “{q}”
                </Link>
              ))}
            </div>
          </section>

          {data.featured && (
            <section className="section featured">
              <div className="featured-copy">
                <span className="eyebrow">Featured title</span>
                <h2>
                  {data.featured.name} <span className="muted">({data.featured.year})</span>
                </h2>
                <p className="muted small">
                  {data.featured.type} · Directed by {data.featured.director || '—'} · Cinematography by {data.featured.cinematographer || '—'}
                </p>
                <p>{data.featured.synopsis}</p>
                <div className="row-gap">
                  <Link to={`/titles/${data.featured.id}`} className="btn btn-primary">
                    View title
                  </Link>
                  <Link to={`/shots?f=${encodeURIComponent('title~' + data.featured.id)}`} className="btn">
                    Browse {data.featured.shotCount} shots
                  </Link>
                </div>
              </div>
              <div className="featured-grid">
                {data.featured.shots.map((s) => (
                  <button key={s.id} onClick={() => open(data.featured.shots)(s.id)}>
                    <img src={s.thumb} alt={s.description} loading="lazy" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="section">
            <div className="section-head">
              <h2>Top tags</h2>
              <div className="tabs" role="tablist">
                {TAG_TABS.map((t) => (
                  <button key={t.key} role="tab" aria-selected={tab === t.key} className={'tab' + (tab === t.key ? ' on' : '')} onClick={() => setTab(t.key)}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="chips">
              {(data.topTags[tab] || []).map((t) => (
                <Link key={t.value} to={TAG_TABS.find((x) => x.key === tab).link(t.value)} className="chip chip-lg">
                  {t.value} <span className="muted">{t.count}</span>
                </Link>
              ))}
              {!data.topTags[tab]?.length && <p className="muted">Nothing here yet. Searches you run will show up in this list.</p>}
            </div>
          </section>

          <footer className="foot">
            <span>
              {data.stats.shots} shots from {data.stats.titles} titles
            </span>
            <span className="muted">
              Film frames come from US public-domain and Creative Commons films on{' '}
              <a href="https://commons.wikimedia.org" target="_blank" rel="noreferrer">
                Wikimedia Commons
              </a>
              ; each frame shows its licence and source.
            </span>
          </footer>
        </div>
      )}
    </div>
  );
}
