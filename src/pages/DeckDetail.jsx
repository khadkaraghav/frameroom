import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import Slideshow from '../components/Slideshow.jsx';
import { CloseIcon, DragIcon, EditIcon, PrintIcon, PromptIcon, ShareIcon, SlideshowIcon, TrashIcon } from '../components/Icons.jsx';
import { copyPromptsFor } from '../components/PromptPanel.jsx';

export default function DeckDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { openShot, setNavList, refreshDecks, toast, libraryVersion } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [slides, setSlides] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [promptMenu, setPromptMenu] = useState(false);

  const load = useCallback(
    () =>
      api
        .get(`/api/decks/${id}`)
        .then((d) => {
          setData(d);
          setName(d.deck.name);
          setDesc(d.deck.description);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [id],
  );
  useEffect(() => {
    load();
  }, [load, libraryVersion]);
  useEffect(() => {
    if (data) setNavList(data.shots.map((s) => s.id));
  }, [data, setNavList]);

  if (error)
    return (
      <div className="state page">
        <h3>We couldn't load this deck</h3>
        <p className="muted">{error}</p>
        <Link to="/decks" className="btn">
          All decks
        </Link>
      </div>
    );
  if (!data) return <div className="page"><span className="spinner" /></div>;

  const saveMeta = async (e) => {
    e?.preventDefault();
    if (!name.trim()) return;
    await api.patch(`/api/decks/${id}`, { name: name.trim(), description: desc });
    setRenaming(false);
    refreshDecks();
    load();
  };

  const removeShot = async (shotId) => {
    setData((d) => ({ ...d, shots: d.shots.filter((s) => s.id !== shotId) }));
    await api.del(`/api/decks/${id}/shots/${shotId}`);
    refreshDecks();
  };

  const saveCaption = async (shotId, caption) => {
    await api.patch(`/api/decks/${id}/shots/${shotId}`, { caption });
  };

  const drop = async (targetId) => {
    if (!dragId || dragId === targetId) return;
    const list = [...data.shots];
    const from = list.findIndex((s) => s.id === dragId);
    const to = list.findIndex((s) => s.id === targetId);
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    setData((d) => ({ ...d, shots: list }));
    setDragId(null);
    await api.put(`/api/decks/${id}/order`, { shotIds: list.map((s) => s.id) });
    refreshDecks();
  };

  const remove = async () => {
    if (!confirm(`Delete the deck “${data.deck.name}”? The shots stay in your library.`)) return;
    await api.del(`/api/decks/${id}`);
    refreshDecks();
    toast('Deck deleted');
    navigate('/decks');
  };

  const share = () => {
    const url = window.location.href;
    navigator.clipboard?.writeText(url).then(
      () => toast('Deck link copied. Anyone who can reach this computer’s Frameroom can open it.'),
      () => toast(url),
    );
  };

  return (
    <div className="page">
      <div className="deck-head">
        {renaming ? (
          <form className="deck-rename" onSubmit={saveMeta}>
            <input className="input input-lg" value={name} onChange={(e) => setName(e.target.value)} autoFocus aria-label="Deck name" />
            <textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Notes about this deck (optional)" />
            <div className="row-gap">
              <button className="btn btn-primary">Save</button>
              <button type="button" className="btn" onClick={() => setRenaming(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div>
            <Link to="/decks" className="link-quiet small">
              ← All decks
            </Link>
            <h1>{data.deck.name}</h1>
            {data.deck.description && <p className="muted">{data.deck.description}</p>}
            <p className="muted small">
              {data.shots.length} shot{data.shots.length === 1 ? '' : 's'} · drag to reorder · click a caption to edit it
            </p>
          </div>
        )}
        <div className="row-gap wrap">
          <button className="btn" onClick={() => setSlides(0)} disabled={!data.shots.length}>
            <SlideshowIcon size={16} /> Present
          </button>
          <div className="menu-anchor">
            <button className={'btn' + (promptMenu ? ' active' : '')} onClick={() => setPromptMenu((m) => !m)} disabled={!data.shots.length}>
              <PromptIcon size={16} /> Copy prompts
            </button>
            {promptMenu && (
              <div className="menu menu-right" onMouseLeave={() => setPromptMenu(false)}>
                <div className="menu-label">A prompt for every shot, in deck order</div>
                {[
                  ['full', 'Full shots', 'Describe each frame'],
                  ['look', 'Look only', 'Camera, light and colour for your own subject'],
                ].map(([mode, label, hint]) => (
                  <button
                    key={mode}
                    className="menu-item"
                    onClick={async () => {
                      setPromptMenu(false);
                      try {
                        await copyPromptsFor(data.shots, mode, toast);
                      } catch (e) {
                        toast(e.message, { tone: 'error' });
                      }
                    }}
                  >
                    <span className="menu-text">
                      {label}
                      <span className="muted small"> · {hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <Link className="btn" to={`/decks/${id}/export`}>
            <PrintIcon size={16} /> Export PDF
          </Link>
          <button className="btn" onClick={share}>
            <ShareIcon size={16} /> Copy link
          </button>
          <button className="btn" onClick={() => setRenaming(true)}>
            <EditIcon size={16} /> Rename
          </button>
          <button className="btn btn-ghost-danger" onClick={remove} title="Delete deck">
            <TrashIcon size={16} />
          </button>
        </div>
      </div>

      {data.shots.length === 0 ? (
        <div className="state">
          <h3>This deck is empty</h3>
          <p className="muted">Add shots with the + button in the Shots browser or from any shot's detail view.</p>
          <Link to="/shots" className="btn btn-primary">
            Browse shots
          </Link>
        </div>
      ) : (
        <div className="deck-board">
          {data.shots.map((s, i) => (
            <figure
              key={s.id}
              className={'deck-shot' + (dragId === s.id ? ' dragging' : '')}
              draggable
              onDragStart={() => setDragId(s.id)}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drop(s.id)}
            >
              <div className="deck-shot-img">
                <button onClick={() => openShot(s.id)} aria-label="Open shot">
                  <img src={s.thumb} alt={s.description} loading="lazy" />
                </button>
                <span className="deck-shot-num">{i + 1}</span>
                <span className="deck-shot-drag" title="Drag to reorder">
                  <DragIcon size={16} />
                </span>
                <button className="deck-shot-remove" onClick={() => removeShot(s.id)} title="Remove from deck" aria-label="Remove from deck">
                  <CloseIcon size={14} />
                </button>
              </div>
              <figcaption>
                <div className="small">
                  <Link to={`/titles/${s.titleId}`}>{s.titleName}</Link> {s.year && <span className="muted">({s.year})</span>}
                </div>
                <Caption initial={s.caption} onSave={(c) => saveCaption(s.id, c)} />
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {slides !== null && <Slideshow shots={data.shots} start={slides} onClose={() => setSlides(null)} interval={6000} />}
    </div>
  );
}

function Caption({ initial, onSave }) {
  const [value, setValue] = useState(initial || '');
  const [saved, setSaved] = useState(initial || '');
  const commit = () => {
    if (value !== saved) {
      onSave(value);
      setSaved(value);
    }
  };
  return (
    <textarea
      className="caption-input"
      value={value}
      placeholder="Add a caption…"
      rows={2}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
