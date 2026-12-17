import { useEffect, useState } from 'react';
import { Banknote, Coins, Download, LockKeyhole, Plus, Receipt, SlidersHorizontal, TrendingUp, Users, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getCheckoutCatalog } from './commerce';
import type { CheckoutCatalog, SaleOrder, SalesFilters } from './commerce';
import { dashboardRange } from './adminReports';
import { formatCount, formatMoney, formatSaleDate, operationError, payments, periodRange } from './operations';
import type { Payment } from './operations';
import { DateFilter } from './PanelFilters';
import { BarberPerformance, PaymentDistribution, RevenueChart, ServiceDistribution } from './SalesCharts';
import { SaleDetailDrawer } from './SaleDetailDrawer';
import { downloadSalesCsv, percentChange, readSalesDashboard, SALES_PAGE_SIZE } from './salesAnalysis';
import type { SalesDashboardData, SalesSort, SalesStats } from './salesAnalysis';
import './sales-dashboard.css';

function KpiCard({ label, value, note, icon: Icon, change }: { label: string; value: string; note: string; icon: LucideIcon; change: number | null }) {
  return <div className="sales-kpi"><span className="sales-kpi-icon"><Icon size={22} aria-hidden="true"/></span><div><dt>{label}</dt><dd>{value}</dd>
    <small>{note}</small><span className={`sales-comparison${change === null ? '' : change >= 0 ? ' sales-positive' : ' sales-negative'}`}>
      {change === null ? 'Sin datos comparables' : `${change > 0 ? '+' : ''}${new Intl.NumberFormat('es-EC',{ maximumFractionDigits: 1 }).format(change)}% vs. período anterior`}</span></div></div>;
}

function RevenueBreakdown({ stats }: { stats: SalesStats }) {
  return <details className="sales-card sales-breakdown"><summary>Desglose financiero <span>Cómo se distribuyen las ventas</span></summary>
    <div className="sales-breakdown-columns"><dl className="sales-financial">{stats.by_service.map(s => <div key={`${s.item_kind}-${s.service_id}`}><dt>{s.name}<small>{s.item_kind === 'product' ? 'Producto' : 'Servicio'} · {s.quantity} unidades</small></dt><dd>{formatMoney(s.revenue)}</dd></div>)}</dl>
      <dl className="sales-financial"><div><dt>Ingresos por servicios</dt><dd>{formatMoney(stats.service_revenue)}</dd></div>
        <div><dt>Venta de productos</dt><dd>{formatMoney(stats.product_revenue)}</dd></div>
        <div><dt>Total de ventas</dt><dd>{formatMoney(stats.revenue)}</dd></div>
        <div><dt>Comisiones por servicios</dt><dd>−{formatMoney(stats.service_commissions)}</dd></div>
        <div><dt>Comisiones por productos</dt><dd>−{formatMoney(stats.product_commissions)}</dd></div>
        <div className="sales-financial-total"><dt>Saldo para NATGOLD</dt><dd>{formatMoney(stats.balance)}</dd></div>
        <div><dt>Propinas registradas (por separado)</dt><dd>{formatMoney(stats.tips)}</dd></div>
      </dl></div><p className="sales-muted">El saldo descuenta las comisiones. No incluye gastos operativos ni impuestos. Los precios y las comisiones corresponden a lo aplicado en cada venta.</p>
  </details>;
}

function DailyClosing({ stats, filtered }: { stats: SalesStats; filtered: boolean }) {
  return <details className="sales-card sales-closing"><summary>Resumen para el cierre diario <span>{filtered ? 'Con los filtros actuales' : 'Importes registrados'}</span></summary>
    <p className="sales-muted">{filtered ? 'Limpia los filtros para revisar toda la caja del día. ' : ''}Importes registrados; la conciliación con el dinero recibido está pendiente.</p>
    <dl className="sales-financial">{Object.entries(payments).map(([method,label]) => {
      const payment = stats.by_payment.find(p => p.payment_method === method);
      return <div key={method}><dt>{label}<small>{formatMoney(payment?.revenue ?? 0)} en ventas + {formatMoney(payment?.tips ?? 0)} en propinas registradas</small></dt><dd>{formatMoney((payment?.revenue ?? 0)+(payment?.tips ?? 0))}</dd></div>;
    })}<div><dt>Comisiones generadas</dt><dd>{formatMoney(stats.commissions)}</dd></div><div><dt>Propinas registradas</dt><dd>{formatMoney(stats.tips)}</dd></div>
      <div className="sales-financial-total"><dt>Saldo para el negocio</dt><dd>{formatMoney(stats.balance)}</dd></div></dl>
    {!!stats.missing_tips && <p className="sales-muted">{stats.missing_tips} ventas históricas sin información de propina.</p>}
  </details>;
}

function SalesTable({ orders, onSelect }: { orders: SaleOrder[]; onSelect: (order: SaleOrder) => void }) {
  return <div className="sales-table-wrap" tabIndex={0} aria-label="Registro de ventas"><table className="sales-table">
    <thead><tr><th>Fecha y hora</th><th>Barbero</th><th>Cliente</th><th>Servicio y adicionales</th><th>Productos</th><th>Pago</th><th className="sales-number">Propina</th><th className="sales-number">Comisión</th><th className="sales-number">Total venta</th><th>Detalle</th></tr></thead>
    <tbody>{orders.map(order => <tr key={order.id} className={order.voided_at ? 'sales-voided' : undefined}>
      <td data-label="Fecha y hora">{formatSaleDate(order.created_at,order.time_recorded)}{order.voided_at && <small className="sales-negative">Anulada</small>}</td>
      <td data-label="Barbero">{[...new Set(order.lines.map(l => l.barber_name ?? 'Sin barbero'))].join(', ')}</td>
      <td data-label="Cliente"><strong>{order.client_name ?? 'Cliente ocasional'}</strong></td>
      <td data-label="Servicios">{order.lines.filter(l => l.item_kind !== 'product').map((l,i) => <span className={i ? 'sales-extra' : ''} key={l.id}>{i > 0 && '+ '}{l.service_name} {i > 0 && formatMoney(l.amount)}</span>)}</td>
      <td data-label="Productos">{order.lines.filter(l => l.item_kind === 'product').map(l => l.service_name).join(', ') || '—'}</td>
      <td data-label="Pago"><span className={`sales-payment sales-payment-${order.payment_method}`}>{payments[order.payment_method]}</span></td>
      <td data-label="Propina" className="sales-number">{order.tip == null ? <span className="sales-muted">Sin registrar</span> : formatMoney(order.tip)}</td>
      <td data-label="Comisión" className="sales-number">{order.commission_amount == null ? 'Sin registrar' : formatMoney(order.commission_amount)}</td>
      <td data-label="Total venta" className="sales-number"><strong>{formatMoney(order.amount)}</strong></td>
      <td><button type="button" className="ops-button" onClick={() => onSelect(order)} aria-label={`Ver detalle de venta de ${order.client_name ?? 'cliente ocasional'}`}>Ver detalle</button></td>
    </tr>)}</tbody></table></div>;
}

export function SalesDashboard({ owner, revision, onChanged, extended = false, quickRange, initialBarber }: {
  owner: boolean; revision: number; onChanged: () => void; extended?: boolean; quickRange?: 'today'; initialBarber?: string;
}) {
  const [range,setRange] = useState(() => periodRange('today'));
  const [filters,setFilters] = useState<SalesFilters>(() => ({ barber: initialBarber }));
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(0);
  const [sort,setSort] = useState<SalesSort>('newest');
  const [catalog,setCatalog] = useState<CheckoutCatalog | null>(null);
  const [catalogError,setCatalogError] = useState('');
  const [data,setData] = useState<SalesDashboardData | null>(null);
  const [error,setError] = useState('');
  const [exportError,setExportError] = useState('');
  const [attempt,setAttempt] = useState(0);
  const [exporting,setExporting] = useState(false);
  const [detail,setDetail] = useState<SaleOrder | null>(null);
  const [filtersOpen,setFiltersOpen] = useState(() => window.matchMedia('(min-width: 601px)').matches);
  useEffect(() => { if (quickRange) { setRange(periodRange('today')); setPage(0); } },[quickRange]);
  useEffect(() => { if (initialBarber) { setFilters(f => ({ ...f, barber: initialBarber })); setPage(0); } },[initialBarber]);
  useEffect(() => {
    if (!extended && range.from !== range.to) { setRange(r => ({ from:r.to,to:r.to })); setPage(0); }
  },[extended,range]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setFilters(f => f.query === search ? f : { ...f,query:search }); setPage(0); },250);
    return () => window.clearTimeout(timer);
  },[search]);
  useEffect(() => {
    let current = true; setCatalogError('');
    getCheckoutCatalog().then(c => { if (current) setCatalog(c); }).catch(e => {
      if (current) setCatalogError(operationError(e,'No se pudo cargar el catálogo de filtros.','panel-ventas.sql'));
    }); return () => { current = false; };
  },[revision,attempt]);
  useEffect(() => {
    if (!extended && range.from !== range.to) return;
    let current = true; setData(null); setError('');
    readSalesDashboard(range,filters,page,sort).then(value => { if (current) setData(value); })
      .catch(e => { if (current) setError(operationError(e,'No se pudieron consultar las ventas.','panel-ventas.sql')); });
    return () => { current = false; };
  },[range,filters,page,sort,revision,attempt,extended]);
  const updateFilter = (patch: Partial<SalesFilters>) => { setFilters(f => ({ ...f,...patch })); setPage(0); };
  const filtered = !!(filters.barber || filters.service !== undefined && filters.service !== '' || filters.payment || filters.query?.trim());
  const daily = range.from === range.to;
  const stats = data?.current;
  async function exportSales() {
    if (exporting || !owner) return;
    setExporting(true); setExportError('');
    try {
      const orders: SaleOrder[] = []; let index = 0;
      while (true) {
        const result = await readSalesDashboard(range,filters,index,sort,200);
        orders.push(...result.register.orders);
        if (!result.register.orders.length || orders.length >= result.register.total) break;
        index++;
      }
      downloadSalesCsv(orders,`natgold-ventas-${range.from}-${range.to}.csv`);
    } catch (e) { setExportError(operationError(e,'No se pudo exportar el resultado.','panel-ventas.sql')); }
    finally { setExporting(false); }
  }
  const comparison = (key: 'revenue'|'balance'|'visits'|'average_ticket'|'commissions'|'tips') => data
    ? percentChange(data.current[key],data.previous[key],data.current.visits>0 && data.previous.visits>0
      && (key !== 'tips' || !data.current.missing_tips && !data.previous.missing_tips)
      && (!['commissions','balance'].includes(key) || !data.current.missing_commissions && !data.previous.missing_commissions)) : null;
  return <div className="ops sales-dashboard">
    <section className="sales-filters" aria-label="Filtros de ventas">
      {extended ? <DateFilter range={range} onChange={r => { setRange(r); setPage(0); }}/>
        : <div className="sales-period-row"><div className="sales-periods" role="group" aria-label="Período de ventas">
          {(['today','yesterday'] as const).map(key => {
            const r = dashboardRange(key);
            return <button type="button" key={key} aria-pressed={range.from === r.from && daily} onClick={() => { setRange(r); setPage(0); }}>{key === 'today' ? 'Hoy' : 'Ayer'}</button>;
          })}
          {['Semana','Mes'].map(label => <span className="sales-locked" key={label} title="Disponible al ampliar el análisis histórico" tabIndex={0} aria-describedby="sales-upgrade-note">
            <button type="button" disabled aria-label={`${label}: no incluido en el paquete actual`}><LockKeyhole size={13} aria-hidden="true"/>{label}</button></span>)}
        </div><label className="sales-date">Fecha de ventas<input type="date" value={range.to} required max={periodRange('today').to}
          onChange={e => { if (e.target.validity.valid && e.target.value) { setRange({ from:e.target.value,to:e.target.value }); setPage(0); } }}/></label></div>}
      {!extended && <p id="sales-upgrade-note" className="sales-upgrade"><LockKeyhole size={13} aria-hidden="true"/> Tu plan incluye el seguimiento diario. El análisis semanal y mensual permite explorar tendencias para futuros estudios de mercado.</p>}
      <details className="sales-filter-details" open={filtersOpen} onToggle={e => setFiltersOpen(e.currentTarget.open)}><summary><SlidersHorizontal size={16}/> Filtrar ventas{filtered ? ' · Filtros activos' : ''}</summary>
        <div className="sales-filter-grid"><label>Barbero<select value={filters.barber ?? ''} onChange={e => updateFilter({ barber:e.target.value })}><option value="">Todos los barberos</option>
          {catalog?.barbers.map(b => <option key={b.id} value={b.id}>{b.name}{b.active ? '' : ' (inactivo)'}</option>)}</select></label>
          <label>Servicio o producto<select value={filters.service ?? ''} onChange={e => updateFilter({ service:e.target.value === '' ? '' : Number(e.target.value) })}><option value="">Todo el catálogo</option>
            {catalog?.services.map(s => <option key={s.id} value={s.id}>{s.name}{s.active ? '' : ' (inactivo)'}</option>)}</select></label>
          <label>Método de pago<select value={filters.payment ?? ''} onChange={e => updateFilter({ payment:e.target.value as Payment | '' })}><option value="">Todos los métodos</option>
            {Object.entries(payments).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <button type="button" className="ops-button" disabled={!filtered && !search} onClick={() => { setFilters({}); setSearch(''); setPage(0); }}>Limpiar filtros</button>
        </div>
        {filtered && <p className="sales-muted">Se muestran ventas completas que incluyen los conceptos seleccionados. Cada venta cuenta como una atención.</p>}
      </details>
      {!filtersOpen && filtered && <button type="button" className="ops-button" onClick={() => { setFilters({}); setSearch(''); setPage(0); }}>Limpiar filtros</button>}
      {catalogError && <p role="alert" className="ops-error">{catalogError}</p>}
    </section>
    {error ? <div className="sales-card"><p className="ops-error" role="alert">{error}</p><button className="ops-button" type="button" onClick={() => setAttempt(a => a+1)}>Reintentar</button></div>
      : !stats ? <div className="sales-loading" role="status">Consultando ventas e indicadores…</div> : <>
      <dl className="sales-kpis" aria-label="Indicadores de ventas">
        <KpiCard label="Ventas totales" value={formatMoney(stats.revenue)} note={`${formatCount(stats.services)} servicios · Sin propinas`} icon={Banknote} change={comparison('revenue')}/>
        <KpiCard label="Saldo para NATGOLD" value={formatMoney(stats.balance)} note="Antes de otros gastos e impuestos" icon={Wallet} change={comparison('balance')}/>
        <KpiCard label="Atenciones" value={formatCount(stats.visits)} note={`${formatCount(stats.unique_clients)} clientes identificados únicos · ${stats.unidentified_visits} sin identificar`} icon={Users} change={comparison('visits')}/>
        <KpiCard label="Ticket promedio" value={formatMoney(stats.average_ticket)} note="Ventas / atenciones" icon={Receipt} change={comparison('average_ticket')}/>
        <KpiCard label="Comisiones generadas" value={formatMoney(stats.commissions)} note={`${formatMoney(stats.service_commissions)} servicios · ${formatMoney(stats.product_commissions)} productos`} icon={TrendingUp} change={comparison('commissions')}/>
        <KpiCard label="Propinas registradas" value={formatMoney(stats.tips)} note={stats.missing_tips ? `${stats.missing_tips} ventas sin información de propina` : 'Separadas de las ventas del negocio'} icon={Coins} change={comparison('tips')}/>
      </dl>
      {!!stats.missing_commissions && <p className="sales-muted">{stats.missing_commissions} conceptos históricos no tienen comisión registrada. El saldo descuenta únicamente las comisiones conocidas.</p>}
      <div className="sales-chart-grid"><RevenueChart stats={stats} daily={daily}/><ServiceDistribution stats={stats} selected={filters.service}
        onSelect={id => updateFilter({ service: filters.service === id ? '' : id })}/><BarberPerformance stats={stats} selected={filters.barber}
        onSelect={id => updateFilter({ barber:filters.barber === id ? '' : id })}/></div>
      <PaymentDistribution stats={stats} selected={filters.payment} onSelect={method => updateFilter({ payment:filters.payment === method ? '' : method })}/>
    </>}
    <section className="sales-card sales-register" aria-labelledby="sales-register-title">
      <div className="sales-register-head"><h2 id="sales-register-title">Registro de ventas{daily ? ' del día' : ''}</h2><div className="ops-actions">
        {owner && <button className="ops-button" type="button" disabled={exporting || !data?.register.total} onClick={() => void exportSales()}><Download size={16} aria-hidden="true"/>{exporting ? 'Exportando…' : 'Exportar CSV'}</button>}
        <a className="admin-primary" href="#registrar"><Plus size={17} aria-hidden="true"/> Registrar servicio</a></div></div>
      <div className="sales-register-tools"><label>Buscar ventas<input type="search" placeholder="Cliente, barbero o servicio…" maxLength={100} value={search} onChange={e => setSearch(e.target.value)}/></label>
        <label>Ordenar ventas<select value={sort} onChange={e => { setSort(e.target.value as SalesSort); setPage(0); }}><option value="newest">Más recientes</option><option value="oldest">Más antiguas</option><option value="highest">Mayor importe</option><option value="lowest">Menor importe</option></select></label></div>
      {exportError && <p className="ops-error" role="alert">{exportError}</p>}
      {data ? data.register.orders.length ? <SalesTable orders={data.register.orders} onSelect={setDetail}/>
        : <p className="sales-empty">Sin ventas para la fecha y los filtros seleccionados.</p> : !error && <p className="sales-muted">Cargando registro…</p>}
      {stats && <div className="sales-register-total"><strong>{daily ? 'Total del día' : 'Total del período'}{filtered ? ' filtrado' : ''}</strong><span>{formatCount(stats.visits)} atenciones</span><span>{formatCount(stats.services)} servicios</span>
        <b>{formatMoney(stats.revenue)} ventas</b><span>{formatMoney(stats.tips)} propinas</span><span>{formatMoney(stats.commissions)} comisiones</span></div>}
      {(page > 0 || (data?.register.total ?? 0)>SALES_PAGE_SIZE) && <div className="sales-pagination"><button className="ops-button" type="button" disabled={!data || !page} onClick={() => setPage(p => p-1)}>Anterior</button>
        <span>Página {page+1}{data && ` de ${Math.max(1,Math.ceil(data.register.total/SALES_PAGE_SIZE))}`}</span><button className="ops-button" type="button" disabled={!data || (page+1)*SALES_PAGE_SIZE >= data.register.total} onClick={() => setPage(p => p+1)}>Siguiente</button></div>}
      <p className="sales-muted">Los totales excluyen ventas anuladas. El CSV conserva su estado y motivo para revisión.</p>
    </section>
    {stats && <div className="sales-bottom-grid"><RevenueBreakdown stats={stats}/>{daily && <DailyClosing stats={stats} filtered={filtered}/>}</div>}
    {detail && <SaleDetailDrawer key={detail.id} order={detail} canVoid={owner} onClose={() => setDetail(null)} onChanged={onChanged}/>}
  </div>;
}
