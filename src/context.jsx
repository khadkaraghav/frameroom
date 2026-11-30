import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { analyzeUrl } from './analyzer.js';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export function AppProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();

  /* toasts */
  const [toasts, setToasts] = useState([]);
  const toast = useCallback((message, opts = {}) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone: opts.tone || 'info', action: opts.action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts.duration || 3800);
  }, []);

  /* library version: bump to make pages refetch */
  const [libraryVersion, setLibraryVersion] = useState(0);
  const bumpLibrary = useCallback(() => setLibraryVersion((v) => v + 1), []);

  /* decks */
  const [decks, setDecks] = useState([]);
  const refreshDecks = useCallback(() => api.get('/api/decks').then(setDecks).catch(() => {}), []);
  useEffect(() => {
    refreshDecks();
  }, [refreshDecks]);

  const createDeck = useCallback(
    async (name) => {
      const deck = await api.post('/api/decks', { name });
      await refreshDecks();
      return deck;
    },
    [refreshDecks],
  );

  const addToDeck = useCallback(
    async (deck, shotIds) => {
      const out = await api.post(`/api/decks/${deck.id}/shots`, { shotIds });
      refreshDecks();
      const n = shotIds.length;
      toast(out.added ? `Added ${out.added} shot${out.added === 1 ? '' : 's'} to “${deck.name}”` : `Already in “${deck.name}”`, {
        action: { label: 'Open deck', to: `/decks/${deck.id}` },
      });
      return out.added || (n ? 0 : 0);
    },
    [refreshDecks, toast],
  );

  const removeFromDeck = useCallback(
    async (deck, shotId) => {
      await api.del(`/api/decks/${deck.id}/shots/${shotId}`);
      refreshDecks();
      toast(`Removed from “${deck.name}”`);
    },
    [refreshDecks, toast],
  );

  /* shot modal navigation */
  const navList = useRef([]);
  const setNavList = useCallback((ids) => {
    navList.current = ids;
  }, []);
  const openShot = useCallback(
    (id, opts = {}) => {
      const p = new URLSearchParams(location.search);
      p.set('shot', id);
      navigate({ pathname: location.pathname, search: '?' + p.toString() }, { state: { modal: true }, replace: !!opts.replace });
    },
    [location.pathname, location.search, navigate],
  );

  /* background color analysis of frames that have no palette yet */
  const [analysis, setAnalysis] = useState({ running: false, done: 0, total: 0 });
  const analyzing = useRef(false);
  const runAnalysis = useCallback(async () => {
    if (analyzing.current) return;
    analyzing.current = true;
    try {
      const pending = await api.get('/api/analysis/pending');
      if (!pending.length) return;
      let done = 0;
      setAnalysis({ running: true, done: 0, total: pending.length });
      const queue = [...pending];
      const worker = async () => {
        while (queue.length) {
          const item = queue.shift();
          try {
            const result = await analyzeUrl(item.thumb);
            await api.put(`/api/shots/${item.id}/analysis`, result);
          } catch {
            /* skip images that fail to load; they will be retried next visit */
          }
          done++;
          setAnalysis({ running: true, done, total: pending.length });
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      setAnalysis({ running: false, done, total: pending.length });
      bumpLibrary();
    } finally {
      analyzing.current = false;
    }
  }, [bumpLibrary]);
  useEffect(() => {
    runAnalysis();
  }, [runAnalysis]);

  const value = useMemo(
    () => ({
      toast,
      toasts,
      libraryVersion,
      bumpLibrary,
      decks,
      refreshDecks,
      createDeck,
      addToDeck,
      removeFromDeck,
      setNavList,
      navList,
      openShot,
      analysis,
      runAnalysis,
    }),
    [toast, toasts, libraryVersion, bumpLibrary, decks, refreshDecks, createDeck, addToDeck, removeFromDeck, setNavList, openShot, analysis, runAnalysis],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
