import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context.jsx';
import { CheckIcon, PlusIcon } from './Icons.jsx';

// Popover listing decks. `memberOf` (array of deck ids) turns rows into toggles.
export default function DeckMenu({ shotIds, memberOf, onChange, onClose, align = 'right' }) {
  const { decks, createDeck, addToDeck, removeFromDeck, toast } = useApp();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef();

  useEffect(() => {
    const away = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    const esc = (e) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [onClose]);

  const toggle = async (deck) => {
    if (busy) return;
    setBusy(true);
    try {
      if (memberOf?.includes(deck.id)) await removeFromDeck(deck, shotIds[0]);
      else await addToDeck(deck, shotIds);
      onChange?.();
      if (!memberOf) onClose();
    } catch (e) {
      toast(e.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const create = async (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    try {
      const deck = await createDeck(n);
      await addToDeck(deck, shotIds);
      onChange?.();
      setName('');
      onClose();
    } catch (err) {
      toast(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={'menu deck-menu menu-' + align} ref={ref} onClick={(e) => e.stopPropagation()}>
      <div className="menu-label">{shotIds.length > 1 ? `Add ${shotIds.length} shots to a deck` : 'Add to deck'}</div>
      <div className="menu-scroll">
        {decks.length === 0 && <div className="menu-empty">No decks yet. Name your first one below.</div>}
        {decks.map((d) => {
          const on = memberOf?.includes(d.id);
          return (
            <button key={d.id} className={'menu-item' + (on ? ' on' : '')} onClick={() => toggle(d)} disabled={busy}>
              <span className="menu-thumb">{d.thumbs[0] && <img src={d.thumbs[0].thumb} alt="" />}</span>
              <span className="menu-text">
                {d.name}
                <span className="muted small"> · {d.count}</span>
              </span>
              {on && <CheckIcon size={15} />}
            </button>
          );
        })}
      </div>
      <form className="menu-create" onSubmit={create}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New deck name" aria-label="New deck name" />
        <button className="icon-btn" disabled={!name.trim() || busy} aria-label="Create deck">
          <PlusIcon size={16} />
        </button>
      </form>
    </div>
  );
}
