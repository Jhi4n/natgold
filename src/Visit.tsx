import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowUpRight, Clock, MapPin, Navigation, Map as MapIcon } from 'lucide-react';
import { httpsUrl } from './content';
import {
  readPublicVisitCampaign, readVisitCampaign, readVisitMetricSummary, recordVisitRedemption,
  saveVisitCampaign, setVisitCampaignApproval, trackVisitEvent, visitEventLabels,
} from './visitCampaign';
import type { PublicVisitCampaign, VisitCampaign, VisitMetrics } from './visitCampaign';
import './visit.css';

type VisitProps = {
  heading?: string;
  address?: string;
  sector?: string;
  city?: string;
  country?: string;
  hours?: string;
  mapsUrl?: string;
  mapsEmbedUrl?: string;
  whatsappUrl?: string;
};

export function Visit({ heading = 'Visítanos', address, sector, city = 'Guayaquil', country = 'Ecuador',
  hours, mapsUrl, mapsEmbedUrl, whatsappUrl }: VisitProps) {
  const [campaign, setCampaign] = useState<PublicVisitCampaign | null>(null);
  const campaignCard = useRef<HTMLDivElement>(null);
  const [originalMap, setOriginalMap] = useState(false);
  const maps = mapsUrl ? httpsUrl(mapsUrl) : null;
  const embed = mapsEmbedUrl ? httpsUrl(mapsEmbedUrl) : null;
  const whatsapp = whatsappUrl ? httpsUrl(whatsappUrl) : null;
  const validEmbed = embed?.origin === 'https://www.google.com' && embed.pathname === '/maps/embed' ? embed : null;

  useEffect(() => {
    let mounted = true;
    readPublicVisitCampaign().then(current => {
      if (mounted) setCampaign(current);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const card = campaignCard.current;
    if (!card || !campaign || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < .35) return;
      observer.disconnect();
      void trackVisitEvent(campaign.campaign_id, 'view').catch(() => {});
    }, { threshold: .35 });
    observer.observe(card);
    return () => observer.disconnect();
  }, [campaign]);

  return (
    <section id="visitanos" className="visit-section" aria-labelledby="visitanos-title">
      <div className="visit-location">
        <div className="eyebrow visit-eyebrow">NATGOLD / TU PRÓXIMA VISITA</div>
        <h2 id="visitanos-title">{heading}</h2>
        <div className="visit-detail">
          <MapPin aria-hidden="true" size={22}/>
          <div>
            <strong>{sector ? `${sector}, ${city}` : `${city}, ${country}`}</strong>
            {address && <p>{address}</p>}
            {!address && !maps && <p>La dirección exacta se publicará cuando esté confirmada.</p>}
          </div>
        </div>
        {hours && <div className="visit-detail"><Clock aria-hidden="true" size={22}/><p>{hours}</p></div>}
        {(maps || whatsapp) && <div className="visit-links">
          {maps && <a className="gold" href={maps.href} target="_blank" rel="noreferrer"
            onClick={() => campaign && void trackVisitEvent(campaign.campaign_id, 'directions').catch(() => {})}>
            Cómo llegar <ArrowUpRight size={20} aria-hidden="true"/>
          </a>}
          {whatsapp && <a className="outline" href={whatsapp.href} target="_blank" rel="noreferrer"
            onClick={() => campaign && void trackVisitEvent(campaign.campaign_id, 'whatsapp').catch(() => {})}>
            WhatsApp <ArrowUpRight size={20} aria-hidden="true"/>
          </a>}
        </div>}
      </div>
      {(validEmbed || maps) && <div className="visit-map-card" data-original={originalMap ? '' : undefined}>
        <div className="visit-map-header">
          <div className="visit-map-brand"><span className="visit-map-icon"><MapPin size={23} aria-hidden="true"/></span>
            <div><small>ENCUÉNTRANOS</small><strong>NATGOLD <em>BARBERSHOP</em></strong></div>
          </div>
          {validEmbed && <button type="button" className="visit-map-mode" aria-pressed={originalMap} onClick={()=>setOriginalMap(value=>!value)}>
            <MapIcon size={15} aria-hidden="true"/><span>{originalMap ? 'Estilo NATGOLD' : 'Mapa original'}</span>
          </button>}
        </div>
        {validEmbed ? <div className="visit-map-viewport">
          <iframe className="visit-map" title="Ubicación de la barbería en Google Maps" src={validEmbed.href}
            width={600} height={450} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>
        </div> : <div className="visit-map-fallback"><MapPin size={36} aria-hidden="true"/><strong>Encuentra NATGOLD en Google Maps</strong><p>Abre la ubicación para consultar el mapa y tu ruta.</p></div>}
        <div className="visit-map-footer">
          <div><strong>{sector ? `${sector}, ${city}` : `${city}, ${country}`}</strong>{address && <small>{address}</small>}</div>
          {maps && <a className="visit-map-directions" href={maps.href} target="_blank" rel="noopener noreferrer"
            onClick={()=>campaign && void trackVisitEvent(campaign.campaign_id,'directions').catch(()=>{})}>
            <Navigation size={16} aria-hidden="true"/> Abrir en Maps <ArrowUpRight size={15} aria-hidden="true"/>
          </a>}
        </div>
      </div>}
      {campaign && <div className="visit-campaign" ref={campaignCard}>
        <h3>{campaign.title}</h3>
        <p>{campaign.description}</p>
      </div>}
    </section>
  );
}

function localCampaignDate(timestamp: string | null) {
  if (!timestamp) return '';
  return new Date(Date.parse(timestamp) - 5 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

function campaignTimestamp(local: string) {
  return local ? new Date(`${local}-05:00`).toISOString() : null;
}

const campaignStatusLabels = {
  draft: 'Borrador pendiente de aprobación',
  paused: 'Pausada',
  ended: 'Finalizada',
  scheduled: 'Programada',
  active: 'Activa',
};

function campaignStatus(campaign: VisitCampaign) {
  if (!campaign.approved_at) return campaign.published_at ? 'paused' : 'draft';
  if (campaign.ends_at && Date.parse(campaign.ends_at) <= Date.now()) return 'ended';
  if (campaign.starts_at && Date.parse(campaign.starts_at) > Date.now()) return 'scheduled';
  return 'active';
}

function CampaignMetrics({ counts }: { counts: VisitMetrics }) {
  return <dl className="visit-metrics">{Object.entries(visitEventLabels).map(([key, label]) => (
    <div key={key}><dt>{label}</dt><dd>{counts[key as keyof VisitMetrics].toLocaleString('es-EC')}</dd></div>
  ))}</dl>;
}

type CampaignArea = 'load' | 'publication' | 'draft' | 'measurement';

export function VisitCampaignPanel() {
  const [campaign, setCampaign] = useState<VisitCampaign | null>(null);
  const [metrics, setMetrics] = useState<[VisitMetrics, VisitMetrics] | null>(null);
  const [notice, setNotice] = useState<{ area: CampaignArea; text: string }>({ area: 'load', text: 'Cargando campaña…' });
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [metricsError, setMetricsError] = useState(false);
  const pendingRedemption = useRef<{ campaignId: string; id: string } | null>(null);
  const draftTitle = useRef<HTMLHeadingElement>(null);
  const campaignId = campaign?.campaign_id;

  useEffect(() => {
    let mounted = true;
    readVisitCampaign().then(current => {
      if (!mounted) return;
      setCampaign(current);
      if (!current) setNotice({ area: 'load', text: 'No se pudo cargar la campaña.' });
    }).catch(() => {
      if (mounted) setNotice({ area: 'load', text: 'No se pudo cargar la campaña.' });
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!campaignId) return;
    let mounted = true;
    setMetrics(null);
    setMetricsError(false);
    readVisitMetricSummary(campaignId).then(current => {
      if (mounted) setMetrics(current);
    }).catch(() => { if (mounted) setMetricsError(true); });
    return () => { mounted = false; };
  }, [campaignId]);

  async function applyChange(area: 'publication' | 'draft', action: () => Promise<VisitCampaign | null>, confirmation: string) {
    if (busy) return;
    setBusy(true);
    setNotice({ area, text: 'Guardando…' });
    try {
      const updated = await action();
      if (!updated) {
        setNotice({ area, text: 'La campaña cambió en otra sesión. Recarga el panel antes de seguir.' });
        return;
      }
      setCampaign(updated);
      setDirty(false);
      setNotice({ area, text: confirmation });
      if (area === 'draft') draftTitle.current?.focus({ preventScroll: true });
    } catch {
      setNotice({ area, text: 'No se pudo guardar el cambio. Inténtalo de nuevo.' });
    } finally {
      setBusy(false);
    }
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!campaign || !dirty) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get('title') ?? '').trim();
    const description = String(fields.get('description') ?? '').trim();
    const starts = String(fields.get('starts') ?? '');
    const ends = String(fields.get('ends') ?? '');
    if (!title || !description || (starts && ends && ends <= starts)) {
      setNotice({ area: 'draft', text: 'Completa el título y el texto. El fin debe ser posterior al inicio.' });
      return;
    }
    if (title === campaign.title && description === campaign.description
        && starts === localCampaignDate(campaign.starts_at) && ends === localCampaignDate(campaign.ends_at)) {
      setDirty(false);
      setNotice({ area: 'draft', text: 'El borrador está al día.' });
      return;
    }
    const draft = { title, description, starts_at: campaignTimestamp(starts), ends_at: campaignTimestamp(ends) };
    void applyChange('draft', () => saveVisitCampaign(campaign.revision, draft), 'Borrador guardado. Puedes aprobarlo para publicarlo.');
  }

  async function addRedemption() {
    if (!campaignId || busy) return;
    setBusy(true);
    setNotice({ area: 'measurement', text: 'Registrando asesoría…' });
    try {
      if (pendingRedemption.current?.campaignId !== campaignId) {
        pendingRedemption.current = { campaignId, id: crypto.randomUUID() };
      }
      const saved = await recordVisitRedemption(campaignId, pendingRedemption.current.id);
      if (!saved) {
        setNotice({ area: 'measurement', text: 'La campaña no admite registros en este momento.' });
        return;
      }
      pendingRedemption.current = null;
      setNotice({ area: 'measurement', text: 'Asesoría presencial registrada.' });
      try {
        setMetrics(await readVisitMetricSummary(campaignId));
        setMetricsError(false);
      } catch {
        setMetricsError(true);
      }
    } catch {
      setNotice({ area: 'measurement', text: 'No se pudo confirmar el registro. Vuelve a intentarlo.' });
    } finally {
      setBusy(false);
    }
  }

  if (!campaign) return <p className="visit-editor-card" role="status">{notice.text}</p>;

  const status = campaignStatus(campaign);
  const endDatePassed = !!campaign.ends_at && Date.parse(campaign.ends_at) <= Date.now();
  const canRecord = campaign.published_at && (!campaign.starts_at || Date.parse(campaign.starts_at) <= Date.now());
  const publicationHint = dirty ? 'Guarda los cambios del borrador para continuar.'
    : endDatePassed && !campaign.approved_at ? 'Actualiza la vigencia para publicar la campaña.'
      : status === 'scheduled' ? 'Se mostrará en el sitio cuando empiece la vigencia.'
        : status === 'draft' ? 'Aprueba el borrador para mostrarlo en el sitio.' : '';

  return (
    <div className="visit-editor">
      <section className="visit-editor-card visit-publication" aria-labelledby="visit-publication-title">
        <div>
          <div className="visit-publication-status">
            <h2 id="visit-publication-title">Publicación</h2>
            <strong className="visit-status" data-state={status}>{campaignStatusLabels[status]}</strong>
          </div>
          {publicationHint && <p className="visit-editor-note" id="visit-publication-hint">{publicationHint}</p>}
        </div>
        <button type="button" className={campaign.approved_at ? 'visit-button' : 'visit-button visit-button-primary'}
          disabled={busy || dirty || (!campaign.approved_at && endDatePassed)}
          aria-describedby={publicationHint ? 'visit-publication-hint' : undefined}
          onClick={() => void applyChange('publication',
            () => setVisitCampaignApproval(campaign.revision, !campaign.approved_at),
            campaign.approved_at ? 'Campaña pausada.' : 'Campaña aprobada. Se mostrará durante las fechas configuradas.',
          )}>
          {campaign.approved_at ? 'Pausar campaña' : 'Aprobar y publicar campaña'}
        </button>
        <p className="visit-feedback" role="status">{notice.area === 'publication' ? notice.text : ''}</p>
      </section>

      <section className="visit-editor-card visit-draft" aria-labelledby="visit-draft-title">
        <h2 id="visit-draft-title" ref={draftTitle} tabIndex={-1}>Texto y vigencia</h2>
        <form key={campaign.revision} className="visit-editor-form" onSubmit={saveDraft} onChange={() => setDirty(true)}>
          <fieldset disabled={busy}>
            <label>Título<input name="title" required maxLength={120} defaultValue={campaign.title}/></label>
            <label>Texto<textarea name="description" required maxLength={500} rows={4} defaultValue={campaign.description}/></label>
            <p className="visit-editor-note" id="visit-date-note">La vigencia es opcional. Las fechas se ingresan en hora de Ecuador.</p>
            <div className="visit-dates">
              <label>Inicio<input type="datetime-local" name="starts" aria-describedby="visit-date-note"
                defaultValue={localCampaignDate(campaign.starts_at)}/></label>
              <label>Fin<input type="datetime-local" name="ends" aria-describedby="visit-date-note"
                defaultValue={localCampaignDate(campaign.ends_at)}/></label>
            </div>
            <div className="visit-editor-actions">
              <button className="visit-button visit-button-primary" disabled={!dirty}>Guardar borrador</button>
              <small>Guardar crea una nueva versión que requiere aprobación.</small>
            </div>
          </fieldset>
        </form>
        <p className="visit-feedback" role="status">{notice.area === 'draft' ? notice.text : ''}</p>
      </section>

      <section className="visit-editor-card visit-measurement" aria-labelledby="visit-measurement-title">
        <h2 id="visit-measurement-title">Medición de esta versión</h2>
        {metricsError ? <p className="visit-editor-note" role="status">No se pudieron cargar las métricas. Recarga el panel.</p>
          : metrics ? <CampaignMetrics counts={metrics[0]}/>
            : <p className="visit-editor-note" role="status">Cargando métricas…</p>}
        <p className="visit-editor-note">Las vistas y los clics se cuentan una vez por sesión del navegador.</p>
        {canRecord && <div className="visit-redemption">
          <p className="visit-editor-note">Registra las asesorías de visitantes que mencionaron la web.</p>
          <button type="button" className="visit-button" disabled={busy} onClick={() => void addRedemption()}>
            Registrar una asesoría presencial
          </button>
        </div>}
        <p className="visit-feedback" role="status">{notice.area === 'measurement' ? notice.text : ''}</p>
        {!metricsError && metrics && <details className="visit-history">
          <summary>Totales de todas las versiones</summary>
          <CampaignMetrics counts={metrics[1]}/>
        </details>}
      </section>
    </div>
  );
}
