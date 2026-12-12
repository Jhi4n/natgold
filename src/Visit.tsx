import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowUpRight, Clock, MapPin } from 'lucide-react';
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
  const maps = mapsUrl ? httpsUrl(mapsUrl) : null;
  const embed = mapsEmbedUrl ? httpsUrl(mapsEmbedUrl) : null;
  const whatsapp = whatsappUrl ? httpsUrl(whatsappUrl) : null;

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
      {embed?.origin === 'https://www.google.com' && embed.pathname === '/maps/embed' && (
        <iframe className="visit-map" title="Ubicación de la barbería en Google Maps" src={embed.href}
          width={600} height={450} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/>
      )}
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

function campaignStatus(campaign: VisitCampaign) {
  if (!campaign.approved_at) return campaign.published_at ? 'Pausada' : 'Borrador pendiente de aprobación';
  if (campaign.ends_at && Date.parse(campaign.ends_at) <= Date.now()) return 'Finalizada';
  if (campaign.starts_at && Date.parse(campaign.starts_at) > Date.now()) return 'Programada';
  return 'Activa';
}

function CampaignMetrics({ counts }: { counts: VisitMetrics }) {
  return <dl className="visit-metrics">{Object.entries(visitEventLabels).map(([key, label]) => (
    <div key={key}><dt>{label}</dt><dd>{counts[key as keyof VisitMetrics].toLocaleString('es-EC')}</dd></div>
  ))}</dl>;
}

export function VisitCampaignPanel() {
  const [campaign, setCampaign] = useState<VisitCampaign | null>(null);
  const [metrics, setMetrics] = useState<[VisitMetrics, VisitMetrics] | null>(null);
  const [message, setMessage] = useState('Cargando campaña…');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [metricsError, setMetricsError] = useState(false);
  const pendingRedemption = useRef<{ campaignId: string; id: string } | null>(null);
  const campaignId = campaign?.campaign_id;

  useEffect(() => {
    let mounted = true;
    readVisitCampaign().then(current => {
      if (!mounted) return;
      setCampaign(current);
      setMessage(current ? '' : 'No se pudo cargar la campaña.');
    }).catch(() => { if (mounted) setMessage('No se pudo cargar la campaña.'); });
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

  async function applyChange(action: () => Promise<VisitCampaign | null>, confirmation: string) {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await action();
      if (!updated) {
        setMessage('La campaña cambió en otra sesión. Recarga el panel antes de seguir.');
        return;
      }
      setCampaign(updated);
      setDirty(false);
      setMessage(confirmation);
    } catch {
      setMessage('No se pudo guardar el cambio. Inténtalo de nuevo.');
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
      setMessage('Completa el título y el texto. El fin debe ser posterior al inicio.');
      return;
    }
    if (title === campaign.title && description === campaign.description
        && starts === localCampaignDate(campaign.starts_at) && ends === localCampaignDate(campaign.ends_at)) {
      setDirty(false);
      setMessage('El borrador está al día.');
      return;
    }
    const draft = { title, description, starts_at: campaignTimestamp(starts), ends_at: campaignTimestamp(ends) };
    void applyChange(() => saveVisitCampaign(campaign.revision, draft), 'Borrador guardado. Puedes aprobarlo para publicarlo.');
  }

  async function addRedemption() {
    if (!campaignId || busy) return;
    setBusy(true);
    try {
      if (pendingRedemption.current?.campaignId !== campaignId) {
        pendingRedemption.current = { campaignId, id: crypto.randomUUID() };
      }
      const saved = await recordVisitRedemption(campaignId, pendingRedemption.current.id);
      if (!saved) {
        setMessage('La campaña no admite registros en este momento.');
        return;
      }
      pendingRedemption.current = null;
      setMessage('Asesoría presencial registrada.');
      try {
        setMetrics(await readVisitMetricSummary(campaignId));
        setMetricsError(false);
      } catch {
        setMetricsError(true);
      }
    } catch {
      setMessage('No se pudo confirmar el registro. Vuelve a intentarlo.');
    } finally {
      setBusy(false);
    }
  }

  const ended = campaign?.ends_at && Date.parse(campaign.ends_at) <= Date.now();
  const canRecord = campaign?.published_at && (!campaign.starts_at || Date.parse(campaign.starts_at) <= Date.now());

  return (
    <section className="visit-editor" aria-labelledby="visit-editor-title">
      <h2 id="visit-editor-title">Campaña Visítanos</h2>
      {campaign && <>
        <p>Estado <strong>{campaignStatus(campaign)}</strong></p>
        <form key={campaign.revision} className="panel-form" onSubmit={saveDraft} onChange={() => setDirty(true)}>
          <fieldset disabled={busy}>
            <label>Título<input name="title" required maxLength={120} defaultValue={campaign.title}/></label>
            <label>Texto<textarea name="description" required maxLength={500} defaultValue={campaign.description}/></label>
            <label>Inicio opcional, hora de Ecuador<input type="datetime-local" name="starts" defaultValue={localCampaignDate(campaign.starts_at)}/></label>
            <label>Fin opcional, hora de Ecuador<input type="datetime-local" name="ends" defaultValue={localCampaignDate(campaign.ends_at)}/></label>
            <button className="outline" disabled={!dirty}>Guardar borrador</button>
            <small>Guardar cambios deja la campaña pendiente de aprobación y abre una nueva medición.</small>
          </fieldset>
        </form>
        <button type="button" className="gold" disabled={busy || dirty || (!campaign.approved_at && !!ended)}
          onClick={() => void applyChange(
            () => setVisitCampaignApproval(campaign.revision, !campaign.approved_at),
            campaign.approved_at ? 'Campaña pausada.' : 'Campaña aprobada. Se mostrará durante las fechas configuradas.',
          )}>
          {campaign.approved_at ? 'Pausar campaña' : 'Aprobar y publicar campaña'}
        </button>
        <h3>Medición de esta versión</h3>
        <p>Las vistas y los clics se cuentan una vez por sesión del navegador. Registra aquí las asesorías presenciales de visitantes que mencionaron la web.</p>
        {metricsError ? <p>No se pudieron cargar las métricas. Recarga el panel.</p> : metrics && <>
          <CampaignMetrics counts={metrics[0]}/>
          <details className="visit-history">
            <summary>Totales de todas las versiones</summary>
            <CampaignMetrics counts={metrics[1]}/>
          </details>
        </>}
        {canRecord && <button type="button" className="outline" disabled={busy} onClick={() => void addRedemption()}>
          Registrar una asesoría presencial
        </button>}
      </>}
      <p role="status">{message}</p>
    </section>
  );
}
