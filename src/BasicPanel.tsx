import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Globe, History, Trophy } from 'lucide-react';
import {
  basicChannels, confirmBasicGold, correctBasicVisit, readBasicCatalog, readBasicGold, readBasicImpact,
  readBasicVisits, recordBasicVisit, searchBasicClients,
} from './basicPanelApi';
import type { BasicCatalog, BasicChannel, BasicClient, BasicGold, BasicImpact, BasicVisit, VisitInput } from './basicPanelApi';
import { channels, formatCount, formatMoney, formatSaleDate, operationError, payments, periodRange } from './operations';
import { dayOffset } from './adminReports';
import { recordGoldCampaignReward } from './GoldCampaignApi';
import './operations.css';
import './basic-panel.css';

const reportError = (error: unknown, fallback: string) => operationError(error, fallback, 'panel-basico.sql');
const typeLabel = { new: 'Nuevo', returning: 'Recurrente', unknown: 'Sin clasificar' };
function ChannelOptions() {
  return <>{Object.entries(basicChannels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</>;
}

function ClientLookup({ onSelect, disabled = false }: { onSelect: (client: BasicClient) => void; disabled?: boolean }) {
  const [query, setQuery] = useState('');
  const [clients, setClients] = useState<BasicClient[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setClients([]); setError('');
    if (!query.trim()) { setLoading(false); return; }
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchBasicClients(query).then(rows => { if (active) setClients(rows); })
        .catch(error => { if (active) setError(reportError(error, 'No se pudieron buscar clientes.')); })
        .finally(() => { if (active) setLoading(false); });
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);
  return <div className="ops-stack"><label>Buscar un cliente existente
    <input type="search" value={query} maxLength={120} disabled={disabled} placeholder="Nombre o celular"
      onChange={event => setQuery(event.target.value)}/></label>
    {loading && <p role="status">Buscando…</p>}
    {query.trim() && !loading && !error && !clients.length && <p className="ops-muted">Sin coincidencias.</p>}
    {!!clients.length && <ul className="ops-match-list">{clients.map(client => <li key={client.id}>
      <button type="button" disabled={disabled} onClick={() => { onSelect(client); setQuery(''); }}>
        <span><strong>{client.name || client.phone}</strong>{client.name && <small>{client.phone}</small>}</span>
      </button></li>)}</ul>}
    {error && <p role="alert" className="ops-error">{error}</p>}
  </div>;
}

export function BasicVisitForm({ revision, onChanged, campaignAllowed }: { revision: number; onChanged: () => void; campaignAllowed: boolean }) {
  const [catalog, setCatalog] = useState<BasicCatalog | null>(null);
  const [campaign, setCampaign] = useState<BasicGold | null>(null);
  const [client, setClient] = useState<BasicClient | null>(null);
  const [channel, setChannel] = useState<BasicChannel>('unknown');
  const [gold, setGold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<BasicVisit | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const identityDetails = useRef<HTMLDetailsElement>(null);
  const request = useRef<{ id: string; input: VisitInput } | null>(null);
  useEffect(() => {
    let active = true;
    readBasicCatalog().then(value => { if (active) setCatalog(value); })
      .catch(error => { if (active) setError(reportError(error, 'No se pudo cargar el catálogo.')); });
    if (campaignAllowed) readBasicGold().then(value => { if (active) setCampaign(value); }).catch(() => {});
    return () => { active = false; };
  }, [revision, attempt, campaignAllowed]);
  const campaignOpen = !!campaign?.approved_at && !campaign.ended_at && !campaign.winner_sale_id;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: VisitInput = request.current?.input ?? {
      service_id: Number(data.get('service')), amount: Number(data.get('amount')), payment: String(data.get('payment')) as VisitInput['payment'],
      channel, type: String(data.get('type')) as VisitInput['type'], client_id: client?.id || null,
      name: client ? null : String(data.get('name') || '').trim() || null,
      phone: client ? null : String(data.get('phone') || '').trim() || null, gold: gold && channel === 'web' && campaignAllowed,
    };
    if (input.gold && !client && !input.name && !input.phone) { setError('Identifica al participante con nombre o celular para evitar duplicados.'); return; }
    if (input.gold && input.amount <= 0) { setError('La campaña requiere una visita pagada válida.'); return; }
    // Freeze the ID and payload until the server answers. A lost response can be
    // retried safely without creating a second visit or a second participation.
    request.current ??= { id: crypto.randomUUID(), input };
    lock.current = true; setBusy(true); setError(''); setReceipt(null);
    try {
      const saved = await recordBasicVisit(request.current.id, request.current.input);
      setReceipt(saved); request.current = null; form.reset(); setClient(null); setChannel('unknown'); setGold(false); onChanged();
    } catch (error) {
      // A SQL validation error rolls back the whole transaction. Only ambiguous
      // network failures keep the frozen request for a safe retry.
      if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        && /^(22|23|40|42|P0)/.test(error.code)) request.current = null;
      setError(reportError(error, 'No se pudo confirmar el registro. Revisa los datos y vuelve a intentarlo.'));
    }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="ops ops-stack basic-panel">
    {receipt && <div className="ops-success ops-card" role="status"><CheckCircle2 aria-hidden="true"/> Visita registrada · {receipt.service_name} · {formatMoney(receipt.amount)}</div>}
    <form className="ops-card ops-stack" onSubmit={submit}>
      <h2>Registrar visita</h2><p>Nombre y celular son opcionales. La fecha y la hora se guardan automáticamente.</p>
      <fieldset className="ops-stack" disabled={busy || !!request.current}>
        <div className="ops-grid">
          <label>Servicio realizado<select name="service" required defaultValue=""><option value="" disabled>Selecciona un servicio</option>
            {catalog?.services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label>
          <label>Valor efectivamente pagado ($)<input name="amount" type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" required/></label>
          <label>Tipo de cliente<select name="type" key={client?.id || 'anonymous'} defaultValue={client ? 'returning' : 'new'}>
            <option value="new">Nuevo</option><option value="returning">Recurrente</option></select></label>
          <label>Canal de llegada<select value={channel} onChange={event => { setChannel(event.target.value as BasicChannel); setGold(false); }}><ChannelOptions/></select></label>
          <label>Método de pago<select name="payment" required defaultValue=""><option value="" disabled>Selecciona el pago</option>
            {catalog?.payment_methods.map(payment => <option key={payment} value={payment}>{payments[payment]}</option>)}</select></label>
        </div>
        <details ref={identityDetails}><summary>{client ? `Cliente: ${client.name || client.phone}` : 'Identificar cliente (opcional)'}</summary>
          <div className="ops-stack"><ClientLookup onSelect={setClient}/>
            {client ? <div className="ops-actions"><strong>{client.name || client.phone}</strong>
              <button type="button" className="ops-button" onClick={() => setClient(null)}>Cambiar cliente</button></div>
              : <div className="ops-grid"><label>Nombre (opcional)<input name="name" autoComplete="off" maxLength={120}/></label>
                <label>Celular (opcional)<input name="phone" type="tel" autoComplete="off" maxLength={30}/></label></div>}
          </div>
        </details>
        {campaignAllowed && campaignOpen && channel === 'web' && <div className="ops-stack">
          <label className="ops-check"><input type="checkbox" checked={gold} onChange={event => {
            setGold(event.target.checked);
            if (event.target.checked && identityDetails.current) identityDetails.current.open = true;
          }}/>Confirmo que cumple las condiciones de Cliente de Oro</label>
          <p className="ops-preline">{campaign?.terms}</p><p>Una participación por cliente y campaña. Usa su ficha existente si ya está registrado.</p>
        </div>}
      </fieldset>
      {!catalog && !error && <p role="status">Cargando servicios…</p>}
      {error && <p className="ops-error" role="alert">{error}</p>}
      {!catalog && error && <button className="ops-button" type="button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Reintentar catálogo</button>}
      <div><button className="admin-primary" disabled={busy || !catalog?.services.length} type="submit">{busy ? 'Guardando…' : request.current ? 'Reintentar registro' : 'Guardar visita y pago'}</button></div>
    </form>
  </div>;
}

function Correction({ visit, onSaved, onCancel }: { visit: BasicVisit; onSaved: () => void; onCancel: () => void }) {
  const [catalog, setCatalog] = useState<BasicCatalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let active = true; readBasicCatalog().then(value => { if (active) setCatalog(value); })
    .catch(error => { if (active) setError(reportError(error, 'No se pudo cargar el catálogo.')); }); return () => { active = false; }; }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    const form = new FormData(event.currentTarget); setBusy(true); setError('');
    try { await correctBasicVisit(visit, { service: Number(form.get('service')), amount: Number(form.get('amount')),
      channel: String(form.get('channel')), type: String(form.get('type')), payment: String(form.get('payment')), reason: String(form.get('reason')).trim() }); onSaved(); }
    catch (error) { setError(reportError(error, 'No se pudo corregir la visita. Las participaciones confirmadas deben conservar su validez.')); }
    finally { setBusy(false); }
  }
  return <form className="ops-card ops-stack" onSubmit={submit}><h2>Corregir visita</h2><p>{formatSaleDate(visit.created_at)} · {visit.client_name || 'Sin identificar'}</p>
    <fieldset className="ops-grid" disabled={busy || !catalog}>
      <label>Servicio<select name="service" defaultValue={visit.service_id}>{catalog?.services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label>
      <label>Valor pagado ($)<input name="amount" type="number" step="0.01" min="0" max="9999999999.99" defaultValue={visit.amount} required/></label>
      <label>Canal<select name="channel" defaultValue={visit.channel}><ChannelOptions/></select></label>
      <label>Tipo<select name="type" defaultValue={visit.visit_type}><option value="new">Nuevo</option><option value="returning">Recurrente</option></select></label>
      <label>Método de pago<select name="payment" defaultValue={visit.payment_method}>{catalog?.payment_methods.map(payment => <option key={payment} value={payment}>{payments[payment]}</option>)}</select></label>
      <label>Motivo de la corrección<input name="reason" minLength={3} maxLength={240} required/></label>
    </fieldset>
    {error && <p role="alert" className="ops-error">{error}</p>}
    <div className="ops-actions"><button type="submit" className="admin-primary" disabled={busy || !catalog}>{busy ? 'Guardando…' : 'Guardar corrección'}</button>
      <button type="button" className="ops-button" disabled={busy} onClick={onCancel}>Cerrar</button></div>
  </form>;
}

export function BasicHistory({ revision, onChanged, canCorrect, campaignAllowed, canRegister }: {
  revision: number; onChanged: () => void; canCorrect: boolean; campaignAllowed: boolean; canRegister: boolean;
}) {
  const [filters, setFilters] = useState<{ from?: string; to?: string; query?: string; channel?: string; client?: string }>({});
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof readBasicVisits>> | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<BasicVisit | null>(null);
  const [confirm, setConfirm] = useState<BasicVisit | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true; setData(null); setError('');
    readBasicVisits({ ...filters, offset }).then(value => { if (active) setData(value); })
      .catch(error => { if (active) setError(reportError(error, 'No se pudo cargar el historial.')); });
    return () => { active = false; };
  }, [filters, offset, revision, reload]);
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const from = String(form.get('from') || ''); const to = String(form.get('to') || '');
    if (from && to && from > to) { setError('La fecha inicial debe ser anterior a la final.'); return; }
    setOffset(0); setFilters({ from, to, query: String(form.get('query') || ''), channel: String(form.get('channel') || '') });
  }
  async function participate() {
    if (!confirm || busy) return; setBusy(true); setError('');
    try { await confirmBasicGold(confirm.id); setConfirm(null); onChanged(); }
    catch (error) { setError(reportError(error, 'No se pudo confirmar. Verifica la vigencia, las condiciones y si el cliente ya participa.')); }
    finally { setBusy(false); }
  }
  return <div className="ops ops-stack basic-panel">
    <section className="ops-card ops-stack"><h2><History size={21} aria-hidden="true"/>Clientes y visitas</h2>
      <form className="ops-date-fields" onSubmit={filter}>
        <label>Nombre o celular<input name="query" type="search" maxLength={120}/></label>
        <label>Desde<input name="from" type="date"/></label><label>Hasta<input name="to" type="date"/></label>
        <label>Canal<select name="channel"><option value="">Todos</option><ChannelOptions/></select></label>
        <button type="submit" className="ops-button">Buscar</button>
      </form>
      <details><summary>Consultar un cliente identificado</summary><ClientLookup onSelect={client => { setFilters({ client: client.id }); setOffset(0); }}/></details>
      {filters.client && <div className="ops-actions"><p>Historial completo del cliente seleccionado</p><button className="ops-button" type="button" onClick={() => { setFilters({}); setOffset(0); }}>Ver todas las visitas</button></div>}
      {data ? data.entries.length ? <>
        <p>{formatCount(data.total)} visitas encontradas</p>
        <div className="ops-table-wrap" tabIndex={0} aria-label="Visitas registradas"><table><thead><tr>
          <th>Cliente</th><th>Fecha</th><th>Servicio</th><th>Valor pagado</th><th>Canal</th><th>Tipo</th><th>Acciones</th>
        </tr></thead><tbody>{data.entries.map(visit => <tr key={visit.id}>
          <td>{visit.client_id ? <button className="ops-button" type="button" onClick={() => { setFilters({ client: visit.client_id! }); setOffset(0); }}>{visit.client_name || visit.phone || 'Cliente identificado'}</button> : 'Sin identificar'}</td>
          <td>{formatSaleDate(visit.created_at)}</td><td>{visit.service_name}</td><td>{formatMoney(visit.amount)}</td><td>{channels[visit.channel]}</td><td>{typeLabel[visit.visit_type]}</td>
          <td><div className="ops-actions">{canCorrect && visit.editable && <button className="ops-button" type="button" onClick={() => setEditing(visit)}>Corregir</button>}
            {campaignAllowed && canRegister && !visit.gold_eligible && visit.channel === 'web' && visit.client_id && visit.amount > 0 && <button className="ops-button" type="button" onClick={() => setConfirm(visit)}>Validar Cliente de Oro</button>}
          </div></td>
        </tr>)}</tbody></table></div>
        <div className="ops-actions"><button type="button" className="ops-button" disabled={!offset} onClick={() => setOffset(value => value - 30)}>Anterior</button>
          <span>Página {offset / 30 + 1}</span><button type="button" className="ops-button" disabled={offset + 30 >= data.total} onClick={() => setOffset(value => value + 30)}>Siguiente</button></div>
      </> : <p>No hay visitas para estos filtros.</p> : !error && <p role="status">Consultando visitas…</p>}
      {error && <p role="alert" className="ops-error">{error} <button className="ops-button" type="button" onClick={() => setReload(value => value + 1)}>Reintentar</button></p>}
    </section>
    {editing && <Correction key={editing.id} visit={editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }}/>}
    {confirm && <section className="ops-card ops-stack"><h2>Confirmar participación válida</h2>
      <p>Confirma que la visita de {confirm.client_name || confirm.phone} cumple las condiciones de la campaña vigente. Cada cliente participa una vez por campaña.</p>
      <div className="ops-actions"><button className="admin-primary" type="button" disabled={busy} onClick={() => void participate()}>{busy ? 'Confirmando…' : 'Confirmar participación'}</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setConfirm(null)}>Cancelar</button></div></section>}
  </div>;
}

function MiniChart({ title, points, money = false }: { title: string; points: { label: string; value: number }[]; money?: boolean }) {
  const maximum = Math.max(1, ...points.map(point => point.value));
  return <section className="ops-card ops-stack"><h2>{title}</h2>
    <div className="basic-chart" role="img" aria-label={title}>{points.map(point => <div className="basic-chart-column" key={point.label}>
      <span title={`${point.label}: ${money ? formatMoney(point.value) : formatCount(point.value)}`}
        style={{ height: `${Math.max(0, point.value / maximum * 100)}%` }}/></div>)}</div>
    {points.length > 0 && <p className="basic-chart-labels">{money || points[0].label.match(/^\d{4}-/) ? <><span>{points[0].label}</span><span>{points.at(-1)?.label}</span></>
      : points.map(point => <span key={point.label}>{point.label}: {formatCount(point.value)}</span>)}</p>}
    <details><summary>Ver datos</summary><ul className="basic-chart-data">{points.map(point => <li key={point.label}>
      <span>{point.label}</span><strong>{money ? formatMoney(point.value) : formatCount(point.value)}</strong></li>)}</ul></details>
  </section>;
}

export function BasicDashboard({ revision, impactAllowed }: { revision: number; impactAllowed: boolean }) {
  const [period, setPeriod] = useState<'today' | 'last7' | 'month'>('month');
  const [data, setData] = useState<BasicImpact | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true; setData(null); setError('');
    if (!impactAllowed) return;
    const range = period === 'last7' ? { from: dayOffset(periodRange('today').to, -6), to: periodRange('today').to } : periodRange(period);
    readBasicImpact(range).then(value => { if (active) setData(value); })
      .catch(error => { if (active) setError(reportError(error, 'No se pudieron cargar los indicadores.')); });
    return () => { active = false; };
  }, [period, revision, impactAllowed, attempt]);
  return <div className="ops ops-stack basic-panel">
    <section className="ops-card ops-stack"><h2>Actividad de NATGOLD</h2><p>Consulta las visitas atendidas y el origen que registró tu equipo.</p>
      {impactAllowed && <div className="ops-actions" aria-label="Período">{([['today', 'Hoy'], ['last7', 'Últimos 7 días'], ['month', 'Este mes']] as const).map(([key, label]) =>
        <button key={key} className="ops-button" type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}</div>}
    </section>
    {error && <p role="alert" className="ops-error">{error} <button className="ops-button" type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
    {!data && !error && impactAllowed && <p role="status">Cargando indicadores…</p>}
    {data && <>
      <dl className="basic-metrics">{[
        ['Visitas registradas', formatCount(data.visits)], ['Ingresos totales registrados', formatMoney(data.revenue)],
        ['Clientes nuevos', formatCount(data.new_clients)], ['Visitas recurrentes', formatCount(data.returning_visits)],
        ['Visitas provenientes de la web', formatCount(data.web_visits)], ['Ingresos asociados a la web', formatMoney(data.web_revenue)],
        ['Porcentaje de visitas desde la web', `${data.web_percentage}%`],
      ].map(([label, value]) => <div className="ops-card" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p>Los ingresos corresponden a valores cobrados, no a ganancias netas. La atribución web usa el canal declarado de cada visita; no demuestra que esas ventas sean adicionales.</p>
      {!!data.unknown_type && <p>{formatCount(data.unknown_type)} visitas anteriores no tienen tipo de cliente identificado.</p>}
      <div className="ops-charts"><MiniChart title="Ingresos registrados por día" points={data.by_day.map(row => ({ label: row.day, value: row.revenue }))} money/>
        <MiniChart title="Visitas por canal de llegada" points={data.by_channel.map(row => ({ label: channels[row.channel], value: row.visits }))}/>
        <MiniChart title="Visitas desde la página web" points={data.by_day.map(row => ({ label: row.day, value: row.web_visits }))}/></div>
      <section className="ops-card ops-stack"><h2><Globe size={21} aria-hidden="true"/>Actividad digital</h2>
        <p>Interacciones aproximadas del sitio. Son distintas de las visitas físicas registradas.</p>
        <dl className="ops-detail-grid"><div><dt>Vistas de página</dt><dd>{formatCount(data.digital.page_views)}</dd></div>
          <div><dt>Clics en WhatsApp</dt><dd>{formatCount(data.digital.whatsapp_clicks)}</dd></div>
          <div><dt>Clics en ubicación</dt><dd>{formatCount(data.digital.maps_clicks)}</dd></div></dl>
      </section>
    </>}
  </div>;
}

export function BasicGoldCampaign({ revision, onChanged, canReward }: { revision: number; onChanged: () => void; canReward: boolean }) {
  const [data, setData] = useState<BasicGold | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { let active = true; setError(''); readBasicGold().then(value => { if (active) setData(value); })
    .catch(error => { if (active) setError(reportError(error, 'No se pudo cargar Cliente de Oro.')); }); return () => { active = false; }; }, [revision, attempt]);
  async function reward() {
    if (!data?.winner_sale_id || busy) return; setBusy(true); setError('');
    try { if (!await recordGoldCampaignReward(data.winner_sale_id)) throw new Error('Campaign changed'); setConfirm(false); onChanged(); }
    catch (error) { setError(reportError(error, 'No se pudo confirmar la entrega. Actualiza el estado de la campaña.')); }
    finally { setBusy(false); }
  }
  return <div className="ops ops-stack basic-panel"><section className="ops-card ops-stack"><h2><Trophy size={22} aria-hidden="true"/>Cliente de Oro</h2>
    {data ? <>
      <p>{data.rewarded_at ? 'Premio entregado' : data.ended_at ? 'Finalizada' : data.winner_sale_id ? 'Meta alcanzada' : data.approved_at ? 'Activa' : 'Pendiente de publicación'}</p>
      {data.approved_at && data.target && <><div className="ops-gold-progress"><strong>{formatCount(data.valid_visits)} / {formatCount(data.target)}</strong>
        <progress value={data.valid_visits} max={data.target} aria-label="Participaciones válidas"/></div>
        <h3>{data.prize}</h3><p className="ops-preline">{data.terms}</p></>}
      <p>Recepción confirma las participaciones desde Registrar visita o Clientes y visitas. Abrir el QR o recargar la web no suma participaciones.</p>
      {data.winner_sale_id && <p>Ganador: <strong>{data.winner_name || 'Cliente identificado'}</strong></p>}
      {data.rewarded_at && <p>Entrega confirmada: {formatSaleDate(data.rewarded_at)}</p>}
      {canReward && data.winner_sale_id && !data.ended_at && !confirm && <div><button className="admin-primary" type="button" onClick={() => setConfirm(true)}>Registrar entrega del premio</button></div>}
      {confirm && <div className="ops-stack"><p>Confirma que entregaste el premio a {data.winner_name || 'la persona ganadora'}.</p>
        <div className="ops-actions"><button type="button" className="admin-primary" disabled={busy} onClick={() => void reward()}>Confirmar entrega</button>
          <button type="button" className="ops-button" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button></div></div>}
    </> : !error && <p role="status">Consultando campaña…</p>}
    {error && <p role="alert" className="ops-error">{error} <button className="ops-button" type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p>}
  </section></div>;
}
