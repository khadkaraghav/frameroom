import React, { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useApp } from '../context.jsx';
import { LIBRARIES } from '../../shared/taxonomy.js';
import { Logo, UploadIcon } from './Icons.jsx';

export default function Header() {
  const { analysis } = useApp();
  const { pathname, search } = useLocation();
  const lib = pathname === '/shots' ? new URLSearchParams(search).get('lib') : null;
  const [atTop, setAtTop] = useState(true);
  useEffect(() => {
    const onScroll = () => setAtTop(window.scrollY < 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [pathname]);
  if (pathname.endsWith('/export')) return null;
  const pct = analysis.total ? Math.round((analysis.done / analysis.total) * 100) : 0;
  const overHero = (pathname === '/' || pathname.startsWith('/titles/')) && atTop;
  return (
    <header className={'hdr' + (overHero ? ' hdr-overlay' : '')}>
      <Link to="/" className="logo" aria-label="Frameroom home">
        <Logo />
        <span>FRAMEROOM</span>
      </Link>
      <nav className="hdr-nav">
        <NavLink to="/" end>
          Discover
        </NavLink>
        {LIBRARIES.map((l) => (
          <Link key={l.key} to={`/shots?lib=${l.key}`} className={lib === l.key ? 'active' : ''} aria-current={lib === l.key ? 'page' : undefined}>
            {l.label}
          </Link>
        ))}
        <NavLink to="/titles">Titles</NavLink>
        <NavLink to="/decks">Decks</NavLink>
      </nav>
      <div className="hdr-right">
        {analysis.running && (
          <span className="pill pill-progress" title="Reading colors from frames so color search works">
            <span className="pill-bar" style={{ width: pct + '%' }} />
            <span className="pill-text">
              Analyzing colors {analysis.done}/{analysis.total}
            </span>
          </span>
        )}
        <Link to="/upload" className="btn btn-primary btn-sm">
          <UploadIcon size={16} /> Add frames
        </Link>
      </div>
    </header>
  );
}
