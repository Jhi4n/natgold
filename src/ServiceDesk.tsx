import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Plus, Search, UserRound } from 'lucide-react';
import { readContent, offerTime } from './content';
import type { Offer } from './content';
import { LoyaltyActivation } from './Loyalty';
import { readPublicGoldCampaign } from './GoldCampaignApi';
import {
  channels, formatCount, formatMoney, formatSaleDate, getBarbers, getClientHistory, getServices,
  operationError, payments, recordSale, saveClient, searchClients,
} from './operations';
import type { Barber, Channel, Client, ClientHistory, Payment, Sale, Service } from './operations';

export function ChannelOptions() {
  return <>{Object.entries(channels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>;
}

function clientLabel(client: Client) {
  return client.name || client.phone || 'Cliente';
}

function ClientSearch({ onSelect, revision = 0 }: { onSelect: (client: Client) => void; revision?: number }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      searchClients(query.trim()).then(rows => { if (current) setResults(rows); })
        .catch(error => { if (current) setError(operationError(error, 'No se pudieron buscar clientes.')); })
        .finally(() => { if (current) setLoading(false); });
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query, revision]);

  return <div className="ops-stack">
    <label className="ops-search"><Search size={18} aria-hidden="true"/>
      <input type="search" value={query} onChange={event => setQuery(event.target.value)}
        aria-label="Buscar cliente por nombre o celular" placeholder="Nombre o celular" maxLength={100}/>
    </label>
    {loading ? <p className="ops-muted" role="status">Buscando clientes…</p> : error ? <p className="ops-error" role="alert">{error}</p>
      : results.length ? <ul className="ops-match-list">{results.map(client => <li key={client.id}>
        <button type="button" onClick={() => onSelect(client)}><UserRound size={17} aria-hidden="true"/>
          <span><strong>{clientLabel(client)}</strong>{client.name && client.phone && <small>{client.phone}</small>}</span>
        </button>
      </li>)}</ul> : <p className="ops-muted">{query ? 'No encontramos coincidencias.' : 'Todavía no hay clientes registrados.'}</p>}
  </div>;
}

function ClientEditor({ client, channel, onSaved, onCancel }: {
  client?: Client; channel?: Channel; onSaved: (client: Client) => void; onCancel: () => void;
}) {
  const id = useRef(client?.id ?? crypto.randomUUID());
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const phone = field('phone').replace(/[\s().-]/g, '');
    const consent = field('consent');
    if (!field('name') && !phone) {
      setError('Ingresa el nombre o el celular para crear la ficha.');
      return;
    }
    if (consent === 'yes' && !phone) {
      setError('Ingresa el celular para guardar el permiso de contacto.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await saveClient(id.current, {
        name: field('name') || null, phone: phone || null, contact_opt_in: consent === '' ? null : consent === 'yes',
        acquisition_channel: (field('channel') || 'unknown') as Channel,
        age: field('age') ? Number(field('age')) : null, interest: field('interest') || null,
      }, client?.updated_at ?? null);
      onSaved(saved);
    } catch (error) {
      setError(operationError(error, 'No se pudo guardar la ficha. Revisa los datos y vuelve a intentar.'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <form className="ops-card ops-stack" onSubmit={submit} aria-busy={busy}>
    <h2>{client ? 'Editar ficha' : 'Nuevo cliente'}</h2>
    <fieldset className="ops-grid" disabled={busy}>
      <label>Nombre<input name="name" defaultValue={client?.name ?? ''} maxLength={100} autoComplete="name"/></label>
      <label>Celular<input name="phone" type="tel" defaultValue={client?.phone ?? ''} maxLength={25} autoComplete="tel"/></label>
      <label>Canal de adquisición<select name="channel" defaultValue={client?.acquisition_channel ?? channel ?? 'unknown'}><ChannelOptions/></select></label>
      <label>Permiso para enviar promociones<select name="consent" defaultValue={client?.contact_opt_in == null ? '' : client.contact_opt_in ? 'yes' : 'no'}>
        <option value="">Sin registrar</option><option value="yes">Autorizado por el cliente</option><option value="no">Sin autorización</option>
      </select></label>
    </fieldset>
    <details open={client?.age != null || !!client?.interest ? true : undefined}>
      <summary>Edad e intereses (opcional)</summary>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Edad<input name="age" type="number" min="1" max="120" defaultValue={client?.age ?? ''}/></label>
        <label>Intereses<input name="interest" maxLength={120} defaultValue={client?.interest ?? ''} placeholder="Ej. asesoría de estilo"/></label>
      </fieldset>
    </details>
    {error && <p className="ops-error" role="alert">{error}</p>}
    <div className="ops-actions">
      <button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cliente'}</button>
      <button className="ops-button" type="button" onClick={onCancel} disabled={busy}>Cancelar</button>
    </div>
  </form>;
}

export function ServiceDesk({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const [client, setClient] = useState<Client | null>(null);
  const [clientMode, setClientMode] = useState<'search' | 'create' | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [goldActive, setGoldActive] = useState(false);
  const [service, setService] = useState('');
  const [promotion, setPromotion] = useState('');
  const [amount, setAmount] = useState('');
  const [channel, setChannel] = useState<Channel>('unknown');
  const [gold, setGold] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [offerError, setOfferError] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const saleId = useRef(crypto.randomUUID());
  const saving = useRef(false);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setCatalogError('');
    Promise.all([getServices(), getBarbers()]).then(([services, barbers]) => {
      if (!current) return;
      setServices(services);
      setBarbers(barbers.filter(barber => barber.active));
    }).catch(error => { if (current) setCatalogError(operationError(error, 'No se pudieron cargar los servicios y barberos.')); })
      .finally(() => { if (current) setLoading(false); });
    readContent().then(({ data }) => { if (current) { setOffers(data.offers); setOfferError(false); } })
      .catch(() => { if (current) setOfferError(true); });
    readPublicGoldCampaign().then(campaign => { if (current) setGoldActive(campaign?.status === 'active'); })
      .catch(() => { if (current) setGoldActive(false); });
    return () => { current = false; };
  }, [revision]);

  const now = Date.now();
  const validOffers = offers.filter(offer => service && (!offer.kind || offer.kind === 'promotion') && offer.service === Number(service)
    && offer.price != null && offerTime(offer.starts) <= now && now < offerTime(offer.ends));
  const activePromotion = validOffers.find(offer => offer.id === promotion);
  const canMarkGold = !!client && channel === 'web' && goldActive;

  function selectClient(selected: Client) {
    setClient(selected);
    setClientMode(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || loading || catalogError) return;
    if (promotion && (!activePromotion || offerTime(activePromotion.ends) <= Date.now())) {
      setError('La promoción venció. Selecciona otra o continúa sin promoción.');
      return;
    }
    const form = event.currentTarget;
    const fields = new FormData(form);
    saving.current = true;
    setBusy(true);
    setReceipt(null);
    setError('');
    try {
      const sale = await recordSale(saleId.current, {
        service_id: Number(service), barber_id: String(fields.get('barber')), amount: Number(fields.get('amount')),
        payment_method: String(fields.get('payment')) as Payment, channel, client_id: client?.id ?? null,
        promotion_id: activePromotion?.id ?? null, gold_eligible: canMarkGold && gold,
      });
      saleId.current = crypto.randomUUID();
      form.reset();
      setClient(null);
      setClientMode(null);
      setService('');
      setPromotion('');
      setAmount('');
      setChannel('unknown');
      setGold(false);
      setReceipt(sale);
      onChanged();
    } catch (error) {
      setError(operationError(error, 'No se pudo guardar la venta. Revisa los datos y vuelve a intentar.'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <div className="ops ops-stack">
    {receipt && <div className="ops-success" role="status"><CheckCircle2 size={20} aria-hidden="true"/>
      <span>Servicio registrado · {receipt.service_name} · {formatMoney(receipt.amount)} · <a href="#historial">Ver historial</a></span>
    </div>}
    <section className="ops-card ops-stack" aria-labelledby="ops-sale-client">
      <div className="ops-card-heading"><div><h2 id="ops-sale-client">Cliente</h2>
        <p>{client ? clientLabel(client) : 'Venta anónima'}</p></div>
        <div className="ops-actions">
          <button type="button" className="ops-button" disabled={busy} aria-expanded={clientMode === 'search'}
            onClick={() => setClientMode(clientMode === 'search' ? null : 'search')}><Search size={17}/> Buscar</button>
          <button type="button" className="ops-button" disabled={busy} aria-expanded={clientMode === 'create'}
            onClick={() => setClientMode(clientMode === 'create' ? null : 'create')}><Plus size={17}/> Nuevo</button>
          {client && <button type="button" className="ops-button" disabled={busy} onClick={() => { setClient(null); setGold(false); }}>Quitar cliente</button>}
        </div>
      </div>
      {clientMode === 'search' && !busy && <ClientSearch onSelect={selectClient} revision={revision}/>}
    </section>
    {clientMode === 'create' && <ClientEditor channel={channel} onSaved={selectClient} onCancel={() => setClientMode(null)}/>}
    <form className="ops-card ops-stack" onSubmit={submit} aria-busy={busy || loading}>
      <h2>Detalle del servicio</h2>
      {loading && <p className="ops-muted" role="status">Cargando el catálogo…</p>}
      {catalogError && <p className="ops-error" role="alert">{catalogError} <button type="button" className="ops-button" onClick={onChanged}>Reintentar</button></p>}
      {!loading && !catalogError && !barbers.length && <p className="ops-muted">Agrega un barbero activo desde Barberos para registrar ventas.</p>}
      <fieldset className="ops-grid" disabled={busy || loading || !!catalogError || clientMode === 'create'}>
        <label>Servicio<select required value={service} onChange={event => { setService(event.target.value); setPromotion(''); setAmount(''); }}>
          <option value="">Seleccionar servicio</option>
          {services.map(service => <option value={service.id} key={service.id}>{service.name}</option>)}
        </select></label>
        <label>Barbero<select name="barber" required defaultValue=""><option value="">Seleccionar barbero</option>
          {barbers.map(barber => <option value={barber.id} key={barber.id}>{barber.name}</option>)}
        </select></label>
        {(!!validOffers.length || promotion) && <label>Promoción<select value={promotion} onChange={event => setPromotion(event.target.value)}>
          <option value="">Sin promoción</option>
          {promotion && !activePromotion && <option value={promotion}>Promoción vencida</option>}
          {validOffers.map(offer => <option value={offer.id} key={offer.id}>{offer.title}</option>)}
        </select></label>}
        <label>Importe cobrado (USD)<input name="amount" type="number" inputMode="decimal" min="0" max="999999.99" step="0.01"
          required readOnly={!!activePromotion} value={activePromotion?.price ?? amount} onChange={event => setAmount(event.target.value)}/></label>
        <label>Método de pago<select name="payment" defaultValue="cash">
          {Object.entries(payments).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></label>
        <label>¿Cómo llegó el cliente?<select value={channel} onChange={event => { setChannel(event.target.value as Channel); setGold(false); }}>
          <ChannelOptions/>
        </select></label>
        {canMarkGold && <label className="ops-check"><input type="checkbox" checked={gold} onChange={event => setGold(event.target.checked)}/>
          Validar esta visita para Cliente de Oro</label>}
      </fieldset>
      {offerError && <p className="ops-muted">Las promociones no están disponibles en este momento.</p>}
      {error && <p className="ops-error" role="alert">{error}</p>}
      <div className="ops-actions"><button type="submit" className="admin-primary"
        disabled={busy || loading || !!catalogError || !barbers.length || clientMode === 'create'}>{busy ? 'Guardando…' : 'Registrar servicio'}</button></div>
    </form>
  </div>;
}

export function ClientsPage({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const [selected, setSelected] = useState<Client | null>(null);
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null);
  const [history, setHistory] = useState<ClientHistory | null>(null);
  const [error, setError] = useState('');
  const clientId = selected?.id;

  useEffect(() => {
    let current = true;
    setHistory(null);
    setError('');
    if (clientId) getClientHistory(clientId).then(history => { if (current) setHistory(history); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo cargar el historial.')); });
    return () => { current = false; };
  }, [clientId, revision]);

  return <div className="ops ops-stack">
    <section className="ops-card ops-stack"><div className="ops-card-heading"><h2>Buscar clientes</h2>
      <button type="button" className="ops-button" onClick={() => setEditing('new')}><Plus size={18}/> Nuevo cliente</button>
    </div><ClientSearch revision={revision} onSelect={client => { setSelected(client); setEditing(null); }}/></section>
    {editing && <ClientEditor key={editing === 'edit' ? selected?.id : 'new'} client={editing === 'edit' ? selected ?? undefined : undefined}
      onCancel={() => setEditing(null)} onSaved={client => { setSelected(client); setEditing(null); onChanged(); }}/>}
    {selected && !editing && <>
      <section className="ops-card ops-stack" aria-labelledby="ops-client-detail">
        <div className="ops-card-heading"><div><h2 id="ops-client-detail">{clientLabel(selected)}</h2>
          {selected.name && selected.phone && <p>{selected.phone}</p>}</div>
          <button className="ops-button" type="button" onClick={() => setEditing('edit')}>Editar ficha</button>
        </div>
        <dl className="ops-detail-grid">
          <div><dt>Alta</dt><dd>{formatSaleDate(selected.created_at)}</dd></div>
          <div><dt>Adquisición</dt><dd>{channels[selected.acquisition_channel ?? 'unknown']}</dd></div>
          <div><dt>Permiso de marketing</dt><dd>{selected.contact_opt_in == null ? 'Sin registrar' : selected.contact_opt_in ? 'Autorizado' : 'Sin autorización'}</dd></div>
          {selected.age != null && <div><dt>Edad</dt><dd>{selected.age}</dd></div>}
          {selected.interest && <div><dt>Intereses</dt><dd>{selected.interest}</dd></div>}
        </dl>
      </section>
      <LoyaltyActivation key={selected.id} clientId={selected.id}/>
      <section className="ops-card ops-stack"><h2>Visitas e historial</h2>
        {error ? <p className="ops-error" role="alert">{error}</p> : !history ? <p className="ops-muted" role="status">Cargando historial…</p> : <>
          <dl className="ops-detail-grid">
            <div><dt>Visitas</dt><dd>{formatCount(history.visits)}</dd></div>
            <div><dt>Última visita</dt><dd>{history.last_visit ? formatSaleDate(history.last_visit) : 'Sin visitas'}</dd></div>
            <div><dt>Gasto acumulado</dt><dd>{formatMoney(history.total_spent)}</dd></div>
            <div><dt>Barbero habitual</dt><dd>{history.usual_barber ?? 'Sin datos'}</dd></div>
          </dl>
          {history.services.length ? <ul className="ops-recent">{history.services.map(sale => <li key={sale.id}>
            <div><strong>{sale.service_name}</strong><small>{formatSaleDate(sale.created_at)} · {sale.barber_name}{sale.voided_at ? ' · Anulada' : ''}</small></div><span>{formatMoney(sale.amount)}</span>
          </li>)}</ul> : <p className="ops-muted">Todavía no hay servicios válidos para este cliente.</p>}
        </>}
      </section>
    </>}
  </div>;
}
