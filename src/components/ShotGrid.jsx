import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context.jsx';
import { CheckIcon, PlusIcon, SimilarIcon } from './Icons.jsx';
import DeckMenu from './DeckMenu.jsx';
import { Link } from 'react-router-dom';

const GAP = 6;

// Justified rows: every row fills the width, every image keeps its aspect ratio.
function layout(items, width, target) {
  if (!width) return [];
  const rows = [];
  let row = [];
  let sum = 0;
  for (const it of items) {
    const a = it.aspect || 1.78;
    row.push(it);
    sum += a;
    if (sum * target + GAP * (row.length - 1) >= width) {
      const h = (width - GAP * (row.length - 1)) / sum;
      rows.push({ items: row, h });
      row = [];
      sum = 0;
    }
  }
  if (row.length) rows.push({ items: row, h: Math.min(target, (width - GAP * (row.length - 1)) / sum), last: true });
  return rows;
}

export function ShotTile({ shot, h, w, selectable, selected, onToggle }) {
  const { openShot } = useApp();
  const [loaded, setLoaded] = useState(false);
  const [menu, setMenu] = useState(false);
  const click = (e) => {
    if (selectable) {
      e.preventDefault();
      onToggle(shot.id);
    } else openShot(shot.id);
  };
  return (
    <div className={'tile' + (selected ? ' tile-selected' : '') + (menu ? ' tile-menu-open' : '')} style={{ width: w, height: h }}>
      <button className="tile-hit" onClick={click} aria-label={`${shot.titleName}${shot.year ? ` (${shot.year})` : ''}: ${shot.description}`}>
        <img
          src={shot.thumb}
          alt=""
          loading="lazy"
          className={loaded ? 'is-loaded' : ''}
          style={{ background: shot.palette?.[0]?.hex || '#1a1a1c' }}
          onLoad={() => setLoaded(true)}
        />
      </button>
      {selectable ? (
        <span className="tile-check">{selected && <CheckIcon size={14} />}</span>
      ) : (
        <>
          <div className="tile-meta">
            <span className="tile-title">
              {shot.titleName}
              {shot.year ? <span className="muted"> ({shot.year})</span> : null}
            </span>
          </div>
          <div className="tile-actions">
            <Link className="tile-btn" to={`/shots?similar=${shot.id}`} title="Similar shots" aria-label="Similar shots">
              <SimilarIcon size={15} />
            </Link>
            <button
              className="tile-btn"
              title="Add to deck"
              aria-label="Add to deck"
              onClick={(e) => {
                e.stopPropagation();
                setMenu((m) => !m);
              }}
            >
              <PlusIcon size={16} />
            </button>
            {menu && <DeckMenu shotIds={[shot.id]} onClose={() => setMenu(false)} />}
          </div>
        </>
      )}
    </div>
  );
}

export default function ShotGrid({ shots, rowHeight = 210, selectable, selected, onToggle }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries[0].contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = useMemo(() => layout(shots, width, rowHeight), [shots, width, rowHeight]);
  return (
    <div className="grid" ref={ref}>
      {rows.map((row, i) => (
        <div className="grid-row" key={i} style={{ height: row.h }}>
          {row.items.map((s) => (
            <ShotTile key={s.id} shot={s} h={row.h} w={(s.aspect || 1.78) * row.h} selectable={selectable} selected={selected?.has(s.id)} onToggle={onToggle} />
          ))}
        </div>
      ))}
    </div>
  );
}
