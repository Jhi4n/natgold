import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { emptyContent, httpsUrl, offerTime, readContent, supabase } from './content';
import type { Content, Offer, Video } from './content';
import { services } from './data';

function ServiceSelect({ value, optional = false }: { value?: number | null; optional?: boolean }) {
  return (
    <label>Servicio<select name="service" required={!optional} defaultValue={value ?? ''}>
      <option value="">{optional ? 'Sin servicio asociado' : 'Elige un servicio'}</option>
      {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
    </select></label>
  );
}

export function ContentPanel() {
  const [session, setSession] = useState<Session | null>();
  const [access, setAccess] = useState<'loading' | 'allowed' | 'denied' | 'failed'>('loading');
  const [loginMessage, setLoginMessage] = useState('');

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, current) => setSession(current));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    setAccess('loading');
    supabase.from('content_editors').select('user_id').eq('user_id', userId).maybeSingle().then(result => {
      if (active) setAccess(result.error ? 'failed' : result.data ? 'allowed' : 'denied');
    });
    return () => { active = false; };
  }, [userId]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setLoginMessage('Comprobando acceso…');
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get('email')), password: String(form.get('password')),
    });
    setLoginMessage(error ? 'No se pudo iniciar sesión. Revisa tus datos.' : '');
  }

  async function logout() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setLoginMessage(error ? 'No se pudo cerrar sesión. Vuelve a intentarlo.' : '');
  }

  return (
    <main className="content-panel">
      <a href={window.location.pathname}>Volver al sitio</a>
      <h1>Panel NATGOLD</h1>
      {!supabase ? <p>Configura Supabase para habilitar el panel.</p>
        : session === undefined ? <p role="status">Cargando…</p>
        : !session ? (
          <form className="panel-form" onSubmit={login}>
            <label>Correo<input type="email" name="email" autoComplete="username" required/></label>
            <label>Contraseña<input type="password" name="password" autoComplete="current-password" required/></label>
            <button className="gold">Iniciar sesión</button>
            <p role="status">{loginMessage}</p>
          </form>
        ) : (
          <>
            <button className="outline panel-sign-out" onClick={() => void logout()}>Cerrar sesión</button>
            {loginMessage && <p role="status">{loginMessage}</p>}
            {access === 'allowed' ? <ContentEditor key={userId}/>
              : <p role="status">{access === 'loading' ? 'Comprobando permisos…' : access === 'failed'
                ? 'No se pudo comprobar el acceso.' : 'Esta cuenta no tiene permisos de edición.'}</p>}
          </>
        )}
    </main>
  );
}

function ContentEditor() {
  const [content, setContent] = useState(emptyContent);
  const [revision, setRevision] = useState<number | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [message, setMessage] = useState('Cargando contenido…');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let active = true;
    readContent().then(result => {
      if (!active) return;
      setContent(result.data);
      setRevision(result.revision);
      setMessage('');
    }).catch(() => { if (active) setMessage('No se pudo cargar el contenido. Recarga el panel.'); });
    return () => { active = false; };
  }, []);

  function update(next: Content) {
    setContent(next);
    setDirty(true);
    setMessage('Cambios pendientes de publicar.');
  }

  function saveVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const get = (key: string) => String(fields.get(key) ?? '').trim();
    const url = get('url');
    const cover = get('cover');
    if (!get('title') || !httpsUrl(url) || (cover && !httpsUrl(cover))) {
      setMessage('Escribe un título y usa enlaces HTTPS válidos.');
      return;
    }
    const item = {
      id: video?.id ?? crypto.randomUUID(), title: get('title'), url, cover,
      service: get('service') === '' ? null : Number(get('service')),
    };
    update({ ...content, videos: video ? content.videos.map(row => row.id === item.id ? item : row) : [...content.videos, item] });
    setVideo(null);
    form.reset();
  }

  function saveOffer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const get = (key: string) => String(fields.get(key) ?? '').trim();
    const item = {
      id: offer?.id ?? crypto.randomUUID(), title: get('title'), price: Number(get('price')),
      starts: get('starts'), ends: get('ends'), terms: get('terms'), service: Number(get('service')),
    };
    if (!item.title || !item.terms || !Number.isFinite(item.price) || item.price < 0
        || !get('service') || !(offerTime(item.ends) > offerTime(item.starts))) {
      setMessage('Completa el servicio, el precio, las condiciones y una fecha de fin posterior al inicio.');
      return;
    }
    update({ ...content, offers: offer ? content.offers.map(row => row.id === item.id ? item : row) : [...content.offers, item] });
    setOffer(null);
    form.reset();
  }

  async function publish() {
    if (!supabase || revision === null || saving) return;
    setSaving(true);
    try {
      const result = await supabase.from('site_content').update({ data: content, revision: revision + 1 })
        .eq('id', 1).eq('revision', revision).select('revision').maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) {
        setMessage('La publicación cambió o tu permiso se revocó. Revisa tus cambios antes de recargar.');
        return;
      }
      setRevision(result.data.revision);
      setDirty(false);
      setMessage('Cambios publicados.');
    } catch {
      setMessage('No se pudieron publicar los cambios. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <fieldset disabled={saving || revision === null} className="panel-editor">
        <legend>Contenido público</legend>
        <div className="panel-columns">
          <div>
            <h2>Videos</h2>
            <ul className="panel-items">
              {content.videos.map(row => <li key={row.id}>
                <strong>{row.title}</strong>
                <div>
                  <button type="button" onClick={() => setVideo(row)}>Editar</button>
                  <button type="button" aria-pressed={content.featured === row.id}
                    onClick={() => update({ ...content, featured: content.featured === row.id ? null : row.id })}>
                    {content.featured === row.id ? 'Destacado' : 'Destacar'}
                  </button>
                  <button type="button" onClick={() => {
                    if (video?.id === row.id) setVideo(null);
                    update({ ...content, featured: content.featured === row.id ? null : content.featured,
                      videos: content.videos.filter(entry => entry.id !== row.id) });
                  }}>Quitar</button>
                </div>
              </li>)}
            </ul>
            <form key={video?.id ?? 'new-video'} className="panel-form" onSubmit={saveVideo}>
              <label>Título<input name="title" maxLength={100} defaultValue={video?.title} required/></label>
              <label>Enlace del video<input name="url" type="url" defaultValue={video?.url} required/></label>
              <small>YouTube, Instagram y archivos MP4 o WebM se pueden abrir dentro del sitio. También se incluye el enlace original.</small>
              <label>Enlace de portada (opcional)<input name="cover" type="url" defaultValue={video?.cover}/></label>
              <ServiceSelect value={video?.service} optional/>
              <button className="outline">{video ? 'Guardar cambios del video' : 'Añadir video'}</button>
              {video && <button type="button" className="back" onClick={() => setVideo(null)}>Cancelar edición</button>}
            </form>
          </div>
          <div>
            <h2>Ofertas</h2>
            <ul className="panel-items">
              {content.offers.map(row => <li key={row.id}>
                <strong>{row.title}</strong>
                <div>
                  <button type="button" onClick={() => setOffer(row)}>Editar</button>
                  <button type="button" onClick={() => {
                    if (offer?.id === row.id) setOffer(null);
                    update({ ...content, offers: content.offers.filter(entry => entry.id !== row.id) });
                  }}>Quitar</button>
                </div>
              </li>)}
            </ul>
            <form key={offer?.id ?? 'new-offer'} className="panel-form" onSubmit={saveOffer}>
              <label>Título<input name="title" maxLength={100} defaultValue={offer?.title} required/></label>
              <ServiceSelect value={offer?.service}/>
              <label>Precio promocional (USD)<input name="price" type="number" min="0" step=".01" defaultValue={offer?.price} required/></label>
              <label>Inicio (Ecuador)<input name="starts" type="datetime-local" defaultValue={offer?.starts} required/></label>
              <label>Fin (Ecuador)<input name="ends" type="datetime-local" defaultValue={offer?.ends} required/></label>
              <label>Condiciones<textarea name="terms" maxLength={280} defaultValue={offer?.terms} required/></label>
              <button className="outline">{offer ? 'Guardar cambios de la oferta' : 'Añadir oferta'}</button>
              {offer && <button type="button" className="back" onClick={() => setOffer(null)}>Cancelar edición</button>}
            </form>
          </div>
        </div>
      </fieldset>
      <button className="gold panel-publish" onClick={() => void publish()} disabled={!dirty || saving}>
        {saving ? 'Publicando…' : 'Publicar cambios'}
      </button>
      <p role="status">{message}</p>
    </>
  );
}
