import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import { analyzeImageElement, loadImage, makeThumb } from '../analyzer.js';
import { deriveTags } from '../../shared/color.js';
import TagEditor, { hasTag, toggleTag } from '../components/TagEditor.jsx';
import TitleForm, { EMPTY_TITLE } from './TitleForm.jsx';
import { CheckIcon, CloseIcon, UploadIcon } from '../components/Icons.jsx';

const ACCEPT = /^image\/(jpeg|png|webp|gif|avif|bmp)$/;
let seq = 0;

export default function Upload() {
  const [params] = useSearchParams();
  const { toast, bumpLibrary } = useApp();
  const [titles, setTitles] = useState([]);
  const [titleId, setTitleId] = useState(params.get('title') || '');
  const [newTitle, setNewTitle] = useState(false);
  const [items, setItems] = useState([]);
  const [over, setOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const input = useRef();

  useEffect(() => {
    api.get('/api/titles?sort=recent').then((d) => {
      setTitles(d.titles);
      if (!params.get('title') && !d.titles.some((t) => !t.isDemo)) setNewTitle(true);
    });
  }, [params]);

  useEffect(() => () => items.forEach((it) => URL.revokeObjectURL(it.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (key, fn) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...fn(it) } : it)));

  const addFiles = async (files) => {
    const fresh = [...files]
      .filter((f) => ACCEPT.test(f.type))
      .map((file) => ({ key: ++seq, file, url: URL.createObjectURL(file), status: 'analyzing', selected: true, tags: {}, description: '' }));
    const skipped = files.length - fresh.length;
    if (skipped) toast(`${skipped} file${skipped > 1 ? 's were' : ' was'} skipped. Use JPG, PNG, WebP, GIF or AVIF stills.`, { tone: 'error' });
    if (!fresh.length) return;
    setItems((list) => [...list.map((it) => ({ ...it, selected: false })), ...fresh]);
    for (const it of fresh) {
      try {
        const img = await loadImage(it.url, false);
        const { palette, stats } = analyzeImageElement(img);
        const thumb = await makeThumb(img);
        patch(it.key, () => ({ status: 'ready', palette, stats, width: img.naturalWidth, height: img.naturalHeight, thumb }));
      } catch {
        patch(it.key, () => ({ status: 'error', error: 'Could not read this image' }));
      }
    }
  };

  const selected = items.filter((it) => it.selected && it.status !== 'done');
  const stateOf = (k, v) => {
    if (!selected.length) return 'off';
    const n = selected.filter((it) => hasTag(it.tags, k, v)).length;
    return n === 0 ? 'off' : n === selected.length ? 'on' : 'partial';
  };
  const onToggle = (k, v, c) => {
    const turnOn = stateOf(k, v) !== 'on';
    const keys = new Set(selected.map((s) => s.key));
    setItems((list) =>
      list.map((it) => {
        if (!keys.has(it.key)) return it;
        const has = hasTag(it.tags, k, v);
        return has === turnOn ? it : { ...it, tags: toggleTag(it.tags, k, v, c) };
      }),
    );
  };
  const commonKeywords = useMemo(() => {
    if (!selected.length) return [];
    return (selected[0].tags.keywords || []).filter((k) => selected.every((s) => (s.tags.keywords || []).includes(k)));
  }, [selected]);
  const setKeywords = (next) => {
    const keys = new Set(selected.map((s) => s.key));
    const removed = commonKeywords.filter((k) => !next.includes(k));
    setItems((list) =>
      list.map((it) => {
        if (!keys.has(it.key)) return it;
        const cur = (it.tags.keywords || []).filter((k) => !removed.includes(k));
        return { ...it, tags: { ...it.tags, keywords: [...new Set([...cur, ...next])] } };
      }),
    );
  };

  const ready = items.filter((it) => it.status === 'ready');

  const importAll = async () => {
    if (!titleId) return toast('Choose or create a title first.', { tone: 'error' });
    setImporting(true);
    let ok = 0;
    for (const it of ready) {
      patch(it.key, () => ({ status: 'uploading' }));
      try {
        const fd = new FormData();
        fd.append('image', it.file);
        if (it.thumb) fd.append('thumb', it.thumb, 'thumb.jpg');
        fd.append(
          'meta',
          JSON.stringify({ titleId, description: it.description, tags: it.tags, palette: it.palette, stats: it.stats, width: it.width, height: it.height }),
        );
        const out = await api.post('/api/shots', fd);
        ok++;
        patch(it.key, () => ({ status: 'done', shotId: out.shot.id, selected: false }));
      } catch (e) {
        patch(it.key, () => ({ status: 'error', error: e.message }));
      }
    }
    setImporting(false);
    bumpLibrary();
    const t = titles.find((x) => x.id === titleId);
    if (ok) toast(`Imported ${ok} frame${ok === 1 ? '' : 's'}${t ? ` into “${t.name}”` : ''}`, { action: { label: 'View title', to: `/titles/${titleId}` } });
  };

  const createTitle = async (form) => {
    const out = await api.post('/api/titles', form);
    setTitles((list) => [out.title, ...list]);
    setTitleId(out.title.id);
    setNewTitle(false);
    toast(`Created “${out.title.name}”`);
  };

  return (
    <div className="page upload-page">
      <div className="page-head">
        <div>
          <h1>Add frames</h1>
          <p className="muted">Import stills from your own films. Colors, exposure key and aspect ratio are read automatically; you add the rest.</p>
        </div>
      </div>

      <div className="upload-layout">
        <div className="upload-left">
          <div className="panel">
            <div className="panel-title">1. Title</div>
            {newTitle ? (
              <TitleForm initial={EMPTY_TITLE} onSubmit={createTitle} onCancel={titles.length ? () => setNewTitle(false) : null} submitLabel="Create title" />
            ) : (
              <div className="row-gap">
                <select className="input grow" value={titleId} onChange={(e) => setTitleId(e.target.value)} aria-label="Title">
                  <option value="">Choose a title…</option>
                  {titles.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.year ? ` (${t.year})` : ''}
                      {t.isDemo ? ' · demo' : ''}
                    </option>
                  ))}
                </select>
                <button className="btn" onClick={() => setNewTitle(true)}>
                  New title
                </button>
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-title">2. Frames</div>
            <div
              className={'dropzone dropzone-lg' + (over ? ' over' : '')}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                addFiles(e.dataTransfer.files);
              }}
              onClick={() => input.current.click()}
            >
              <UploadIcon size={30} />
              <p>
                Drop stills here, or <span className="link">choose files</span>
              </p>
              <p className="muted small">Export frames from Resolve (File › Export › Current Frame as Still) as JPG or PNG.</p>
              <input
                ref={input}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {items.length > 0 && (
              <>
                <div className="upload-tools">
                  <span className="muted small">
                    {items.length} frame{items.length === 1 ? '' : 's'} · {selected.length} selected for tagging
                  </span>
                  <button className="link-quiet small" onClick={() => setItems((l) => l.map((it) => ({ ...it, selected: it.status !== 'done' })))}>
                    Select all
                  </button>
                  <button className="link-quiet small" onClick={() => setItems((l) => l.map((it) => ({ ...it, selected: false })))}>
                    Select none
                  </button>
                  <button className="link-quiet small" onClick={() => setItems((l) => l.filter((it) => it.status !== 'done'))}>
                    Clear imported
                  </button>
                </div>
                <div className="upload-items">
                  {items.map((it) => {
                    const computed = it.stats ? deriveTags(it.stats, it.width / it.height) : null;
                    return (
                      <div key={it.key} className={'upload-item' + (it.selected ? ' selected' : '') + ' st-' + it.status}>
                        <button className="upload-thumb" onClick={() => it.status !== 'done' && patch(it.key, (x) => ({ selected: !x.selected }))} aria-pressed={it.selected}>
                          <img src={it.url} alt="" />
                          <span className="upload-check">{it.selected && <CheckIcon size={14} />}</span>
                          {it.status === 'done' && <span className="upload-done">Imported</span>}
                          {it.status === 'uploading' && <span className="upload-done">Uploading…</span>}
                        </button>
                        <div className="upload-meta">
                          <div className="upload-name" title={it.file.name}>
                            {it.file.name}
                          </div>
                          {it.palette && (
                            <div className="mini-palette">
                              {it.palette.map((p) => (
                                <span key={p.hex} style={{ background: p.hex, flexGrow: p.pct }} />
                              ))}
                            </div>
                          )}
                          {computed && (
                            <div className="muted tiny">
                              {[...computed.aspect, ...computed.key, ...computed.color_tone].join(' · ')}
                            </div>
                          )}
                          {it.status === 'error' && <div className="error-text tiny">{it.error}</div>}
                          {it.status !== 'done' && (
                            <input
                              className="input input-sm"
                              placeholder="Describe the moment"
                              value={it.description}
                              onChange={(e) => patch(it.key, () => ({ description: e.target.value }))}
                            />
                          )}
                          {it.status === 'done' && (
                            <Link className="small" to={`/titles/${titleId}?shot=${it.shotId}`}>
                              Open shot
                            </Link>
                          )}
                        </div>
                        {it.status !== 'done' && it.status !== 'uploading' && (
                          <button className="icon-btn upload-remove" onClick={() => setItems((l) => l.filter((x) => x.key !== it.key))} aria-label="Remove">
                            <CloseIcon size={14} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="upload-right">
          <div className="panel sticky">
            <div className="panel-title">3. Tags {selected.length > 0 && <span className="muted small">for {selected.length} selected</span>}</div>
            {selected.length ? (
              <TagEditor compact stateOf={stateOf} onToggle={onToggle} keywords={commonKeywords} onKeywords={setKeywords} />
            ) : (
              <p className="muted small">Select frames on the left, then tap tags here. Tags apply to every selected frame, so you can tag a whole batch at once.</p>
            )}
            <div className="upload-submit">
              <button className="btn btn-primary btn-block" onClick={importAll} disabled={!ready.length || importing || !titleId}>
                {importing ? 'Importing…' : `Import ${ready.length || ''} frame${ready.length === 1 ? '' : 's'}`}
              </button>
              {!titleId && <p className="muted tiny">Choose or create a title first.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
