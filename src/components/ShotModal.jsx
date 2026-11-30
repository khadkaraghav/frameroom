import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import { TAG_CATEGORIES, COMPUTED_CATEGORIES, tagValues } from '../../shared/taxonomy.js';
import { ChevronLeft, ChevronRight, CloseIcon, DeckIcon, EditIcon, ExpandIcon, SimilarIcon, TrashIcon, LinkIcon, PromptIcon } from './Icons.jsx';
import PromptPanel from './PromptPanel.jsx';
import DeckMenu from './DeckMenu.jsx';
import Row, { RowShot } from './Row.jsx';
import TagEditor, { hasTag, toggleTag } from './TagEditor.jsx';

const filterLink = (key, value) => `/shots?f=${encodeURIComponent(key + '~' + value)}`;

export function ShotModalHost() {
  const [params] = useSearchParams();
  const id = params.get('shot');
  if (!id) return null;
  return <ShotModal id={id} />;
}

function ShotModal({ id }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { navList, openShot, toast, bumpLibrary, refreshDecks } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [deckMenu, setDeckMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [prompting, setPrompting] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const imgRef = useRef();
  const scroller = useRef();

  const load = useCallback(() => {
    setError('');
    return api
      .get(`/api/shots/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    setData(null);
    setImgLoaded(false);
    setEditing(false);
    setPrompting(false);
    load();
    scroller.current?.scrollTo(0, 0);
  }, [id, load]);

  const close = useCallback(() => {
    if (location.state?.modal) navigate(-1);
    else {
      const p = new URLSearchParams(location.search);
      p.delete('shot');
      navigate({ pathname: location.pathname, search: p.toString() ? '?' + p : '' }, { replace: true });
    }
  }, [location, navigate]);

  const list = navList.current || [];
  const pos = list.indexOf(id);
  const prev = pos > 0 ? list[pos - 1] : null;
  const next = pos >= 0 && pos < list.length - 1 ? list[pos + 1] : null;
  const go = useCallback((target) => target && openShot(target, { replace: true }), [openShot]);

  useEffect(() => {
    document.body.classList.add('no-scroll');
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(prev);
      else if (e.key === 'ArrowRight') go(next);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [close, go, prev, next]);

  const shot = data?.shot;

  const remove = async () => {
    if (!confirm('Delete this shot from the library? It will also leave any decks it is in. This cannot be undone.')) return;
    try {
      await api.del(`/api/shots/${shot.id}`);
      toast('Shot deleted');
      bumpLibrary();
      refreshDecks();
      close();
    } catch (e) {
      toast(e.message, { tone: 'error' });
    }
  };

  const copyLink = () => {
    const url = `${window.location.origin}/shots?shot=${id}`;
    navigator.clipboard?.writeText(url).then(
      () => toast('Link copied'),
      () => toast(url),
    );
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Shot details">
      <div className="modal-bar">
        <div className="modal-bar-left">
          {shot && (
            <Link to={`/titles/${shot.titleId}`} className="modal-title">
              {shot.titleName}
              {shot.year && <span className="muted"> ({shot.year})</span>}
            </Link>
          )}
        </div>
        <div className="modal-bar-right">
          {list.length > 1 && pos >= 0 && (
            <span className="muted small">
              {pos + 1} / {list.length}
            </span>
          )}
          <button className="icon-btn round" onClick={() => go(prev)} disabled={!prev} aria-label="Previous shot">
            <ChevronLeft />
          </button>
          <button className="icon-btn round" onClick={() => go(next)} disabled={!next} aria-label="Next shot">
            <ChevronRight />
          </button>
          <button className="icon-btn round" onClick={close} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
      </div>

      <div className="modal-scroll" ref={scroller} onMouseDown={(e) => e.target === e.currentTarget && close()}>
        {error && (
          <div className="state">
            <h3>We couldn't load this shot</h3>
            <p className="muted">{error}</p>
            <button className="btn" onClick={load}>
              Try again
            </button>
          </div>
        )}
        {shot && (
          <>
            <div className="modal-stage" style={{ '--ar': shot.aspect }}>
              <img
                ref={imgRef}
                src={shot.src}
                alt={shot.description}
                className={imgLoaded ? 'is-loaded' : ''}
                style={{ backgroundImage: `url(${shot.thumb})` }}
                onLoad={() => setImgLoaded(true)}
              />
            </div>

            <div className="modal-info">
              <div className="modal-main">
                <p className="modal-desc">{shot.description || <span className="muted">No description yet.</span>}</p>

                <div className="modal-actions">
                  <div className="menu-anchor">
                    <button className="btn btn-primary" onClick={() => setDeckMenu((m) => !m)}>
                      <DeckIcon size={16} /> {shot.decks.length ? `In ${shot.decks.length} deck${shot.decks.length > 1 ? 's' : ''}` : 'Add to deck'}
                    </button>
                    {deckMenu && <DeckMenu shotIds={[shot.id]} memberOf={shot.decks.map((d) => d.id)} onChange={load} onClose={() => setDeckMenu(false)} align="left" />}
                  </div>
                  <button className={'btn' + (prompting ? ' active' : '')} onClick={() => setPrompting((p) => !p)}>
                    <PromptIcon size={16} /> Copy as prompt
                  </button>
                  <Link className="btn" to={`/shots?similar=${shot.id}`}>
                    <SimilarIcon size={16} /> Similar shots
                  </Link>
                  <button className="btn" onClick={() => imgRef.current?.requestFullscreen?.()}>
                    <ExpandIcon size={16} /> Full screen
                  </button>
                  <button className="btn" onClick={copyLink}>
                    <LinkIcon size={16} /> Copy link
                  </button>
                  <button className={'btn' + (editing ? ' active' : '')} onClick={() => setEditing((e) => !e)}>
                    <EditIcon size={16} /> Edit tags
                  </button>
                  <button className="btn btn-ghost-danger" onClick={remove} title="Delete shot">
                    <TrashIcon size={16} />
                  </button>
                </div>

                {prompting && <PromptPanel shot={shot} onClose={() => setPrompting(false)} />}

                {shot.palette?.length > 0 && (
                  <div className="palette-block">
                    <div className="label">Palette</div>
                    <div className="palette-bar">
                      {shot.palette.map((p) => (
                        <Link
                          key={p.hex}
                          to={`/shots?color=${p.hex.slice(1)}&dist=18&prop=8`}
                          style={{ background: p.hex, flexGrow: p.pct }}
                          title={`${p.hex} · ${p.pct}% · find shots with this color`}
                        >
                          <span>{p.hex}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                <div className="credits">
                  {shot.title?.director && (
                    <div>
                      <span className="label">Director</span>
                      <Link to={filterLink('director', shot.title.director)}>{shot.title.director}</Link>
                    </div>
                  )}
                  {shot.title?.cinematographer && (
                    <div>
                      <span className="label">Cinematographer</span>
                      <Link to={filterLink('cinematographer', shot.title.cinematographer)}>{shot.title.cinematographer}</Link>
                    </div>
                  )}
                  {shot.title?.productionDesigner && (
                    <div>
                      <span className="label">Production design</span>
                      <span>{shot.title.productionDesigner}</span>
                    </div>
                  )}
                  {shot.title?.type && (
                    <div>
                      <span className="label">Media type</span>
                      <Link to={filterLink('title_type', shot.title.type)}>{shot.title.type}</Link>
                    </div>
                  )}
                  {shot.timecode && (
                    <div>
                      <span className="label">Timecode</span>
                      <span className="mono">{shot.timecode}</span>
                    </div>
                  )}
                  {shot.license && (
                    <div>
                      <span className="label">Licence</span>
                      <span>{shot.license}</span>
                    </div>
                  )}
                  {shot.credit && (
                    <div>
                      <span className="label">{shot.license ? 'Source' : 'Image'}</span>
                      {shot.creditUrl ? (
                        <a href={shot.creditUrl} target="_blank" rel="noreferrer">
                          {shot.credit}
                        </a>
                      ) : (
                        <span>{shot.credit}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-tags">
                {editing ? (
                  <ShotEditor shot={shot} onSaved={(s) => { setData((d) => ({ ...d, shot: s })); setEditing(false); bumpLibrary(); toast('Tags saved'); }} onCancel={() => setEditing(false)} />
                ) : (
                  <dl className="tag-table">
                    {[...TAG_CATEGORIES, ...COMPUTED_CATEGORIES].map((c) => {
                      const vals = c.computed ? shot.computed[c.key] || [] : tagValues(shot.tags, c.key);
                      if (!vals.length) return null;
                      return (
                        <React.Fragment key={c.key}>
                          <dt>{c.label}</dt>
                          <dd>
                            {vals.map((v) => (
                              <Link key={v} className="chip" to={filterLink(c.key, v)}>
                                {v}
                              </Link>
                            ))}
                          </dd>
                        </React.Fragment>
                      );
                    })}
                    {shot.tags.keywords?.length > 0 && (
                      <>
                        <dt>Keywords</dt>
                        <dd>
                          {shot.tags.keywords.map((k) => (
                            <Link key={k} className="chip chip-quiet" to={`/shots?q=${encodeURIComponent(k)}`}>
                              {k}
                            </Link>
                          ))}
                        </dd>
                      </>
                    )}
                  </dl>
                )}
              </div>
            </div>

            {data.similar?.length > 0 && (
              <Row title="Similar shots" viewAll={`/shots?similar=${shot.id}`} className="modal-row">
                {data.similar.map((s) => (
                  <RowShot key={s.id} shot={s} onOpen={(sid) => openShot(sid)} height={130} />
                ))}
              </Row>
            )}
            {data.moreFromTitle?.length > 0 && (
              <Row title={`More from ${shot.titleName}`} viewAll={`/titles/${shot.titleId}`} className="modal-row">
                {data.moreFromTitle.map((s) => (
                  <RowShot key={s.id} shot={s} onOpen={(sid) => openShot(sid)} height={130} />
                ))}
              </Row>
            )}
          </>
        )}
        {!shot && !error && <div className="modal-stage skeleton" />}
      </div>
    </div>
  );
}

function ShotEditor({ shot, onSaved, onCancel }) {
  const [tags, setTags] = useState(shot.tags || {});
  const [description, setDescription] = useState(shot.description || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setSaving(true);
    setErr('');
    try {
      const out = await api.patch(`/api/shots/${shot.id}`, { tags, description });
      onSaved(out.shot);
    } catch (e) {
      setErr(e.message);
      setSaving(false);
    }
  };
  return (
    <div className="shot-editor">
      <label className="field">
        <span>Description</span>
        <textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <TagEditor
        compact
        stateOf={(k, v) => (hasTag(tags, k, v) ? 'on' : 'off')}
        onToggle={(k, v, c) => setTags((t) => toggleTag(t, k, v, c))}
        keywords={tags.keywords || []}
        onKeywords={(kw) => setTags((t) => ({ ...t, keywords: kw }))}
      />
      {err && <p className="error-text">{err}</p>}
      <div className="row-gap">
        <button className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save tags'}
        </button>
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
