import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import { CopyIcon, DeckIcon, PlusIcon, TrashIcon } from '../components/Icons.jsx';

const ago = (ts) => {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
};

export default function Decks() {
  const { decks, createDeck, refreshDecks, toast } = useApp();
  const [name, setName] = useState('');

  const create = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await createDeck(name.trim());
      setName('');
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
  };

  const duplicate = async (d) => {
    await api.post(`/api/decks/${d.id}/duplicate`);
    refreshDecks();
    toast(`Duplicated “${d.name}”`);
  };

  const remove = async (d) => {
    if (!confirm(`Delete the deck “${d.name}”? The shots stay in your library.`)) return;
    await api.del(`/api/decks/${d.id}`);
    refreshDecks();
    toast(`Deleted “${d.name}”`);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Decks</h1>
          <p className="muted">Collect shots into mood boards and shot lists, add captions, then present or export them.</p>
        </div>
        <form className="inline-create" onSubmit={create}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New deck name" aria-label="New deck name" />
          <button className="btn btn-primary" disabled={!name.trim()}>
            <PlusIcon size={16} /> Create deck
          </button>
        </form>
      </div>

      {decks.length === 0 ? (
        <div className="state">
          <DeckIcon size={34} />
          <h3>No decks yet</h3>
          <p className="muted">Create one above, or use the + button on any shot in the Shots browser.</p>
          <Link className="btn" to="/shots">
            Browse shots
          </Link>
        </div>
      ) : (
        <div className="deck-grid">
          {decks.map((d) => (
            <div key={d.id} className="deck-card">
              <Link to={`/decks/${d.id}`} className="deck-cover">
                {[0, 1, 2, 3].map((i) => (d.thumbs[i] ? <img key={i} src={d.thumbs[i].thumb} alt="" loading="lazy" /> : <span key={i} />))}
              </Link>
              <div className="deck-card-body">
                <Link to={`/decks/${d.id}`} className="deck-name">
                  {d.name}
                </Link>
                <div className="muted small">
                  {d.count} shot{d.count === 1 ? '' : 's'} · updated {ago(d.updatedAt)}
                </div>
              </div>
              <div className="deck-card-actions">
                <button className="icon-btn" onClick={() => duplicate(d)} title="Duplicate deck" aria-label="Duplicate deck">
                  <CopyIcon size={16} />
                </button>
                <button className="icon-btn" onClick={() => remove(d)} title="Delete deck" aria-label="Delete deck">
                  <TrashIcon size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
