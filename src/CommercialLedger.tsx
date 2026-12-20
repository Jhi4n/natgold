import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Download, Plus, Scissors, UserRound } from 'lucide-react';
import { getCheckoutCatalog, getCommissionLedger, getSaleOrders, recordSettlement, saveBarberProfile, voidSaleOrder } from './commerce';
import type { CatalogBarber, CheckoutCatalog, CommissionLedger as Ledger, SaleOrder, SalesFilters, SalesOrders as OrderPage } from './commerce';
import { channels, formatCount, formatMoney, formatSaleDate, getSalesSummary, operationError, payments, periodRange } from './operations';
import type { Payment, SalesSummary } from './operations';
import { DateFilter, Metric } from './PanelFilters';

const errorText = (error: unknown, fallback: string) => operationError(error, fallback, 'panel-operaciones.sql');
const PAGE_SIZE = 50;

function Notice({ error, text = 'Consultando datos…' }: { error: string; text?: string }) {
  return <p className={error ? 'ops-error' : 'ops-muted'} role={error ? 'alert' : 'status'}>{error || text}</p>;
}

function useCatalog(revision: number) {
  const [value, setValue] = useState<CheckoutCatalog | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    getCheckoutCatalog().then(data => { if (active) setValue(data); })
      .catch(error => { if (active) setError(errorText(error, 'No se pudo cargar el catálogo.')); });
    return () => { active = false; };
  }, [revision]);
  return { value, error };
}

function downloadCsv(rows: (string | number)[][], filename: string) {
  const csv = rows.map(row => row.map(value => {
    let text = String(value);
    if (typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SalesOrders({ owner, revision, onChanged, quickRange, initialBarber }: {
  owner: boolean; revision: number; onChanged: () => void; quickRange?: 'today'; initialBarber?: string;
}) {
  const [range, setRange] = useState(() => periodRange(quickRange ?? 'month'));
  const [filters, setFilters] = useState<SalesFilters>(() => ({ barber: initialBarber }));
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<OrderPage | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [detail, setDetail] = useState<SaleOrder | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const action = useRef(false);
  const detailPanel = useRef<HTMLElement>(null);
  const { value: catalog, error: catalogError } = useCatalog(revision);
  useEffect(() => {
    if (quickRange) { setRange(periodRange(quickRange)); setPage(0); }
  }, [quickRange]);
  useEffect(() => {
    if (initialBarber) { setFilters(value => ({ ...value, barber: initialBarber })); setPage(0); }
  }, [initialBarber]);

  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    getSaleOrders(range, filters, page * PAGE_SIZE).then(data => { if (active) setResult(data); })
      .catch(error => { if (active) setError(errorText(error, 'No se pudieron cargar las ventas.')); });
    return () => { active = false; };
  }, [range, filters, page, revision]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const service = String(data.get('service'));
    setFilters({ query: String(data.get('query')), service: service === '' ? '' : Number(service),
      barber: String(data.get('barber')), payment: String(data.get('payment')) as Payment | '' });
    setPage(0);
  }

  async function cancelSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || action.current) return;
    const reason = String(new FormData(event.currentTarget).get('reason')).trim();
    action.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setDetail(await voidSaleOrder(detail.id, reason));
      setVoiding(false);
      setMessage('Venta anulada. Los indicadores ya reflejan el cambio.');
      onChanged();
    } catch (error) {
      setError(errorText(error, 'No se pudo anular la venta. Revisa el motivo y el estado de la operación.'));
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  async function exportSales() {
    if (exporting || !owner) return;
    setExporting(true);
    setError('');
    try {
      const rows: (string | number)[][] = [['Fecha (Ecuador)', 'Venta', 'Cliente', 'Servicios', 'Barberos', 'Pago', 'Canal',
        'Subtotal (USD)', 'Descuento (USD)', 'Total (USD)', 'Comisión (USD)', 'Estado', 'Motivo']];
      let offset = 0;
      while (true) {
        const data = await getSaleOrders(range, filters, offset, 200);
        data.orders.forEach(order => rows.push([
          formatSaleDate(order.created_at,order.time_recorded), order.id, order.client_name ?? 'Ocasional',
          order.lines.map(line => line.service_name).join(' / '), [...new Set(order.lines.map(line => line.barber_name))].join(' / '),
          payments[order.payment_method], channels[order.channel], order.subtotal, order.discount, order.amount,
          order.commission_amount ?? '', order.voided_at ? 'Anulada' : 'Válida', order.void_reason ?? '',
        ]));
        offset += data.orders.length;
        if (!data.orders.length || offset >= data.total) break;
      }
      downloadCsv(rows, `natgold-ventas-${range.from}-${range.to}.csv`);
    } catch (error) {
      setError(errorText(error, 'No se pudo exportar el resultado.'));
    } finally {
      setExporting(false);
    }
  }

  return <div className="ops ops-stack">
    <section className="ops-card ops-stack">
      <div className="ops-card-heading"><h2>{owner ? 'Consultar ventas' : 'Mis ventas registradas'}</h2>
        {owner && <button type="button" className="ops-button" onClick={() => void exportSales()} disabled={exporting || !result?.total}>
          <Download size={17} aria-hidden="true"/> {exporting ? 'Exportando…' : 'Exportar CSV'}
        </button>}
      </div>
      <DateFilter range={range} onChange={value => { setRange(value); setPage(0); }}/>
      <form className="ops-stack" onSubmit={applyFilters} key={initialBarber ?? ''}>
        <div className="ops-grid">
          <label>Buscar<input name="query" type="search" defaultValue={filters.query} placeholder="Cliente, celular o servicio" maxLength={100}/></label>
          <label>Barbero<select name="barber" defaultValue={initialBarber ?? filters.barber ?? ''}>
            <option value="">Todos</option>{catalog?.barbers.map(barber => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
          </select></label>
          <label>Servicio<select name="service" defaultValue={filters.service ?? ''}><option value="">Todos</option>
            {catalog?.services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select></label>
          <label>Pago<select name="payment" defaultValue={filters.payment ?? ''}><option value="">Todos</option>
            {Object.entries(payments).map(([method, label]) => <option key={method} value={method}>{label}</option>)}
          </select></label>
        </div>
        <div><button type="submit" className="ops-button">Aplicar filtros</button></div>
      </form>
      {catalogError && <Notice error={catalogError}/>}
    </section>
    {result && <dl className="ops-metrics">
      <Metric label="Total vendido" value={formatMoney(result.revenue)}/>
      <Metric label="Ventas válidas" value={formatCount(result.valid_orders)}/>
      <Metric label="Ticket promedio" value={formatMoney(result.average_ticket)}/>
      <Metric label="Descuentos aplicados" value={formatMoney(result.discounts)}/>
      {owner && result.commissions !== null && <Metric label="Comisiones generadas" value={formatMoney(result.commissions)}/>}
    </dl>}
    {error && <Notice error={error}/>}
    {message && <p className="ops-success" role="status">{message}</p>}
    {detail && <section className="ops-card ops-stack" ref={detailPanel} tabIndex={-1}>
      <div className="ops-card-heading"><div><h2>Detalle de venta</h2><p>{formatSaleDate(detail.created_at,detail.time_recorded)} · {detail.client_name ?? 'Cliente ocasional'}</p></div>
        <button className="ops-button" type="button" disabled={busy} onClick={() => { setDetail(null); setVoiding(false); }}>Cerrar detalle</button>
      </div>
      <ul className="ops-recent">{detail.lines.map(line => <li key={line.id}><div><strong>{line.service_name}</strong>
        <small>{line.barber_name}{line.promotion_title && ` · ${line.promotion_title}`}</small></div>
        <span>{formatMoney(line.amount)}</span></li>)}</ul>
      <dl className="ops-detail-grid">
        <div><dt>Subtotal</dt><dd>{formatMoney(detail.subtotal)}</dd></div>
        <div><dt>Descuentos</dt><dd>{formatMoney(detail.discount)}</dd></div>
        <div><dt>Total · {payments[detail.payment_method]}</dt><dd>{formatMoney(detail.amount)}</dd></div>
        <div><dt>Origen</dt><dd>{channels[detail.channel]}</dd></div>
        {detail.commission_amount != null && <div><dt>Comisiones</dt><dd>{formatMoney(detail.commission_amount)}</dd></div>}
        {detail.voided_at && <div><dt>Anulada · {formatSaleDate(detail.voided_at)}</dt><dd>{detail.void_reason}</dd></div>}
      </dl>
      {owner && !detail.voided_at && (voiding ? <form className="ops-stack" onSubmit={cancelSale}>
        <p>La anulación aplica a todos los servicios de la venta.</p>
        <label>Motivo<input name="reason" minLength={3} maxLength={240} required disabled={busy}/></label>
        <div className="ops-actions"><button className="ops-button ops-danger" type="submit" disabled={busy}>{busy ? 'Anulando…' : 'Confirmar anulación'}</button>
          <button className="ops-button" type="button" disabled={busy} onClick={() => setVoiding(false)}>Cancelar</button></div>
      </form> : <div><button className="ops-button ops-danger" type="button" onClick={() => setVoiding(true)}>Anular venta</button></div>)}
    </section>}
    <section className="ops-card ops-stack"><h2>Registro de ventas</h2>
      {result ? result.orders.length ? <div className="ops-table-wrap" tabIndex={0} aria-label="Tabla de ventas">
        <table><thead><tr><th>Fecha</th><th>Cliente y servicios</th><th>Barbero</th><th>Pago y origen</th><th>Total</th><th>Estado</th></tr></thead>
          <tbody>{result.orders.map(order => <tr key={order.id}>
            <td>{formatSaleDate(order.created_at,order.time_recorded)}</td>
            <td><strong>{order.client_name ?? 'Cliente ocasional'}</strong><small>{order.lines.map(line => line.service_name).join(', ')}</small></td>
            <td>{[...new Set(order.lines.map(line => line.barber_name))].join(', ')}</td>
            <td>{payments[order.payment_method]}<small>{channels[order.channel]}</small></td>
            <td>{formatMoney(order.amount)}</td>
            <td><button className="ops-button" type="button" aria-label={`Ver detalle de venta de ${order.client_name ?? 'cliente ocasional'}`}
              onClick={() => { setDetail(order); setVoiding(false); requestAnimationFrame(() => detailPanel.current?.focus()); }}>{order.voided_at ? 'Anulada' : 'Ver detalle'}</button></td>
          </tr>)}</tbody>
        </table>
      </div> : <p>Sin ventas para los filtros seleccionados.</p> : !error && <Notice error=""/>}
      {(page > 0 || (result?.total ?? 0) > PAGE_SIZE) && <div className="ops-actions">
        <button type="button" className="ops-button" disabled={page === 0 || !result} onClick={() => setPage(value => value - 1)}>Anterior</button>
        <span>Página {page + 1}</span>
        <button type="button" className="ops-button" disabled={!result || (page + 1) * PAGE_SIZE >= result.total} onClick={() => setPage(value => value + 1)}>Siguiente</button>
      </div>}
    </section>
  </div>;
}

export function TeamBarbers({ revision, onChanged, canManageTeam, extended = false }: { revision: number; onChanged: () => void; canManageTeam: boolean; extended?: boolean }) {
  const catalog = useCatalog(revision);
  const [range, setRange] = useState(() => periodRange('today'));
  const [activity, setActivity] = useState<SalesSummary | null>(null);
  const [editing, setEditing] = useState<{ id: string; barber?: CatalogBarber } | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setActivity(null);
    getSalesSummary(range).then(value => { if (active) setActivity(value); })
      .catch(error => { if (active) setError(errorText(error, 'No se pudo consultar el rendimiento.')); });
    return () => { active = false; };
  }, [range, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    const fields = new FormData(event.currentTarget);
    const servicePrices: Record<number, number> = {};
    for (const service of catalog.value?.services ?? []) {
      const value = String(fields.get(`price-${service.id}`) ?? '').trim();
      if (value !== '') servicePrices[service.id] = Number(value);
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await saveBarberProfile({ id: editing.id, name: String(fields.get('name')).trim(), active: fields.has('active'),
        commission_percent: Number(fields.get('percent')), photo_url: String(fields.get('photo')).trim() || null, service_prices: servicePrices });
      setEditing(null);
      setMessage('Perfil guardado.');
      onChanged();
    } catch (error) {
      setError(errorText(error, 'Revisa el nombre, los importes y el enlace HTTPS de la fotografía.'));
    } finally {
      setBusy(false);
    }
  }
  return <div className="ops ops-stack">
    <div className="ops-card ops-stack"><div className="ops-card-heading"><h2>Rendimiento de barberos</h2>
      <div className="ops-actions">
        {canManageTeam && <a className="ops-button" href="#equipo">Ver equipo y accesos</a>}
        <button className="ops-button" disabled={busy || !catalog.value} type="button" onClick={() => setEditing({ id: crypto.randomUUID() })}>
          <Plus size={16} aria-hidden="true"/> Nuevo barbero</button>
      </div></div>
      <DateFilter range={range} onChange={setRange} disabled={busy} dailyOnly={!extended}/>
    </div>
    {message && <p className="ops-success" role="status">{message}</p>}
    {(catalog.error || error) && <Notice error={catalog.error || error}/>}
    {editing && <form className="ops-card ops-stack" key={editing.id} onSubmit={save}>
      <h2>{editing.barber ? `Editar a ${editing.barber.name}` : 'Nuevo barbero'}</h2>
      <fieldset disabled={busy} className="ops-grid">
        <label>Nombre<input name="name" maxLength={100} defaultValue={editing.barber?.name} required/></label>
        <label>Fotografía (URL HTTPS)<input name="photo" type="url" maxLength={500} defaultValue={editing.barber?.photo_url ?? ''}/></label>
        <label>Comisión (%)<input name="percent" type="number" min="0" max="100" step=".01" defaultValue={editing.barber?.commission_percent ?? ''} required/></label>
        <label className="ops-check"><input type="checkbox" name="active" defaultChecked={editing.barber?.active ?? true}/> Activo para registrar ventas</label>
      </fieldset>
      <details><summary>Precios personalizados por servicio</summary>
        <fieldset className="ops-grid" disabled={busy}>{catalog.value?.services.map(service => <label key={service.id}>{service.name}
          {service.combo_tier!=null?<><input type="hidden" name={`price-${service.id}`} value={editing.barber?.service_prices[service.id]??''}/><small>Precio cerrado: {formatMoney(service.price??0)}. Se administra en el catálogo.</small></>:<input name={`price-${service.id}`} type="number" min="0" max="999999.99" step=".01"
            placeholder={service.price == null ? 'Sin precio base' : formatMoney(service.price)}
            defaultValue={editing.barber?.service_prices[service.id] ?? ''}/>}</label>)}</fieldset>
      </details>
      <div className="ops-actions"><button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar perfil'}</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancelar</button></div>
    </form>}
    {catalog.value ? catalog.value.barbers.length ? <div className="ops-charts">{catalog.value.barbers.map(barber => {
      const totals = activity?.by_barber.find(item => item.barber_id === barber.id);
      return <article className="ops-card ops-stack" key={barber.id}>
        <div className="ops-card-heading"><div className="ops-person">
          {barber.photo_url ? <img src={barber.photo_url} referrerPolicy="no-referrer" alt=""/> : <span><UserRound size={21} aria-hidden="true"/></span>}
          <div><h2>{barber.name}</h2><p>{barber.active ? 'Activo' : 'Inactivo'} · {barber.commission_percent}%</p></div></div>
        </div>
        <dl className="ops-detail-grid"><div><dt>Servicios y productos</dt><dd>{activity ? formatCount(totals?.services ?? 0) : '—'}</dd></div>
          <div><dt>Ingresos</dt><dd>{activity ? formatMoney(totals?.revenue ?? 0) : '—'}</dd></div>
          <div><dt>Comisiones</dt><dd>{activity ? formatMoney(totals?.commissions ?? 0) : '—'}</dd></div></dl>
        <div className="ops-actions"><button className="ops-button" type="button" disabled={busy} onClick={() => setEditing({ id: barber.id, barber })}>Editar perfil</button>
          <a className="ops-button" href={`#ventas/barbero-${barber.id}`}>Ver ventas</a></div>
      </article>;
    })}</div> : <p className="ops-muted">Agrega un barbero para empezar a registrar servicios.</p> : !catalog.error && <Notice error=""/>}
  </div>;
}

export function CommissionLedger({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const [range, setRange] = useState(() => periodRange('month'));
  const [barber, setBarber] = useState('');
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [settlement, setSettlement] = useState<string | null>(null);
  const lock = useRef(false);
  const catalog = useCatalog(revision);
  useEffect(() => {
    let active = true;
    setLedger(null);
    setError('');
    setSelected([]);
    setSettlement(null);
    getCommissionLedger(range, barber).then(value => { if (active) setLedger(value); })
      .catch(error => { if (active) setError(errorText(error, 'No se pudieron consultar las comisiones.')); });
    return () => { active = false; };
  }, [range, barber, revision]);

  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settlement || !barber || !selected.length || lock.current) return;
    const notes = String(new FormData(event.currentTarget).get('notes')).trim();
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await recordSettlement(settlement, barber, selected, notes);
      setMessage(`Liquidación registrada · ${formatMoney(saved.amount)}.`);
      onChanged();
    } catch (error) {
      setError(errorText(error, 'No se pudo registrar la liquidación. Comprueba si las comisiones siguen pendientes.'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const selectedAmount = ledger?.lines.filter(line => selected.includes(line.id)).reduce((total, line) => total + (line.commission_amount ?? 0), 0) ?? 0;
  return <div className="ops ops-stack">
    <section className="ops-card ops-stack"><h2>Período de comisiones</h2>
      <DateFilter range={range} onChange={setRange} disabled={busy}/>
      <label>Barbero<select value={barber} disabled={busy} onChange={event => setBarber(event.target.value)}>
        <option value="">Todos los barberos</option>{catalog.value?.barbers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
    </section>
    {(catalog.error || error) && <Notice error={catalog.error || error}/>}
    {message && <p className="ops-success" role="status">{message}</p>}
    {ledger ? <>
      <dl className="ops-metrics">
        <Metric label="Generadas" value={formatMoney(ledger.generated)}/>
        <Metric label="Pagadas" value={formatMoney(ledger.paid)}/>
        <Metric label="Pendientes" value={formatMoney(ledger.pending)}/>
        {ledger.voided_paid > 0 && <Metric label="Pagadas de ventas anuladas" value={formatMoney(ledger.voided_paid)}/>}
      </dl>
      {!barber && !!ledger.lines.length && <section className="ops-card ops-stack"><h2>Desglose por barbero</h2>
        <ul className="ops-team">{Array.from(new Set(ledger.lines.map(line => line.barber_id))).map(id => {
          const lines = ledger.lines.filter(line => line.barber_id === id);
          const total = lines.filter(line => !line.voided_at).reduce((sum, line) => sum + (line.commission_amount ?? 0), 0);
          return <li key={id}><div><strong>{lines[0].barber_name}</strong><small>{formatMoney(total)} generados</small></div>
            <button className="ops-button" type="button" onClick={() => setBarber(id)}>Ver comisiones</button></li>;
        })}</ul>
      </section>}
      <section className="ops-card ops-stack">
        <div className="ops-card-heading"><h2>Servicios que generaron comisión</h2>
          {!!selected.length && !settlement && <button className="admin-primary" type="button" onClick={() => setSettlement(crypto.randomUUID())}>Liquidar selección · {formatMoney(selectedAmount)}</button>}
        </div>
        {!ledger.lines.length ? <p>Sin comisiones en este período.</p> : <div className="ops-table-wrap" tabIndex={0} aria-label="Detalle de comisiones">
          <table><thead><tr>{barber && <th>Liquidar</th>}<th>Fecha</th><th>Servicio</th><th>Barbero</th><th>Comisión</th><th>Estado</th></tr></thead>
            <tbody>{ledger.lines.map(line => <tr key={line.id}>
              {barber && <td>{!line.voided_at && !line.settlement_id && (line.commission_amount ?? 0) > 0 && <label className="ops-check">
                <input aria-label={`Liquidar la comisión de ${line.service_name}`} type="checkbox" disabled={!!settlement}
                  checked={selected.includes(line.id)} onChange={event => setSelected(previous => event.target.checked ? [...previous, line.id] : previous.filter(id => id !== line.id))}/>
              </label>}</td>}
              <td>{formatSaleDate(line.created_at,line.time_recorded)}</td><td>{line.service_name}</td><td><Scissors size={14} aria-hidden="true"/> {line.barber_name}</td>
              <td>{formatMoney(line.commission_amount ?? 0)}<small>{line.commission_percent}%</small></td>
              <td>{line.voided_at ? line.settlement_id ? 'Anulada, ya pagada' : 'Anulada' : line.settlement_id ? 'Pagada' : 'Pendiente'}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        {settlement && <form className="ops-confirm ops-stack" onSubmit={pay}>
          <h3>Confirmar liquidación de {formatMoney(selectedAmount)}</h3>
          <p>Seleccionaste {selected.length} comisiones. Confirma cuando hayas realizado el pago.</p>
          <label>Observación (opcional)<input name="notes" maxLength={240} disabled={busy}/></label>
          <div className="ops-actions"><button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Registrando…' : 'Registrar pago manual'}</button>
            <button className="ops-button" type="button" disabled={busy} onClick={() => setSettlement(null)}>Cancelar</button></div>
        </form>}
      </section>
      <section className="ops-card ops-stack"><h2>Liquidaciones registradas</h2>
        {ledger.settlements.length ? <ul className="ops-team">{ledger.settlements.map(item => <li key={item.id}>
          <div><strong>{item.barber_name}</strong><small>{formatSaleDate(item.paid_at)} · {item.line_count} comisiones</small>
            {item.notes && <small>{item.notes}</small>}</div><strong>{formatMoney(item.amount)}</strong>
        </li>)}</ul> : <p>Sin liquidaciones en este período.</p>}
      </section>
    </> : !error && <Notice error=""/>}
  </div>;
}
