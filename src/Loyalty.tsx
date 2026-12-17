import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowUpRight, Gift, QrCode, Share2 } from 'lucide-react';
import {
  claimLoyaltyCard, issueLoyaltyCode, loyaltyPath, mirrorQrPath, readLoyaltyCard, readLoyaltyProgram,
  readLoyaltySettings, saveLoyaltySettings,
} from './LoyaltyApi';
import type { LoyaltyCard, LoyaltyProgram, LoyaltySettingsData } from './LoyaltyApi';
import { formatSaleDate, operationError } from './operations';
import { LoyaltyStampCard } from './LoyaltyRewards';
import { staticRoutes } from './routes';
import { panelRpc } from './panelAccess';
import { MirrorVisit } from './MirrorVisit';
import './operations.css';

const tokenKey = 'natgold-loyalty-card';

export function LoyaltyActivation({ clientId }: { clientId: string }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function issue() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const code = await issueLoyaltyCode(clientId);
      setLink(new URL(`${loyaltyPath}#activar=${code}`, window.location.origin).href);
    } catch (error) {
      setError(operationError(error, 'No se pudo preparar la activación de la tarjeta.', 'fidelidad.sql'));
    } finally {
      setBusy(false);
    }
  }

  return <section className="ops-card ops-stack">
    <div className="ops-card-heading"><div><h2>Tarjeta de fidelidad</h2><p>Entrega el acceso al titular de esta ficha.</p></div>
      <button type="button" className="ops-button" disabled={busy} onClick={() => void issue()}><QrCode size={17} aria-hidden="true"/> {busy ? 'Generando…' : 'Generar acceso'}</button></div>
    {link && <>
      <label className="ops-field">Enlace de activación<input readOnly value={link} onFocus={event => event.target.select()}/></label>
      <label className="ops-field">Código para usar desde el QR<input readOnly value={link.split('#activar=')[1]} onFocus={event => event.target.select()}/></label>
      <p>Válido por 15 minutos y para un solo uso. Activar en otro dispositivo reemplaza la tarjeta anterior.</p>
      <div className="ops-actions"><button type="button" className="ops-button" onClick={async () => {
        try { await navigator.clipboard.writeText(link); setMessage('Enlace copiado.'); }
        catch { setMessage('Selecciona el enlace y cópialo.'); }
      }}>Copiar enlace</button></div>
    </>}
    {message && <p role="status" className="ops-muted">{message}</p>}
    {error && <p role="alert" className="ops-error">{error}</p>}
  </section>;
}

export function LoyaltySettings() {
  const [settings, setSettings] = useState<LoyaltySettingsData | null>(null);
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const mirrorUrl = new URL(mirrorQrPath, window.location.origin).href;
  useEffect(() => {
    let current = true;
    setError('');
    readLoyaltySettings().then(value => { if (current) setSettings(value); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo cargar la configuración de fidelidad.', 'fidelidad.sql')); });
    return () => { current = false; };
  }, [request]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const benefits = String(data.get('benefits') ?? '').trim();
    const review = String(data.get('reviewUrl') ?? '').trim();
    const published = data.has('published');
    setError('');
    setMessage('');
    if (published && !benefits) { setError('Escribe los beneficios antes de publicarlos.'); return; }
    setBusy(true);
    try {
      setSettings(await saveLoyaltySettings({ benefits: benefits || null, review_url: review || null, published }));
      setMessage('Configuración guardada.');
    } catch (error) {
      setError(operationError(error, 'No se pudo guardar. Verifica el enlace de reseñas de Google.', 'fidelidad.sql'));
    } finally {
      setBusy(false);
    }
  }

  return <div className="ops-stack">
    <section className="ops-card ops-stack"><h2>QR de los espejos</h2>
      <label className="ops-field">Destino del QR<input readOnly value={mirrorUrl} onFocus={event => event.target.select()}/></label>
      <p>Usa esta dirección para asociar las aperturas del QR al informe de impacto digital.</p>
      <div className="ops-actions"><a className="ops-button" href={mirrorUrl} target="_blank" rel="noopener noreferrer">Abrir página de fidelidad <ArrowUpRight size={16}/></a></div>
    </section>
    <form className="ops-card ops-stack" onSubmit={save}><h2>Beneficios y reseñas</h2>
      {settings ? <fieldset className="ops-stack" disabled={busy}>
        <label className="ops-field">Beneficios<textarea name="benefits" rows={4} maxLength={1800} defaultValue={settings.benefits ?? ''}/></label>
        <label className="ops-field">Enlace de reseñas de Google<input type="url" name="reviewUrl" maxLength={500} defaultValue={settings.review_url ?? ''}/></label>
        <label className="ops-check"><input name="published" type="checkbox" defaultChecked={settings.published}/> Publicar beneficios</label>
        <div><button className="admin-primary" type="submit">{busy ? 'Guardando…' : 'Guardar configuración'}</button></div>
      </fieldset> : error ? <div><button className="ops-button" type="button" onClick={() => setRequest(value => value + 1)}>Reintentar</button></div>
        : <p role="status" className="ops-muted">Consultando configuración…</p>}
      {error && <p role="alert" className="ops-error">{error}</p>}
      {message && <p role="status" className="ops-success">{message}</p>}
    </form>
  </div>;
}

export function LoyaltyPage() {
  const [advanced, setAdvanced] = useState<boolean | null>(null);
  const [program, setProgram] = useState<LoyaltyProgram | null>(null);
  useEffect(() => {
    let active = true;
    panelRpc<{ advanced_loyalty: boolean }>('get_public_panel_features')
      .then(value => { if (active) setAdvanced(value.advanced_loyalty); })
      .catch(() => { if (active) setAdvanced(false); });
    readLoyaltyProgram().then(value => { if (active) setProgram(value); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return advanced === null ? <div className="ops ops-card" role="status">Preparando tu visita…</div>
    : advanced ? <AdvancedLoyaltyPage/> : <MirrorVisit program={program}/>;
}

function AdvancedLoyaltyPage() {
  const [program, setProgram] = useState<LoyaltyProgram | null>(null);
  const [card, setCard] = useState<LoyaltyCard | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [newDevice, setNewDevice] = useState(false);

  useEffect(() => {
    let current = true;
    readLoyaltyProgram().then(value => { if (current) setProgram(value); }).catch(() => {});
    const incoming = new URLSearchParams(window.location.hash.slice(1)).get('activar');
    if (incoming) {
      setCode(incoming);
      setNewDevice(true);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    let token: string | null = null;
    try { token = localStorage.getItem(tokenKey); } catch { /* Storage can be disabled. */ }
    if (token) {
      readLoyaltyCard(token).then(value => { if (current) setCard(value); })
        .catch(() => { if (current) setError('No se pudo consultar la tarjeta. Recarga para reintentar.'); })
        .finally(() => { if (current) setLoading(false); });
    } else {
      setLoading(false);
    }
    return () => { current = false; };
  }, []);

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
      const mirrorQr = new URLSearchParams(window.location.search).get('origen') === 'qr-espejo';
      const valid = await claimLoyaltyCard(code, token, mirrorQr);
      if (!valid) { setError('El código venció o ya fue utilizado. Pide uno nuevo en recepción.'); return; }
      try { localStorage.setItem(tokenKey, token); }
      catch { setMessage('Tu navegador bloquea el almacenamiento. Podrás ver la tarjeta mientras esta página siga abierta.'); }
      setCard(await readLoyaltyCard(token));
      setCode('');
      setNewDevice(false);
    } catch {
      setError('No se pudo activar o consultar la tarjeta. Recarga e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const url = new URL(loyaltyPath, window.location.origin).href;
    setMessage('');
    try {
      if (navigator.share) await navigator.share({ title: 'Fidelidad NATGOLD', url });
      else { await navigator.clipboard.writeText(url); setMessage('Enlace público copiado.'); }
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'AbortError') setShareUrl(url);
    }
  }

  return <div className="ops ops-loyalty ops-stack">
    <header className="ops-loyalty-intro"><QrCode aria-hidden="true" size={32}/><h1>Fidelidad NATGOLD</h1>
      <p>Consulta los servicios que registramos en tu tarjeta cuando visitas la barbería.</p></header>
    {loading && <p role="status">Consultando tu tarjeta…</p>}
    {card && <section className="ops-card ops-stack"><h2>Tus visitas validadas</h2>
      <strong className="ops-loyalty-count">{card.total}</strong>
      {card.visits.length ? <ul className="ops-recent">{card.visits.map((visit, index) => <li key={visit.date + index}>
        <strong>{visit.service}</strong><small>{formatSaleDate(visit.date,visit.time_recorded)}</small>
      </li>)}</ul> : <p>Tu próximo servicio registrado aparecerá aquí.</p>}
    </section>}
    {!loading && (!card || newDevice) && <form className="ops-card ops-stack" onSubmit={activate}>
      <h2>Activa tu tarjeta</h2><p>Solicita un código en recepción y úsalo aquí para acceder desde este dispositivo.</p>
      <label className="ops-field">Código de recepción<input value={code} onChange={event => setCode(event.target.value)}
        required maxLength={50} autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
      <div><button type="submit" className="gold" disabled={busy}>{busy ? 'Activando…' : 'Activar tarjeta'}</button></div>
    </form>}
    {error && <p role="alert" className="ops-error">{error}</p>}
    {message && <p role="status" className="ops-success">{message}</p>}
    {card?.reward_progress && <LoyaltyStampCard progress={card.reward_progress}/>}
    {program?.benefits && <section className="ops-card ops-stack"><h2><Gift size={20} aria-hidden="true"/> Beneficios</h2><p className="ops-preline">{program.benefits}</p></section>}
    <div className="ops-actions">
      <a className="ops-button" href={staticRoutes.promotions}>Ver promociones <ArrowUpRight size={16} aria-hidden="true"/></a>
      {program?.review_url && <a className="ops-button" href={program.review_url} target="_blank" rel="noopener noreferrer"
        data-digital-event="ignore">Dejar una reseña en Google <ArrowUpRight size={16}/></a>}
      <button className="ops-button" type="button" onClick={() => void share()}><Share2 size={17} aria-hidden="true"/> Compartir página</button>
    </div>
    {shareUrl && <label className="ops-field">Enlace público<input readOnly value={shareUrl} onFocus={event => event.target.select()}/></label>}
  </div>;
}
