import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { ImageSearchIcon, SearchIcon, CloseIcon } from './Icons.jsx';
import ImageSearch from './ImageSearch.jsx';

export const SEARCH_HINT = 'Search by mood, setting, light, color, title, director, or describe the shot you need';

export default function SearchBar({ initial = '', variant = 'hero', onSearch, autoFocus }) {
  const [value, setValue] = useState(initial);
  const [imageOpen, setImageOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => setValue(initial), [initial]);

  const submit = (e) => {
    e.preventDefault();
    const q = value.trim();
    if (q) api.post('/api/searches', { q }).catch(() => {});
    if (onSearch) onSearch(q);
    else navigate(q ? `/shots?q=${encodeURIComponent(q)}` : '/shots');
  };

  return (
    <>
      <form className={`search search-${variant}`} onSubmit={submit} role="search">
        <SearchIcon size={variant === 'hero' ? 20 : 17} />
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={variant === 'hero' ? SEARCH_HINT : 'Search shots…'}
          aria-label="Search shots"
          autoFocus={autoFocus}
        />
        {value && variant !== 'hero' && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear search"
            onClick={() => {
              setValue('');
              if (onSearch) onSearch('');
            }}
          >
            <CloseIcon size={15} />
          </button>
        )}
        <button type="button" className="icon-btn" title="Search with an image" aria-label="Search with an image" onClick={() => setImageOpen(true)}>
          <ImageSearchIcon size={variant === 'hero' ? 20 : 17} />
        </button>
      </form>
      {imageOpen && <ImageSearch onClose={() => setImageOpen(false)} />}
    </>
  );
}
