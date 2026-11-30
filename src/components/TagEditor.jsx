import React, { useState } from 'react';
import { TAG_CATEGORIES } from '../../shared/taxonomy.js';

// Chip editor for every hand-applied tag category.
// stateOf(key, value) -> 'on' | 'partial' | 'off';  onToggle(key, value, category)
export default function TagEditor({ stateOf, onToggle, keywords, onKeywords, compact }) {
  const [kw, setKw] = useState('');
  const addKeywords = (e) => {
    e.preventDefault();
    const list = kw
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    if (list.length) onKeywords([...new Set([...(keywords || []), ...list])]);
    setKw('');
  };
  return (
    <div className={'tag-editor' + (compact ? ' compact' : '')}>
      {TAG_CATEGORIES.map((c) => (
        <div className="tag-editor-group" key={c.key}>
          <div className="tag-editor-label">
            {c.label}
            {c.single && <span className="muted small"> · pick one</span>}
          </div>
          <div className="chips">
            {c.values.map((v) => {
              const st = stateOf(c.key, v);
              return (
                <button type="button" key={v} className={'chip chip-toggle ' + st} onClick={() => onToggle(c.key, v, c)}>
                  {v}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {onKeywords && (
        <div className="tag-editor-group">
          <div className="tag-editor-label">Keywords</div>
          <div className="chips">
            {(keywords || []).map((k) => (
              <button type="button" key={k} className="chip chip-toggle on" title="Remove" onClick={() => onKeywords(keywords.filter((x) => x !== k))}>
                {k} ×
              </button>
            ))}
          </div>
          <form onSubmit={addKeywords} className="kw-form">
            <input className="input" value={kw} onChange={(e) => setKw(e.target.value)} placeholder="bride, mehndi, first look… (comma separated)" />
            <button className="btn btn-sm">Add</button>
          </form>
        </div>
      )}
    </div>
  );
}

// Applies a toggle to a single tags object.
export function toggleTag(tags, key, value, category) {
  const next = { ...tags };
  if (category.single) next[key] = next[key] === value ? undefined : value;
  else {
    const cur = Array.isArray(next[key]) ? next[key] : next[key] ? [next[key]] : [];
    next[key] = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
  }
  return next;
}

export function hasTag(tags, key, value) {
  const v = tags?.[key];
  return Array.isArray(v) ? v.includes(value) : v === value;
}
