import React from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context.jsx';
import Header from './components/Header.jsx';
import Toasts from './components/Toasts.jsx';
import { ShotModalHost } from './components/ShotModal.jsx';
import Discover from './pages/Discover.jsx';
import Shots from './pages/Shots.jsx';
import Titles from './pages/Titles.jsx';
import TitleDetail from './pages/TitleDetail.jsx';
import Decks from './pages/Decks.jsx';
import DeckDetail from './pages/DeckDetail.jsx';
import DeckExport from './pages/DeckExport.jsx';
import Upload from './pages/Upload.jsx';

function NotFound() {
  return (
    <div className="state page">
      <h3>Page not found</h3>
      <p className="muted">That page doesn't exist. Pick up your search where you left off.</p>
      <Link to="/shots" className="btn btn-primary">
        Browse shots
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Header />
      <main className="main">
        <Routes>
          <Route path="/" element={<Discover />} />
          <Route path="/shots" element={<Shots />} />
          <Route path="/titles" element={<Titles />} />
          <Route path="/titles/:id" element={<TitleDetail />} />
          <Route path="/decks" element={<Decks />} />
          <Route path="/decks/:id" element={<DeckDetail />} />
          <Route path="/decks/:id/export" element={<DeckExport />} />
          <Route path="/upload" element={<Upload />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <ShotModalHost />
      <Toasts />
    </AppProvider>
  );
}
