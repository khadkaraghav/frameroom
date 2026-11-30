import React, { useState } from 'react';
import { TITLE_TYPES } from '../../shared/taxonomy.js';

export const EMPTY_TITLE = { name: '', year: new Date().getFullYear(), type: 'Wedding Film', genres: '', director: '', cinematographer: '', production_designer: '', synopsis: '' };

export function titleToForm(t) {
  return {
    name: t.name || '',
    year: t.year || '',
    type: t.type || 'Personal',
    genres: (t.genres || []).join(', '),
    director: t.director || '',
    cinematographer: t.cinematographer || '',
    production_designer: t.productionDesigner || '',
    synopsis: t.synopsis || '',
  };
}

export default function TitleForm({ initial = EMPTY_TITLE, onSubmit, onCancel, submitLabel = 'Save title' }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return setErr('Give the title a name.');
    setBusy(true);
    setErr('');
    try {
      await onSubmit(form);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };
  return (
    <form className="title-form" onSubmit={submit}>
      <div className="form-grid">
        <label className="field span-2">
          <span>Name</span>
          <input className="input" value={form.name} onChange={set('name')} placeholder="e.g. Zara & Imran: Baraat" autoFocus />
        </label>
        <label className="field">
          <span>Year</span>
          <input className="input" type="number" value={form.year} onChange={set('year')} min="1880" max="2199" />
        </label>
        <label className="field">
          <span>Type</span>
          <select className="input" value={form.type} onChange={set('type')}>
            {TITLE_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Director</span>
          <input className="input" value={form.director} onChange={set('director')} />
        </label>
        <label className="field">
          <span>Cinematographer</span>
          <input className="input" value={form.cinematographer} onChange={set('cinematographer')} />
        </label>
        <label className="field">
          <span>Production designer</span>
          <input className="input" value={form.production_designer} onChange={set('production_designer')} />
        </label>
        <label className="field">
          <span>Genres</span>
          <input className="input" value={form.genres} onChange={set('genres')} placeholder="Drama, Romance" />
        </label>
        <label className="field span-2">
          <span>Synopsis</span>
          <textarea className="input" rows={3} value={form.synopsis} onChange={set('synopsis')} />
        </label>
      </div>
      {err && <p className="error-text">{err}</p>}
      <div className="row-gap">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
