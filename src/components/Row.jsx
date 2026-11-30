import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from './Icons.jsx';

// Horizontally scrolling shelf with arrow buttons.
export default function Row({ title, viewAll, children, className = '' }) {
  const ref = useRef();
  const scroll = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <section className={'row ' + className}>
      <div className="row-head">
        <h2>{title}</h2>
        <div className="row-tools">
          {viewAll && (
            <Link to={viewAll} className="link-quiet">
              View all
            </Link>
          )}
          <button className="icon-btn round" onClick={() => scroll(-1)} aria-label="Scroll left">
            <ChevronLeft size={16} />
          </button>
          <button className="icon-btn round" onClick={() => scroll(1)} aria-label="Scroll right">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="row-track" ref={ref}>
        {children}
      </div>
    </section>
  );
}

export function RowShot({ shot, onOpen, height = 150 }) {
  return (
    <button className="row-shot" style={{ height, width: Math.round(height * (shot.aspect || 1.78)) }} onClick={() => onOpen(shot.id)}>
      <img src={shot.thumb} alt={shot.description} loading="lazy" style={{ background: shot.palette?.[0]?.hex || '#1a1a1c' }} />
      <span className="row-shot-cap">
        {shot.titleName}
        {shot.year ? ` (${shot.year})` : ''}
      </span>
    </button>
  );
}

export function TitleCard({ title, wide }) {
  return (
    <Link to={`/titles/${title.id}`} className={'title-card' + (wide ? ' wide' : '')}>
      <div className="title-card-img">
        {title.cover ? <img src={title.cover.thumb} alt="" loading="lazy" /> : <div className="title-card-empty" />}
        <span className="title-card-type">{title.type}</span>
      </div>
      <div className="title-card-body">
        <div className="title-card-name">{title.name}</div>
        <div className="muted small">
          {title.year || '—'} · {title.shotCount} shot{title.shotCount === 1 ? '' : 's'}
        </div>
      </div>
    </Link>
  );
}
