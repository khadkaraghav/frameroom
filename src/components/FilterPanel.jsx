import React, { useMemo, useState } from 'react';
import { ALL_CATEGORIES, FILTER_GROUPS } from '../../shared/taxonomy.js';
import ColorFilter from './ColorFilter.jsx';
import { ChevronDown, CloseIcon, SearchIcon } from './Icons.jsx';

const SHOW = 7;

function Category({ cat, facet, active, onToggle, forceOpen }) {
  const [open, setOpen] = useState(active.size > 0);
  const [all, setAll] = useState(false);
  const isOpen = open || forceOpen;
  const items = facet.filter((f) => f.count > 0 || active.has(f.value));
  if (!items.length) return null;
  const shown = all || forceOpen ? items : items.slice(0, SHOW);
  return (
    <div className={'fcat' + (isOpen ? ' open' : '')}>
      <button className="fcat-head" onClick={() => setOpen((o) => !o)} aria-expanded={isOpen}>
        <span>{cat.label}</span>
        {active.size > 0 && <span className="badge">{active.size}</span>}
        <ChevronDown size={15} className="fcat-caret" />
      </button>
      {isOpen && (
        <div className="fcat-body">
          {shown.map((f) => (
            <label key={f.value} className={'fopt' + (f.count === 0 ? ' zero' : '')}>
              <input type="checkbox" checked={active.has(f.value)} onChange={() => onToggle(cat.key, f.value)} />
              <span className="fopt-label">{f.label}</span>
              <span className="fopt-count">{f.count}</span>
            </label>
          ))}
          {!forceOpen && items.length > SHOW && (
            <button className="link-quiet small fmore" onClick={() => setAll((a) => !a)}>
              {all ? 'Show less' : `Show ${items.length - SHOW} more`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function FilterPanel({ facets, filters, onToggle, onClearAll, color, onColor, onClearColor, activeCount, onClose }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const filteredFacets = useMemo(() => {
    if (!facets) return null;
    if (!q) return facets;
    const out = {};
    for (const [k, list] of Object.entries(facets)) {
      const cat = ALL_CATEGORIES.find((c) => c.key === k);
      out[k] = cat?.label.toLowerCase().includes(q) ? list : list.filter((f) => f.label.toLowerCase().includes(q));
    }
    return out;
  }, [facets, q]);

  return (
    <aside className="fpanel">
      <div className="fpanel-head">
        <h3>Filters</h3>
        <div className="row-gap">
          {activeCount > 0 && (
            <button className="link-quiet small" onClick={onClearAll}>
              Clear all
            </button>
          )}
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Hide filters" title="Hide filters">
              <CloseIcon size={15} />
            </button>
          )}
        </div>
      </div>
      <div className="fsearch">
        <SearchIcon size={15} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search filters" aria-label="Search filters" />
      </div>
      {!q && (
        <div className="fgroup">
          <div className="fgroup-title">Color</div>
          <ColorFilter color={color.color} dist={color.dist} prop={color.prop} onChange={onColor} onClear={onClearColor} />
        </div>
      )}
      {!filteredFacets && <div className="muted small pad">Loading filters…</div>}
      {filteredFacets &&
        FILTER_GROUPS.map((g) => {
          const cats = ALL_CATEGORIES.filter((c) => c.group === g && filteredFacets[c.key]?.some((f) => f.count > 0 || filters[c.key]?.has(f.value)));
          if (!cats.length) return null;
          return (
            <div className="fgroup" key={g}>
              <div className="fgroup-title">{g}</div>
              {cats.map((c) => (
                <Category key={c.key} cat={c} facet={filteredFacets[c.key]} active={filters[c.key] || new Set()} onToggle={onToggle} forceOpen={!!q} />
              ))}
            </div>
          );
        })}
      {q && filteredFacets && !ALL_CATEGORIES.some((c) => filteredFacets[c.key]?.length) && <div className="muted small pad">No filters match “{query}”.</div>}
    </aside>
  );
}
