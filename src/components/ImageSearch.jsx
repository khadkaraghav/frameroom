import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { encodePalette } from '../api.js';
import { analyzeImageElement, loadImage } from '../analyzer.js';
import { CloseIcon, UploadIcon } from './Icons.jsx';

const OK_TYPES = /^image\/(jpeg|png|webp|gif|avif|bmp)$/;

export default function ImageSearch({ onClose }) {
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const input = useRef();
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handle = async (file) => {
    setError('');
    if (!file) return;
    if (!OK_TYPES.test(file.type)) return setError('Use a JPG, PNG, WebP, GIF or AVIF image.');
    if (file.size > 40 * 1024 * 1024) return setError('That file is over 40 MB.');
    const url = URL.createObjectURL(file);
    setPreview(url);
    try {
      const img = await loadImage(url, false);
      const { palette, stats } = analyzeImageElement(img);
      const p = new URLSearchParams({ pal: encodePalette(palette), br: stats.brightness, sat: stats.saturation, con: stats.contrast });
      sessionStorage.setItem('frameroom:image-search', url);
      onClose();
      navigate('/shots?' + p.toString());
    } catch {
      setError('Could not read that image.');
    }
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-label="Search with an image">
        <div className="dialog-head">
          <h3>Find similar shots</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        <div
          className={'dropzone' + (over ? ' over' : '')}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            handle(e.dataTransfer.files[0]);
          }}
          onClick={() => input.current.click()}
        >
          {preview ? (
            <img src={preview} alt="" className="dropzone-preview" />
          ) : (
            <>
              <UploadIcon size={28} />
              <p>
                Drop a reference image here, or <span className="link">choose a file</span>
              </p>
              <p className="muted small">Frameroom matches its palette, brightness and contrast against the library.</p>
            </>
          )}
        </div>
        {error && <p className="error-text">{error}</p>}
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => handle(e.target.files[0])} />
      </div>
    </div>
  );
}
