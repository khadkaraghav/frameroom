import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../context.jsx';
import ShotGrid from '../components/ShotGrid.jsx';
import Slideshow from '../components/Slideshow.jsx';
import TitleForm, { titleToForm } from './TitleForm.jsx';
import { EditIcon, SlideshowIcon, TrashIcon, UploadIcon } from '../components/Icons.jsx';

export default function TitleDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { setNavList, libraryVersion, bumpLibrary, toast, refreshDecks } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [slides, setSlides] = useState(false);

  useEffect(() => {
    api
      .get(`/api/titles/${id}`)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [id, libraryVersion]);

  useEffect(() => {
    if (data) setNavList(data.shots.map((s) => s.id));
  }, [data, setNavList]);

  if (error)
    return (
      <div className="state page">
        <h3>We couldn't load this title</h3>
        <p className="muted">{error}</p>
        <Link to="/titles" className="btn">
          Back to titles
        </Link>
      </div>
    );
  if (!data) return <div className="page"><div className="skeleton title-hero-skel" /></div>;

  const t = data.title;

  const save = async (form) => {
    await api.patch(`/api/titles/${t.id}`, form);
    setEditing(false);
    bumpLibrary();
    toast('Title updated');
  };

  const remove = async () => {
    if (!confirm(`Delete “${t.name}” and all ${t.shotCount} of its shots? Uploaded image files are removed from disk too. This cannot be undone.`)) return;
    try {
      await api.del(`/api/titles/${t.id}`);
      bumpLibrary();
      refreshDecks();
      toast(`Deleted “${t.name}”`);
      navigate('/titles');
    } catch (e) {
      toast(e.message, { tone: 'error' });
    }
  };

  return (
    <div className="title-page">
      <section className="title-hero">
        {t.cover && <img src={t.cover.src} alt="" className="title-hero-img" />}
        <div className="title-hero-shade" />
        <div className="title-hero-content">
          <span className="eyebrow">
            {t.type}
            {t.isDemo && ' · Demo'}
          </span>
          <h1>
            {t.name} {t.year && <span className="muted">({t.year})</span>}
          </h1>
          {t.genres.length > 0 && (
            <div className="chips">
              {t.genres.map((g) => (
                <Link key={g} className="chip chip-glass" to={`/shots?f=${encodeURIComponent('genre~' + g)}`}>
                  {g}
                </Link>
              ))}
            </div>
          )}
          {t.synopsis && <p className="title-synopsis">{t.synopsis}</p>}
          <dl className="title-credits">
            {t.director && (
              <div>
                <dt>Director</dt>
                <dd>
                  <Link to={`/shots?f=${encodeURIComponent('director~' + t.director)}`}>{t.director}</Link>
                </dd>
              </div>
            )}
            {t.cinematographer && (
              <div>
                <dt>Cinematographer</dt>
                <dd>
                  <Link to={`/shots?f=${encodeURIComponent('cinematographer~' + t.cinematographer)}`}>{t.cinematographer}</Link>
                </dd>
              </div>
            )}
            {t.productionDesigner && (
              <div>
                <dt>Production design</dt>
                <dd>{t.productionDesigner}</dd>
              </div>
            )}
            {t.aspect && (
              <div>
                <dt>Aspect ratio</dt>
                <dd>{t.aspect}</dd>
              </div>
            )}
            {t.link && (
              <div>
                <dt>More</dt>
                <dd>
                  <a href={t.link} target="_blank" rel="noreferrer">
                    {t.link.includes('wikidata.org') ? 'Wikidata' : 'Wikipedia'}
                  </a>
                </dd>
              </div>
            )}
          </dl>
          <div className="row-gap">
            <Link className="btn btn-primary" to={`/shots?f=${encodeURIComponent('title~' + t.id)}`}>
              Browse {t.shotCount} shots with filters
            </Link>
            <button className="btn" onClick={() => setSlides(true)} disabled={!data.shots.length}>
              <SlideshowIcon size={16} /> Slideshow
            </button>
            <Link className="btn" to={`/upload?title=${t.id}`}>
              <UploadIcon size={16} /> Add frames
            </Link>
            <button className={'btn' + (editing ? ' active' : '')} onClick={() => setEditing((e) => !e)}>
              <EditIcon size={16} /> Edit
            </button>
            <button className="btn btn-ghost-danger" onClick={remove} title="Delete title">
              <TrashIcon size={16} />
            </button>
          </div>
        </div>
      </section>

      <div className="page">
        {editing && (
          <div className="panel">
            <h3>Edit title</h3>
            <TitleForm initial={titleToForm(t)} onSubmit={save} onCancel={() => setEditing(false)} />
          </div>
        )}
        <h2 className="section-title">
          All shots <span className="muted">{data.shots.length}</span>
        </h2>
        {data.shots.length ? (
          <ShotGrid shots={data.shots} rowHeight={220} />
        ) : (
          <div className="state">
            <h3>No shots yet</h3>
            <Link className="btn btn-primary" to={`/upload?title=${t.id}`}>
              Add frames to this title
            </Link>
          </div>
        )}
      </div>
      {slides && <Slideshow shots={data.shots} onClose={() => setSlides(false)} />}
    </div>
  );
}
