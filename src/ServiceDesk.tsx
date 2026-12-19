import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ArrowLeftRight, BadgeCheck, Banknote, Check, CheckCircle2, ClipboardList, CreditCard, Globe,
  Package, Plus, ScanFace, Scissors, Search, Sparkles, UserRound, Wallet, X,
} from 'lucide-react';
import { getCheckoutCatalog, recordSaleBatch } from './commerce';
import type { CatalogBarber, CatalogService, SaleOrder } from './commerce';
import { readContent, offerTime } from './content';
import type { Offer } from './content';
import { LoyaltyActivation } from './Loyalty';
import { readLoyaltyProgram } from './LoyaltyApi';
import { LoyaltyRewardsForClient } from './LoyaltyRewards';
import { readPublicGoldCampaign } from './GoldCampaignApi';
import {
  channels, formatCount, formatMoney, formatSaleDate, getClientHistory,
  operationError, payments, saveClient, searchClients,
} from './operations';
import type { Channel, Client, ClientHistory, Payment } from './operations';
import { listClientMetrics } from './panelSettings';
import {panelRpc} from './panelAccess';
import './service-desk.css';

export function ChannelOptions() {
  return <>{Object.entries(channels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>;
}

function clientLabel(client: Client) {
  return client.name || client.phone || 'Cliente';
}

export function ClientSearch({ onSelect, revision = 0, queryOnly = false, disabled = false, action,placeholder='Nombre o celular' }: {
  onSelect: (client: Client) => void; revision?: number; queryOnly?: boolean; disabled?: boolean; action?: ReactNode;placeholder?:string;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (queryOnly && !query.trim()) return;
    let current = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      searchClients(query.trim()).then(rows => { if (current) setResults(rows); })
        .catch(error => { if (current) setError(operationError(error, 'No se pudieron buscar clientes.')); })
        .finally(() => { if (current) setLoading(false); });
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [query, revision, queryOnly]);

  const showResults = !queryOnly || query.trim().length > 0;
  return <div className={queryOnly ? 'desk-search' : 'ops-stack'}>
    <div className={queryOnly ? 'desk-search-controls' : undefined}>
      <label className="ops-search"><Search size={18} aria-hidden="true"/>
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          aria-label="Buscar cliente por nombre o celular" placeholder={placeholder} maxLength={100} disabled={disabled}/>
      </label>
      {action}
    </div>
    {showResults && (loading ? <p className="ops-muted" role="status">Buscando clientes…</p> : error ? <p className="ops-error" role="alert">{error}</p>
      : results.length ? <ul className="ops-match-list">{results.map(client => <li key={client.id}>
        <button type="button" disabled={disabled} onClick={() => { onSelect(client); if (queryOnly) setQuery(''); }}>
          <UserRound size={17} aria-hidden="true"/>
          <span><strong>{clientLabel(client)}</strong>{client.name && client.phone && <small>{client.phone}</small>}</span>
        </button>
      </li>)}</ul> : <p className="ops-muted">{query ? 'No encontramos coincidencias.' : 'Todavía no hay clientes registrados.'}</p>)}
  </div>;
}

function ConsolidateClient({target,onSaved,onCancel}:{target:Client;onSaved:(client:Client)=>void;onCancel:()=>void}){
  const [source,setSource]=useState<Client|null>(null);const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  const [id]=useState(()=>crypto.randomUUID());
  async function merge(){if(!source||busy)return;setBusy(true);setError('');try{
    const result=await panelRpc<Client>('merge_clients',{p_id:id,p_source:source.id,p_target:target.id,p_source_updated:source.updated_at,p_target_updated:target.updated_at,p_reason:reason});onSaved(result);
  }catch(e){setError(e&&typeof e==='object'&&'code'in e&&e.code==='22023'&&'message'in e?String(e.message):operationError(e,'No se pudo consolidar. Actualiza ambas fichas y revisa sus beneficios.','panel-clientes-avanzados.sql'));}finally{setBusy(false);}}
  return <section className="ops-confirm ops-stack"><h2>Consolidar en {clientLabel(target)}</h2><p>Selecciona una ficha duplicada de la misma persona. Se conservarán las ventas y el registro de la consolidación. No se autorizan promociones por esta operación.</p>
    {!source?<ClientSearch queryOnly disabled={busy} onSelect={client=>{if(client.id===target.id){setError('Selecciona otra ficha.');return;}setSource(client);setError('');}}/>
      :<><dl className="ops-detail-grid"><div><dt>Ficha que se conserva</dt><dd>{clientLabel(target)} · {target.phone??'Sin celular'}</dd></div><div><dt>Ficha a consolidar</dt><dd>{clientLabel(source)} · {source.phone??'Sin celular'}</dd></div></dl>
        <label>Motivo de consolidación<input value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
        <button type="button" className="admin-primary" disabled={busy||reason.trim().length<3} onClick={()=>void merge()}>Confirmar misma persona y consolidar</button></>}
    {error&&<p role="alert" className="ops-error">{error}</p>}<button type="button" className="ops-button" disabled={busy} onClick={onCancel}>Cancelar consolidación</button></section>;
}

export function ClientEditor({ client, channel, onSaved, onCancel, compact = false }: {
  client?: Client; channel?: Channel; onSaved: (client: Client) => void; onCancel: () => void; compact?:boolean;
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
      {!compact && <label>Canal de adquisición<select name="channel" defaultValue={client?.acquisition_channel ?? channel ?? 'unknown'}><ChannelOptions/></select></label>}
      {!compact && <label>Permiso para enviar promociones<select name="consent" defaultValue={client?.contact_opt_in == null ? '' : client.contact_opt_in ? 'yes' : 'no'}>
        <option value="">Sin registrar</option><option value="yes">Autorizado por el cliente</option><option value="no">Sin autorización</option>
      </select></label>}
    </fieldset>
    <details open={client?.age != null || !!client?.interest ? true : undefined}>
      <summary>{compact?'Información adicional (opcional)':'Edad e intereses (opcional)'}</summary>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Edad<input name="age" type="number" min="1" max="120" defaultValue={client?.age ?? ''}/></label>
        <label>Intereses<input name="interest" maxLength={120} defaultValue={client?.interest ?? ''} placeholder="Ej. asesoría de estilo"/></label>
        {compact && <label>Canal de adquisición<select name="channel" defaultValue={channel??'unknown'}><ChannelOptions/></select></label>}
        {compact && <label>Permiso para promociones<select name="consent" defaultValue=""><option value="">Sin registrar</option><option value="yes">Autorizado por el cliente</option><option value="no">Sin autorización</option></select></label>}
      </fieldset>
    </details>
    {error && <p className="ops-error" role="alert">{error}</p>}
    <div className="ops-actions">
      <button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : compact?'Guardar y continuar venta':'Guardar cliente'}</button>
      <button className="ops-button" type="button" onClick={onCancel} disabled={busy}>Cancelar</button>
    </div>
  </form>;
}

type DraftLine = {
  id: string;
  serviceId: number | null;
  barberId: string;
  promotionId: string;
  override: string | null;
};

const paymentIcons = { cash: Banknote, transfer: ArrowLeftRight, card: CreditCard, other: Wallet };
const serviceIcons = {
  corte: Scissors, fade: Sparkles, taper: Scissors, barba: ScanFace, 'corte-y-barba': Scissors, afeitado: ScanFace,
};

const newLine = (barberId = ''): DraftLine => ({
  id: crypto.randomUUID(), serviceId: null, barberId, promotionId: '', override: null,
});
const maxServiceAmount = 9999999999.99;

function DeskStage({ number, title, children }: { number?: number; title: string; children: ReactNode }) {
  return <section className="ops-card desk-stage">
    <h2>{number && <span className="desk-stage-number">{number}</span>}{title}</h2>
    {children}
  </section>;
}

function initialLetters(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join('');
}

function BarberAvatar({ barber }: { barber: CatalogBarber }) {
  const [broken, setBroken] = useState(false);
  return <span className="desk-avatar" aria-hidden="true">
    {barber.photo_url && !broken
      ? <img src={barber.photo_url} alt="" loading="lazy" onError={() => setBroken(true)}/>
      : initialLetters(barber.name)}
  </span>;
}

function offersFor(serviceId: number | null, price: number | null, offers: Offer[], now: number) {
  return offers.filter(offer => serviceId === offer.service && (!offer.kind || offer.kind === 'promotion') &&
    offer.price != null && (price == null || offer.price <= price) && offerTime(offer.starts) <= now && now < offerTime(offer.ends));
}

function resolveLine(line: DraftLine, services: CatalogService[], barbers: CatalogBarber[], offers: Offer[], now: number) {
  const service = services.find(item => item.id === line.serviceId);
  const barber = barbers.find(item => item.id === line.barberId);
  const price = barber?.service_prices[line.serviceId ?? -1] ?? service?.price ?? null;
  const validOffers = offersFor(service?.id ?? null, price, offers, now);
  const promotion = validOffers.find(item => item.id === line.promotionId);
  const priceOverride = line.override === '' ? null : line.override == null ? price : Number(line.override);
  const amount = promotion?.price ?? priceOverride;
  return { line, service, barber, price, validOffers, promotion, amount };
}

const cents = (amount: number) => Math.round(amount * 100);

export function ServiceDesk({ owner, revision, onChanged, campaignAllowed = true }: {
  owner: boolean; revision: number; onChanged: () => void; campaignAllowed?: boolean;
}) {
  const formId = useId();
  const [client, setClient] = useState<Client | null>(null);
  const [creating, setCreating] = useState(false);
  const [clientHistory, setClientHistory] = useState<ClientHistory | null>(null);
  const [benefits, setBenefits] = useState<string | null>(null);
  const [services, setServices] = useState<CatalogService[]>([]);
  const [barbers, setBarbers] = useState<CatalogBarber[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<Payment[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [goldActive, setGoldActive] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>(() => [newLine()]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [payment, setPayment] = useState<Payment>('cash');
  const [channel, setChannel] = useState<Channel>('unknown');
  const [gold, setGold] = useState(false);
  const [tip, setTip] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [offerError, setOfferError] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<SaleOrder | null>(null);
  const receiptBanner = useRef<HTMLDivElement>(null);
  const saleId = useRef<string>();
  const saving = useRef(false);

  useEffect(() => { if (receipt) receiptBanner.current?.focus(); }, [receipt]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setCatalogError('');
    getCheckoutCatalog().then(catalog => {
      if (!current) return;
      setServices(catalog.services.filter(service => service.active));
      setBarbers(catalog.barbers.filter(barber => barber.active));
      setPaymentMethods(catalog.payment_methods);
      setPayment(previous => catalog.payment_methods.includes(previous) ? previous : catalog.payment_methods[0] ?? 'cash');
    }).catch(error => { if (current) setCatalogError(operationError(error, 'No se pudo cargar el catálogo.', 'panel-operaciones.sql')); })
      .finally(() => { if (current) setLoading(false); });
    readContent().then(({ data }) => { if (current) { setOffers(data.offers); setOfferError(false); } })
      .catch(() => { if (current) { setOffers([]); setOfferError(true); } });
    readPublicGoldCampaign().then(campaign => { if (current) setGoldActive(campaign?.status === 'active'); })
      .catch(() => { if (current) setGoldActive(false); });
    readLoyaltyProgram().then(program => { if (current) setBenefits(program?.benefits ?? null); }).catch(() => {});
    return () => { current = false; };
  }, [revision]);

  const clientId = client?.id;
  useEffect(() => {
    let current = true;
    setClientHistory(null);
    if (clientId && owner) {
      getClientHistory(clientId).then(history => { if (current) setClientHistory(history); }).catch(() => {});
    }
    return () => { current = false; };
  }, [clientId, owner, revision]);

  const now = Date.now();
  const resolved = lines.map(line => resolveLine(line, services, barbers, offers, now));
  const focused = resolved.find(row => row.line.id === focusId) ?? resolved[0];
  const canMarkGold = campaignAllowed && !!client && goldActive && resolved.some(row => row.service?.item_kind !== 'product' && (row.amount ?? 0)>0);
  const complete = resolved.every(row => row.service && row.barber && row.amount != null &&
    Number.isFinite(row.amount) && row.amount >= 0 && row.amount <= maxServiceAmount && row.amount === cents(row.amount) / 100 &&
    (!row.line.promotionId || row.promotion));
  const lineAmounts = resolved.map(({ amount }) => amount != null && Number.isFinite(amount) ? cents(amount) : 0);
  const total = lineAmounts.reduce((sum, amount) => sum + amount, 0);
  const subtotal = resolved.reduce((sum, row, index) => sum + Math.max(row.price == null ? 0 : cents(row.price), lineAmounts[index]), 0);
  const commission = owner ? resolved.reduce((sum, row, index) =>
    sum + Math.round(lineAmounts[index] * cents((row.service?.item_kind === 'product' ? row.service.product_commission_percent : row.barber?.commission_percent) ?? 0) / 10000), 0) : 0;
  const tipAmount = tip === '' ? 0 : Number(tip);
  const validTip = Number.isFinite(tipAmount) && tipAmount >= 0 && tipAmount <= maxServiceAmount && cents(tipAmount)/100 === tipAmount;
  const lock = busy || loading || !!catalogError || creating;

  function selectClient(selected: Client, created = false) {
    setClient(selected);
    setCreating(false);
    setGold(false);
    if (created && channel === 'unknown' && selected.acquisition_channel) setChannel(selected.acquisition_channel);
  }

  function patchLine(patch: Partial<DraftLine>) {
    setLines(rows => rows.map(row => row.id === focused.line.id ? { ...row, ...patch } : row));
  }

  function addLine() {
    const line = newLine(focused.barber?.id);
    setLines(rows => [...rows, line]);
    setFocusId(line.id);
  }

  function reset() {
    setClient(null);
    setCreating(false);
    setLines([newLine()]);
    setFocusId(null);
    setPayment(paymentMethods.includes('cash') ? 'cash' : paymentMethods[0] ?? 'cash');
    setChannel('unknown');
    setGold(false);
    setError('');
    setReceipt(null);
    setTip('');
    saleId.current = undefined;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || lock || !complete || !validTip || !paymentMethods.includes(payment)) return;
    if (resolved.some(row => row.promotion && offerTime(row.promotion.ends) <= Date.now())) {
      setError('Una promoción venció. Actualiza la selección y vuelve a intentar.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setReceipt(null);
    setError('');
    try {
      saleId.current ??= crypto.randomUUID();
      const sale = await recordSaleBatch(saleId.current, {
        client_id: clientId ?? null, payment_method: payment, channel, gold_eligible: canMarkGold && gold, tip: tipAmount,
        lines: resolved.map(({ line, amount, promotion }) => ({
          service_id: line.serviceId as number, barber_id: line.barberId, amount: amount as number,
          promotion_id: promotion?.id ?? null,
        })),
      });
      reset();
      setReceipt(sale);
      onChanged();
    } catch (error) {
      setError(operationError(error, 'No se pudo guardar la venta. Revisa los precios y vuelve a intentar.', 'panel-ventas.sql'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <div className="ops desk">
    {receipt && <div className="ops-success desk-receipt" role="status" tabIndex={-1} ref={receiptBanner}><CheckCircle2 size={20} aria-hidden="true"/>
      <span>Venta registrada · {formatMoney(receipt.amount)}{(receipt.tip ?? 0)>0 && ` + ${formatMoney(receipt.tip ?? 0)} de propina`} · {owner ? <a href="#ventas">Ver ventas</a> : <a href="#mi-actividad">Mi actividad</a>}</span>
    </div>}
    <div className="desk-layout">
      <div className="desk-flow">
        <DeskStage number={1} title="Cliente">
          <ClientSearch revision={revision} queryOnly disabled={busy || creating} onSelect={selectClient}
            action={<button type="button" className="ops-button desk-new-client" disabled={busy || creating}
              aria-expanded={creating} onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden="true"/> Nuevo cliente
            </button>}/>
          {client ? <div className="desk-client">
            <span className="desk-avatar" aria-hidden="true"><UserRound size={21}/></span>
            <div aria-live="polite">
              <strong>{clientLabel(client)}</strong>
              <small>
                {client.name && client.phone ? <>{client.phone}{clientHistory && ' · '}</> : null}
                {clientHistory && <>{formatCount(clientHistory.visits)} {clientHistory.visits === 1 ? 'visita' : 'visitas'}
                  {clientHistory.last_visit && ` · Última visita ${formatSaleDate(clientHistory.last_visit,clientHistory.last_visit_time_recorded)}`}</>}
              </small>
              {benefits && <details><summary>Beneficios disponibles</summary><p className="ops-preline">{benefits}</p></details>}
            </div>
            <button type="button" className="ops-button desk-icon-button" aria-label="Quitar cliente"
              disabled={busy} onClick={() => { setClient(null); setGold(false); }}><X size={17} aria-hidden="true"/></button>
          </div> : <p className="desk-casual"><UserRound size={16} aria-hidden="true"/> Venta ocasional</p>}
        </DeskStage>
        {creating && <ClientEditor channel={channel} onSaved={created => selectClient(created, true)} onCancel={() => setCreating(false)}/>}
        <form id={formId} className="desk-flow" onSubmit={submit} aria-busy={busy || loading}>
          <DeskStage number={2} title="Selecciona servicios o productos">
            {loading && <p role="status">Cargando el catálogo…</p>}
            {catalogError && <p className="ops-error" role="alert">{catalogError} <button type="button" className="ops-button" onClick={onChanged}>Reintentar</button></p>}
            {!loading && !catalogError && !services.length && <p>No hay servicios activos en el catálogo.</p>}
            {lines.length > 1 && <ul className="desk-lines" aria-label="Servicios de la venta">{resolved.map((row, index) =>
              <li key={row.line.id}>
                <button type="button" className="ops-button" aria-pressed={row.line.id === focused.line.id}
                  onClick={() => setFocusId(row.line.id)} disabled={busy}>
                  {row.service?.name ?? `Servicio ${index + 1}`}
                </button>
                <button type="button" className="ops-button desk-icon-button" aria-label={`Quitar servicio ${index + 1}`}
                  disabled={busy} onClick={() => setLines(rows => rows.filter(line => line.id !== row.line.id))}>
                  <X size={15} aria-hidden="true"/>
                </button>
              </li>)}</ul>}
            {services.length > 0 && <div className="desk-options" role="group" aria-label="Servicios activos">
              {services.map(service => {
                const Icon = service.item_kind === 'product' ? Package : serviceIcons[service.slug as keyof typeof serviceIcons] ?? Scissors;
                const price = focused.barber?.service_prices[service.id] ?? service.price;
                const selected = focused.line.serviceId === service.id;
                return <button type="button" className="desk-choice desk-choice-service" aria-pressed={selected} key={service.id}
                  disabled={lock} onClick={() => {
                    if (selected) return;
                    const barberId = focused.line.barberId || (barbers.length === 1 ? barbers[0].id : '');
                    patchLine({ serviceId: service.id, barberId, promotionId: '', override: null });
                  }}>
                  <Icon size={25} aria-hidden="true"/>
                  <span>{service.name}</span>
                  <strong>{price != null ? formatMoney(price) : owner ? 'Precio variable' : 'Requiere administrador'}</strong>
                  {selected && <Check size={15} className="desk-selection-mark" aria-hidden="true"/>}
                </button>;
              })}
            </div>}
            {lines.length < 20 && focused.service && <div className="desk-add-line">
              <button type="button" className="ops-button" onClick={addLine} disabled={!focused.barber || lock}>
                <Plus size={17} aria-hidden="true"/> Agregar servicio o producto
              </button>
            </div>}
          </DeskStage>
          <DeskStage number={3} title="Barbero responsable">
            {!loading && !catalogError && !barbers.length && <p>{owner ? 'Activa un barbero desde Barberos para registrar ventas.'
              : 'Pide al administrador que habilite un barbero para registrar ventas.'}</p>}
            {barbers.length > 0 && <div className="desk-options desk-options-barbers" role="group" aria-label="Barberos activos">
              {barbers.map(barber => {
                const selected = focused.line.barberId === barber.id;
                return <button type="button" className="desk-choice desk-choice-barber" aria-pressed={selected} key={barber.id}
                  disabled={lock} onClick={() => { if (!selected) patchLine({ barberId: barber.id, override: null }); }}>
                  <BarberAvatar key={barber.photo_url ?? barber.id} barber={barber}/>
                  <span><strong>{barber.name}</strong><small>Activo</small></span>
                  {selected && <Check size={15} className="desk-selection-mark" aria-hidden="true"/>}
                </button>;
              })}
            </div>}
          </DeskStage>
          <DeskStage title="Pago y procedencia">
            <label>Propina (USD)<input form={formId} type="number" min="0" max={maxServiceAmount} step="0.01" inputMode="decimal" placeholder="0,00" value={tip}
              disabled={lock} onChange={event => setTip(event.target.value)}/><small>Se registra por separado. No genera comisión y no se suma a las ventas del negocio.</small></label>
            <div className="desk-payment-block">
              <div className="desk-payment">
                <h3>Método de pago</h3>
                <div className="desk-payments" role="group" aria-label="Método de pago">
                  {paymentMethods.map(method => {
                    const Icon = paymentIcons[method];
                    return <button type="button" className="desk-choice desk-choice-payment" aria-pressed={payment === method} key={method}
                      disabled={lock} onClick={() => setPayment(method)}><Icon size={19} aria-hidden="true"/>{payments[method]}</button>;
                  })}
                </div>
                {!loading && !catalogError && !paymentMethods.length && <p>No hay métodos de pago activos.</p>}
              </div>
              <label className="desk-source">Canal de llegada
                <span><Globe size={17} aria-hidden="true"/><select value={channel} disabled={lock}
                  onChange={event => { setChannel(event.target.value as Channel); setGold(false); }}><ChannelOptions/></select></span>
              </label>
            </div>
            <div className="desk-payment-block">
              {(focused.validOffers.length > 0 || focused.line.promotionId) && <label>
                Promoción · {focused.service?.name ?? 'Servicio'}
                <select disabled={lock} value={focused.line.promotionId} onChange={event => patchLine({ promotionId: event.target.value })}>
                  <option value="">Sin promoción</option>
                  {focused.line.promotionId && !focused.promotion && <option value={focused.line.promotionId}>Promoción no disponible</option>}
                  {focused.validOffers.map(offer => <option key={offer.id} value={offer.id}>{offer.title} · {formatMoney(offer.price ?? 0)}</option>)}
                </select>
              </label>}
              {owner && focused.service && !focused.promotion && <label>Precio aplicado (USD)
                <input type="number" inputMode="decimal" min="0" max={maxServiceAmount} step="0.01"
                  disabled={lock} placeholder={focused.price == null ? 'Ingresa el importe' : undefined}
                  value={focused.line.override ?? focused.price ?? ''} onChange={event => patchLine({ override: event.target.value })}/>
              </label>}
            </div>
            {!owner && focused.service && focused.price == null && !focused.promotion && <p>El propietario debe configurar el precio o autorizar una promoción para este servicio.</p>}
            {offerError && <p>Las promociones no están disponibles en este momento.</p>}
            {canMarkGold && <label className="ops-check"><input type="checkbox" checked={gold} disabled={lock}
              onChange={event => setGold(event.target.checked)}/><BadgeCheck size={17} aria-hidden="true"/> Validar visita para Cliente de Oro</label>}
          </DeskStage>
        </form>
      </div>
      <aside className="ops-card desk-summary" aria-labelledby="desk-summary-title">
        <h2 id="desk-summary-title"><ClipboardList size={22} aria-hidden="true"/> Resumen de la venta</h2>
        {resolved.some(row => row.service) ? <ul className="desk-summary-lines">{resolved.filter(row => row.service)
          .map(({ line, service, barber, amount, promotion }) => <li key={line.id}>
            <div><strong>{service?.name}</strong><small>{barber?.name ?? 'Selecciona barbero'}{promotion && ` · ${promotion.title}`}</small></div>
            <strong>{amount == null || !Number.isFinite(amount) ? '—' : formatMoney(amount)}</strong>
          </li>)}</ul> : <p>Selecciona un servicio para comenzar.</p>}
        <dl className="desk-summary-breakdown">
          <div><dt>Subtotal</dt><dd>{formatMoney(subtotal / 100)}</dd></div>
          <div><dt>Descuento</dt><dd>{formatMoney((subtotal - total) / 100)}</dd></div>
          {owner && <div><dt>Comisión estimada</dt><dd>{formatMoney(commission / 100)}</dd></div>}
        </dl>
        <dl className="desk-summary-breakdown"><div><dt>Venta sin propina</dt><dd>{formatMoney(total / 100)}</dd></div><div><dt>Propina</dt><dd>{validTip ? formatMoney(tipAmount) : 'Revisa el importe'}</dd></div></dl>
        <div className="desk-total"><strong>Total a cobrar</strong><strong>{formatMoney((total + (validTip ? cents(tipAmount) : 0)) / 100)}</strong></div>
        {error && <p className="ops-error" role="alert">{error}</p>}
        <div className="desk-summary-actions">
          <button type="submit" form={formId} className="admin-primary" disabled={lock || !complete || !validTip || !paymentMethods.includes(payment)}>
            <Check size={20} aria-hidden="true"/>{busy ? 'Registrando venta…' : 'Registrar servicio'}
          </button>
          <button type="button" className="ops-button" disabled={busy || (!client && !receipt && lines.length === 1 && !focused.service && !focused.barber)}
            onClick={reset}><X size={17} aria-hidden="true"/> Cancelar</button>
        </div>
      </aside>
    </div>
  </div>;
}

export function ClientsPage({ owner = false, revision, onChanged, createRequest, loyaltyEnabled = true }: {
  owner?: boolean; revision: number; onChanged: () => void; createRequest?: string; loyaltyEnabled?: boolean;
}) {
  const [selected, setSelected] = useState<Client | null>(null);
  const [consolidating,setConsolidating]=useState(false);
  const [editing, setEditing] = useState<'new' | 'edit' | null>(() => createRequest ? 'new' : null);
  const [history, setHistory] = useState<ClientHistory | null>(null);
  const [error, setError] = useState('');
  const [metrics, setMetrics] = useState<Awaited<ReturnType<typeof listClientMetrics>> | null>(null);
  const [metricsError, setMetricsError] = useState('');
  const [benefits, setBenefits] = useState<string | null>(null);
  const clientId = selected?.id;

  useEffect(() => {
    if (createRequest) setEditing('new');
  }, [createRequest]);

  useEffect(() => {
    let current = true;
    setMetricsError('');
    if (owner) listClientMetrics().then(data => { if (current) setMetrics(data); })
      .catch(error => { if (current) setMetricsError(operationError(error, 'No se pudieron cargar los indicadores de clientes.', 'panel-configuracion.sql')); });
    if (loyaltyEnabled) readLoyaltyProgram().then(program => { if (current) setBenefits(program?.benefits ?? null); }).catch(() => {});
    else setBenefits(null);
    return () => { current = false; };
  }, [owner, revision, loyaltyEnabled]);

  useEffect(() => {
    let current = true;
    setHistory(null);
    setError('');
    if (clientId) getClientHistory(clientId).then(history => { if (current) setHistory(history); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo cargar el historial.')); });
    return () => { current = false; };
  }, [clientId, revision]);

  const validServices = history?.services.filter(sale => !sale.voided_at) ?? [];
  const attendedBy = [...new Set(validServices.map(sale => sale.barber_name))];
  const profileMetrics = metrics ? [
    ['Clientes registrados', metrics.registered], ['Nuevos este mes', metrics.new_this_month],
    ['Clientes recurrentes', metrics.returning], ['Captados desde la web', metrics.web_clients],
  ] as const : [];

  return <div className="ops ops-stack">
    {owner && (metricsError ? <p className="ops-muted" role="status">{metricsError}</p> : metrics ? <dl className="ops-metrics">
      {profileMetrics.map(([label, value]) => <div className="ops-metric" key={label}><dt>{label}</dt><dd>{formatCount(value)}</dd></div>)}
    </dl> : <p className="ops-muted" role="status">Cargando indicadores de clientes…</p>)}
    <section className="ops-card ops-stack"><div className="ops-card-heading"><h2>Buscar clientes</h2>
      <button type="button" className="ops-button" onClick={() => setEditing('new')}><Plus size={18}/> Nuevo cliente</button>
    </div><ClientSearch revision={revision} onSelect={client => { setSelected(client); setEditing(null); }}/></section>
    {editing && <ClientEditor key={editing === 'edit' ? selected?.id : 'new'} client={editing === 'edit' ? selected ?? undefined : undefined}
      onCancel={() => setEditing(null)} onSaved={client => { setSelected(client); setEditing(null); onChanged(); }}/>}
    {selected && !editing && <>
      {owner&&consolidating&&<ConsolidateClient key={selected.id} target={selected} onCancel={()=>setConsolidating(false)} onSaved={client=>{setSelected(client);setConsolidating(false);onChanged();}}/>}
      <section className="ops-card ops-stack" aria-labelledby="ops-client-detail">
        <div className="ops-card-heading"><div><h2 id="ops-client-detail">{clientLabel(selected)}</h2>
          {selected.name && selected.phone && <p>{selected.phone}</p>}</div>
          <button className="ops-button" type="button" onClick={() => setEditing('edit')}>Editar ficha</button>
          {owner&&<button className="ops-button" type="button" onClick={()=>setConsolidating(true)}>Consolidar duplicado</button>}
        </div>
        <dl className="ops-detail-grid">
          <div><dt>Alta</dt><dd>{formatSaleDate(selected.created_at)}</dd></div>
          <div><dt>Adquisición</dt><dd>{channels[selected.acquisition_channel ?? 'unknown']}</dd></div>
          <div><dt>Permiso de marketing</dt><dd>{selected.contact_opt_in == null ? 'Sin registrar' : selected.contact_opt_in ? 'Autorizado' : 'Sin autorización'}</dd></div>
          {selected.age != null && <div><dt>Edad</dt><dd>{selected.age}</dd></div>}
          {selected.interest && <div><dt>Intereses</dt><dd>{selected.interest}</dd></div>}
        </dl>
      </section>
      {loyaltyEnabled && <><LoyaltyRewardsForClient key={`rewards-${selected.id}`} clientId={selected.id} revision={revision} onRedeemed={onChanged}/>
        <LoyaltyActivation key={selected.id} clientId={selected.id}/></>}
      <section className="ops-card ops-stack"><h2>Visitas e historial</h2>
        {error ? <p className="ops-error" role="alert">{error}</p> : !history ? <p className="ops-muted" role="status">Cargando historial…</p> : <>
          <dl className="ops-detail-grid">
            <div><dt>Visitas</dt><dd>{formatCount(history.visits)}</dd></div>
          {history.visits_last_30_days != null && <div><dt>Visitas en los últimos 30 días</dt><dd>{formatCount(history.visits_last_30_days)}</dd></div>}
            <div><dt>Última visita</dt><dd>{history.last_visit ? formatSaleDate(history.last_visit,history.last_visit_time_recorded) : 'Sin visitas'}</dd></div>
            <div><dt>Gasto acumulado</dt><dd>{formatMoney(history.total_spent)}</dd></div>
            <div><dt>Barbero habitual</dt><dd>{history.usual_barber ?? 'Sin datos'}</dd></div>
          {attendedBy.length > 1 && <div><dt>Barberos que lo atendieron</dt><dd>{attendedBy.join(', ')}</dd></div>}
          </dl>
          {history.services.length ? <ul className="ops-recent">{history.services.map(sale => <li key={sale.id}>
            <div><strong>{sale.service_name}</strong><small>{formatSaleDate(sale.created_at,sale.time_recorded)} · {sale.barber_name}{sale.voided_at ? ' · Anulada' : ''}</small></div><span>{formatMoney(sale.amount)}</span>
          </li>)}</ul> : <p className="ops-muted">Todavía no hay servicios válidos para este cliente.</p>}
        </>}
      </section>
      {benefits && <details className="ops-card"><summary>Beneficios de fidelización disponibles</summary><p className="ops-preline">{benefits}</p></details>}
    </>}
  </div>;
}
