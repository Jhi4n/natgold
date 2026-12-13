import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { ArrowUpRight, Check, Film, Pencil, Plus, Star, Tag, Trash2 } from 'lucide-react';
import { emptyContent, httpsUrl, offerTime, readContent, supabase } from './content';
import type { Content, Offer, Video } from './content';
import { services } from './data';
import './panel-content.css';

const tabs = [
  { id: 'videos', label: 'Videos', Icon: Film },
  { id: 'offers', label: 'Promociones y sorteos', Icon: Tag },
] as const;

type Tab = (typeof tabs)[number]['id'];
type Draft<T> = { item: T | null; error: string };
type Message = { text: string; error?: boolean };
type Published = Awaited<ReturnType<typeof readContent>>;
type OfferKind = NonNullable<Offer['kind']>;

const dateTime = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil',
});
const currency = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

function formFields(form: HTMLFormElement) {
  const data = new FormData(form);
  return (field: string) => String(data.get(field) ?? '').trim();
}

function ServiceSelect({ value, optional = false }: { value?: number | null; optional?: boolean }) {
  return (
    <label>{optional ? 'Servicio asociado (opcional)' : 'Servicio'}
      <select name="service" required={!optional} defaultValue={value ?? ''}>
        <option value="">{optional ? 'Sin servicio asociado' : 'Elige un servicio'}</option>
        {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
      </select>
    </label>
  );
}

function offerSchedule(offer: Offer, now: number) {
  const starts = offerTime(offer.starts);
  const ends = offerTime(offer.ends);
  if (!(ends > starts)) return { status: 'Revisar vigencia', tone: 'pending', range: '' };
  const range = `${dateTime.format(starts)} – ${dateTime.format(ends)}`;
  if (now < starts) return { status: 'Programada', tone: 'pending', range };
  if (now < ends) return { status: 'Vigente', tone: 'active', range };
  return { status: 'Finalizada', tone: 'muted', range };
}

export function ContentEditor({ initialTab = 'videos', onPublished }: { initialTab?: Tab; onPublished?: () => void }) {
  const id = useId();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [published, setPublished] = useState<Published | null>(null);
  const [content, setContent] = useState(emptyContent);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [videoDraft, setVideoDraft] = useState<Draft<Video> | null>(null);
  const [offerDraft, setOfferDraft] = useState<Draft<Offer> | null>(null);
  const [offerKind, setOfferKind] = useState<OfferKind>('promotion');
  const [message, setMessage] = useState<Message | null>(null);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(Date.now);
  const videoTitle = useRef<HTMLInputElement>(null);
  const offerTitle = useRef<HTMLInputElement>(null);
  const newVideoButton = useRef<HTMLButtonElement>(null);
  const newOfferButton = useRef<HTMLButtonElement>(null);
  const videoTab = useRef<HTMLButtonElement>(null);
  const offerTab = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    readContent().then(result => {
      if (!active) return;
      setNow(Date.now());
      setPublished(result);
      setContent(result.data);
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [loadAttempt]);

  useEffect(() => {
    const boundaries = content.offers.flatMap(offer => [offerTime(offer.starts), offerTime(offer.ends)]);
    const next = Math.min(...boundaries.filter(time => time > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, next - Date.now())));
    return () => window.clearTimeout(timer);
  }, [content.offers, now]);

  const dirty = !!published && content !== published.data;
  const publishedVideos = new Set(published?.data.videos);
  const publishedOffers = new Set(published?.data.offers);

  function changeTab(event: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'videos' : event.key === 'End' ? 'offers'
      : tab === 'videos' ? 'offers' : 'videos';
    setTab(next);
    (next === 'videos' ? videoTab : offerTab).current?.focus();
  }

  function editVideo(item: Video | null) {
    setVideoDraft({ item, error: '' });
    window.requestAnimationFrame(() => videoTitle.current?.focus());
  }

  function editOffer(item: Offer | null) {
    setOfferKind(item?.kind ?? 'promotion');
    setOfferDraft({ item, error: '' });
    window.requestAnimationFrame(() => offerTitle.current?.focus());
  }

  function update(change: (current: Content) => Content) {
    setContent(change);
    setMessage(null);
  }

  function saveVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!videoDraft) return;
    const get = formFields(event.currentTarget);
    const title = get('title');
    const url = get('url');
    const cover = get('cover');
    if (!title || !httpsUrl(url) || (cover && !httpsUrl(cover))) {
      setVideoDraft({ ...videoDraft, error: 'Escribe un título y usa enlaces HTTPS válidos.' });
      return;
    }
    const editing = videoDraft.item;
    const item: Video = { id: editing?.id ?? crypto.randomUUID(), title, url, cover,
      service: get('service') === '' ? null : Number(get('service')) };
    update(current => ({ ...current, videos: editing
      ? current.videos.map(row => row.id === item.id ? item : row) : [...current.videos, item] }));
    setVideoDraft(null);
    window.requestAnimationFrame(() => newVideoButton.current?.focus());
  }

  function saveOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!offerDraft) return;
    const get = formFields(event.currentTarget);
    const title = get('title');
    const terms = get('terms');
    const starts = get('starts');
    const ends = get('ends');
    if (!title || !terms || !(offerTime(ends) > offerTime(starts))) {
      setOfferDraft({ ...offerDraft, error: 'Escribe el título y las condiciones. El fin debe ser posterior al inicio.' });
      return;
    }

    const editing = offerDraft.item;
    const item: Offer = { id: editing?.id ?? crypto.randomUUID(), title, terms, starts, ends,
      kind: offerKind, service: null, price: null };
    if (offerKind === 'promotion') {
      const price = Number(get('price'));
      const service = Number(get('service'));
      if (!get('price') || !Number.isFinite(price) || price < 0 || !get('service')
          || !services.some(entry => entry.id === service)) {
        setOfferDraft({ ...offerDraft, error: 'Elige un servicio e ingresa un precio promocional válido.' });
        return;
      }
      item.price = price;
      item.service = service;
    } else {
      const url = get('url');
      if (url && !httpsUrl(url)) {
        setOfferDraft({ ...offerDraft, error: 'Usa un enlace HTTPS válido para las bases del sorteo.' });
        return;
      }
      if (url) item.url = url;
    }
    update(current => ({ ...current, offers: editing
      ? current.offers.map(row => row.id === item.id ? item : row) : [...current.offers, item] }));
    setOfferDraft(null);
    setNow(Date.now());
    window.requestAnimationFrame(() => newOfferButton.current?.focus());
  }

  async function publish() {
    if (!supabase || !published || !dirty || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const { data, error } = await supabase.from('site_content')
        .update({ data: content, revision: published.revision + 1 })
        .eq('id', 1).eq('revision', published.revision).select('revision').maybeSingle();
      if (error) throw error;
      if (!data) {
        setMessage({ text: 'El contenido publicado cambió o tu permiso se revocó. Revisa tus cambios antes de recargar.', error: true });
        return;
      }
      setPublished({ data: content, revision: data.revision });
      setMessage({ text: 'Cambios publicados.' });
      onPublished?.();
    } catch {
      setMessage({ text: 'No se pudieron publicar los cambios. Inténtalo de nuevo.', error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="admin-content" aria-labelledby={`${id}-heading`}>
      <div className="admin-content__header">
        <div>
          <h2 id={`${id}-heading`}>Contenido público</h2>
          {published && <p className="admin-content__publication" role="status" data-pending={dirty}>
            {dirty ? 'Cambios pendientes de publicar' : 'Al día con el sitio público'}
          </p>}
        </div>
        <button className="admin-content__button admin-content__button--primary" type="button"
          onClick={() => void publish()} disabled={!dirty || saving}>
          <ArrowUpRight size={17} aria-hidden="true"/> {saving ? 'Publicando…' : 'Publicar cambios'}
        </button>
      </div>

      {message && <p className="admin-content__feedback" data-error={!!message.error}
        role={message.error ? 'alert' : 'status'}>{message.text}</p>}

      {!published ? <div className="admin-content__empty">
        {loadError ? <>
          <p role="alert">No se pudo cargar el contenido.</p>
          <button className="admin-content__button" type="button"
            onClick={() => { setLoadError(false); setLoadAttempt(attempt => attempt + 1); }}>Volver a intentar</button>
        </> : <p role="status">Cargando contenido…</p>}
      </div> : <>
        <div className="admin-content__tabs" role="tablist" aria-label="Tipos de contenido">
          {tabs.map(({ id: key, Icon, label }) => <button key={key} type="button" role="tab"
            id={`${id}-${key}-tab`} ref={key === 'videos' ? videoTab : offerTab}
            aria-selected={tab === key} aria-controls={`${id}-${key}`} tabIndex={tab === key ? 0 : -1}
            onKeyDown={changeTab} onClick={() => setTab(key)}>
            <Icon size={17} aria-hidden="true"/>{label}<span>{content[key].length}</span>
          </button>)}
        </div>

        <fieldset className="admin-content__categories" disabled={saving}>
          <legend className="sr-only">Edición de contenido</legend>
          <div role="tabpanel" id={`${id}-videos`} aria-labelledby={`${id}-videos-tab`} hidden={tab !== 'videos'}>
            <div className="admin-content__toolbar">
              <h3>Videos</h3>
              {!videoDraft && <button className="admin-content__button" ref={newVideoButton} type="button" onClick={() => editVideo(null)}>
                <Plus size={17} aria-hidden="true"/> Nuevo video
              </button>}
            </div>

            {videoDraft && <form className="admin-content__form" onSubmit={saveVideo}>
              <h4>{videoDraft.item ? 'Editar video' : 'Nuevo video'}</h4>
              <div className="admin-content__fields">
                <label>Título<input ref={videoTitle} name="title" maxLength={100} defaultValue={videoDraft.item?.title} required/></label>
                <label>Enlace del video<input name="url" type="url" defaultValue={videoDraft.item?.url} required
                  aria-describedby={`${id}-video-url-help`}/>
                  <small id={`${id}-video-url-help`}>YouTube, Instagram, MP4, WebM u otro enlace HTTPS.</small>
                </label>
                <label>Enlace de portada (opcional)<input name="cover" type="url" defaultValue={videoDraft.item?.cover}/></label>
                <ServiceSelect value={videoDraft.item?.service} optional/>
              </div>
              {videoDraft.error && <p className="admin-content__feedback" data-error="true" role="alert">{videoDraft.error}</p>}
              <div className="admin-content__form-actions">
                <button className="admin-content__button admin-content__button--primary" type="submit">
                  <Check size={16} aria-hidden="true"/> Guardar borrador
                </button>
                <button className="admin-content__button" type="button" onClick={() => {
                  setVideoDraft(null);
                  window.requestAnimationFrame(() => newVideoButton.current?.focus());
                }}>Cancelar</button>
              </div>
            </form>}

            {content.videos.length ? <ul className="admin-content__list">
              {content.videos.map(row => {
                const isFeatured = content.featured === row.id;
                const pending = !publishedVideos.has(row) || isFeatured !== (published.data.featured === row.id);
                const url = httpsUrl(row.url);
                const cover = httpsUrl(row.cover)?.href;
                const service = services.find(item => item.id === row.service);
                return <li className="admin-content__item" key={row.id}>
                  <div className="admin-content__item-body">
                    <div className="admin-content__item-mark">
                      {cover ? <img src={cover} alt="" loading="lazy" decoding="async"/> : <Film size={21} aria-hidden="true"/>}
                    </div>
                    <div className="admin-content__details">
                      <strong>{row.title}</strong>
                      {(url || service) && <p>{[(url?.hostname ?? '').replace(/^www\./, ''), service?.name].filter(Boolean).join(' · ')}</p>}
                      {(isFeatured || pending) && <div className="admin-content__badges">
                        {isFeatured && <span className="admin-content__badge" data-tone="featured">Destacado</span>}
                        {pending && <span className="admin-content__badge" data-tone="pending">Sin publicar</span>}
                      </div>}
                    </div>
                  </div>
                  <div className="admin-content__item-actions">
                    <button type="button" className="admin-content__button" disabled={!!videoDraft} onClick={() => editVideo(row)}>
                      <Pencil size={15} aria-hidden="true"/> Editar
                    </button>
                    <button type="button" className="admin-content__button" aria-pressed={isFeatured}
                      onClick={() => update(current => ({ ...current, featured: current.featured === row.id ? null : row.id }))}>
                      <Star size={15} aria-hidden="true"/> Destacar
                    </button>
                    <button type="button" className="admin-content__button admin-content__button--quiet"
                      disabled={videoDraft?.item?.id === row.id} onClick={() => update(current => ({
                        ...current, featured: current.featured === row.id ? null : current.featured,
                        videos: current.videos.filter(entry => entry.id !== row.id),
                      }))}><Trash2 size={15} aria-hidden="true"/> Quitar</button>
                  </div>
                </li>;
              })}
            </ul> : !videoDraft && <div className="admin-content__empty"><Film size={24} aria-hidden="true"/>
              <p>Aún no hay videos.</p>
            </div>}
          </div>

          <div role="tabpanel" id={`${id}-offers`} aria-labelledby={`${id}-offers-tab`} hidden={tab !== 'offers'}>
            <div className="admin-content__toolbar">
              <h3>Promociones y sorteos</h3>
              {!offerDraft && <button className="admin-content__button" ref={newOfferButton} type="button" onClick={() => editOffer(null)}>
                <Plus size={17} aria-hidden="true"/> Nueva promoción o sorteo
              </button>}
            </div>

            {offerDraft && <form className="admin-content__form" onSubmit={saveOffer}>
              <h4>{offerDraft.item ? 'Editar promoción o sorteo' : 'Nueva promoción o sorteo'}</h4>
              <div className="admin-content__fields">
                <label>Título<input ref={offerTitle} name="title" maxLength={100} defaultValue={offerDraft.item?.title} required/></label>
                <label>Tipo<select value={offerKind} onChange={event => setOfferKind(event.target.value === 'raffle' ? 'raffle' : 'promotion')}>
                  <option value="promotion">Promoción</option><option value="raffle">Sorteo</option>
                </select></label>
                <fieldset className="admin-content__fields admin-content__fields--wide" hidden={offerKind !== 'promotion'} disabled={offerKind !== 'promotion'}>
                  <legend className="sr-only">Datos de la promoción</legend>
                  <ServiceSelect value={offerDraft.item?.service}/>
                  <label>Precio promocional (USD)<input name="price" type="number" min="0" step=".01"
                    defaultValue={offerDraft.item?.price ?? undefined} required/></label>
                </fieldset>
                <label className="admin-content__fields--wide" hidden={offerKind !== 'raffle'}>Enlace a las bases (opcional)
                  <input name="url" type="url" defaultValue={offerDraft.item?.url} disabled={offerKind !== 'raffle'}/>
                </label>
                <label>Inicio (Ecuador)<input name="starts" type="datetime-local" defaultValue={offerDraft.item?.starts} required/></label>
                <label>Fin (Ecuador)<input name="ends" type="datetime-local" defaultValue={offerDraft.item?.ends} required/></label>
                <label className="admin-content__fields--wide">Condiciones<textarea name="terms" rows={3} maxLength={280}
                  defaultValue={offerDraft.item?.terms} required/></label>
              </div>
              {offerDraft.error && <p className="admin-content__feedback" data-error="true" role="alert">{offerDraft.error}</p>}
              <div className="admin-content__form-actions">
                <button className="admin-content__button admin-content__button--primary" type="submit">
                  <Check size={16} aria-hidden="true"/> Guardar borrador
                </button>
                <button className="admin-content__button" type="button" onClick={() => {
                  setOfferDraft(null);
                  window.requestAnimationFrame(() => newOfferButton.current?.focus());
                }}>Cancelar</button>
              </div>
            </form>}

            {content.offers.length ? <ul className="admin-content__list">
              {content.offers.map(row => {
                const { status, tone, range } = offerSchedule(row, now);
                const raffle = row.kind === 'raffle';
                const price = !raffle && row.price !== null ? currency.format(row.price) : '';
                return <li className="admin-content__item" key={row.id}>
                  <div className="admin-content__item-body">
                    <div className="admin-content__item-mark"><Tag size={21} aria-hidden="true"/></div>
                    <div className="admin-content__details">
                      <strong>{row.title}</strong>
                      <p>{raffle ? 'Sorteo' : 'Promoción'}{price && ` · ${price}`}</p>
                      {range && <p>{range}</p>}
                      <div className="admin-content__badges">
                        <span className="admin-content__badge" data-tone={tone}>{status}</span>
                        {!publishedOffers.has(row) && <span className="admin-content__badge" data-tone="pending">Sin publicar</span>}
                      </div>
                    </div>
                  </div>
                  <div className="admin-content__item-actions">
                    <button type="button" className="admin-content__button" disabled={!!offerDraft} onClick={() => editOffer(row)}>
                      <Pencil size={15} aria-hidden="true"/> Editar
                    </button>
                    <button type="button" className="admin-content__button admin-content__button--quiet"
                      disabled={offerDraft?.item?.id === row.id} onClick={() => update(current => ({
                        ...current, offers: current.offers.filter(entry => entry.id !== row.id),
                      }))}><Trash2 size={15} aria-hidden="true"/> Quitar</button>
                  </div>
                </li>;
              })}
            </ul> : !offerDraft && <div className="admin-content__empty"><Tag size={24} aria-hidden="true"/>
              <p>Aún no hay promociones ni sorteos.</p>
            </div>}
          </div>
        </fieldset>
      </>}
    </section>
  );
}
