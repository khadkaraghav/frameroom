import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CloseIcon, PauseIcon, PlayIcon } from './Icons.jsx';

export default function Slideshow({ shots, start = 0, onClose, interval = 5000 }) {
  const [i, setI] = useState(Math.min(start, shots.length - 1));
  const [playing, setPlaying] = useState(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const n = shots.length;
  const step = useCallback((d) => setI((x) => (x + d + n) % n), [n]);

  useEffect(() => {
    if (!playing || n < 2) return;
    const t = setTimeout(() => step(1), interval);
    return () => clearTimeout(t);
  }, [playing, i, step, n, interval]);

  useEffect(() => {
    document.body.classList.add('no-scroll');
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [onClose, step]);

  useEffect(() => {
    // preload the next frame
    const nxt = shots[(i + 1) % n];
    if (nxt) new Image().src = nxt.src;
  }, [i, shots, n]);

  if (!n) return null;
  const s = shots[i];
  return (
    <div className="slideshow" role="dialog" aria-label="Slideshow">
      <img key={s.id} src={s.src} alt={s.description} className="slide-img" style={{ backgroundImage: `url(${s.thumb})` }} />
      <div className="slide-caption">
        <strong>
          {s.titleName}
          {s.year ? ` (${s.year})` : ''}
        </strong>
        {s.caption ? <span>{s.caption}</span> : <span className="muted">{s.description}</span>}
      </div>
      <div className="slide-controls">
        <button className="icon-btn round" onClick={() => step(-1)} aria-label="Previous">
          <ChevronLeft />
        </button>
        <button className="icon-btn round" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button className="icon-btn round" onClick={() => step(1)} aria-label="Next">
          <ChevronRight />
        </button>
        <span className="muted small">
          {i + 1} / {n}
        </span>
      </div>
      <button className="icon-btn round slide-close" onClick={onClose} aria-label="Close slideshow">
        <CloseIcon />
      </button>
    </div>
  );
}
