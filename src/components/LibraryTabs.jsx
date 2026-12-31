import React from 'react';
import { LIBRARIES } from '../../shared/taxonomy.js';

// Switches between the whole library, weddings and movies. `counts` is keyed by library key, plus `all`.
export default function LibraryTabs({ value, counts, onChange }) {
  return (
    <div className="lib-tabs" role="group" aria-label="Library">
      {[{ key: '', label: 'All' }, ...LIBRARIES].map((l) => (
        <button key={l.key} className={'lib-tab' + (value === l.key ? ' on' : '')} aria-pressed={value === l.key} onClick={() => onChange(l.key)}>
          {l.label}
          {counts && <span className="lib-count">{counts[l.key || 'all'].toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}
