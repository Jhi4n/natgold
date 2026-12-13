import { useEffect, useState } from 'react';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Banknote, CalendarDays, CheckCircle2, ChevronRight, Coins,
  Crown, Lightbulb, Plus, QrCode, Receipt, Scissors, Tag, UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { comparisonRange, dashboardRange, dayOffset, readPanelDashboard, toCalendarDate, totalDays } from './adminReports';
import type { DailyRevenue, PanelDashboard, ReportCategory, ReportPeriod } from './adminReports';
import { readDigitalImpact } from './DigitalImpactApi';
import type { DigitalImpactReport } from './DigitalImpactApi';
import { readGoldCampaignSettings } from './GoldCampaignApi';
import type { GoldCampaignSettings } from './GoldCampaignApi';
import { channels, formatCount, formatMoney, getSalesSummary, operationError, payments } from './operations';
import type { Channel, DateRange, Payment, SalesSummary } from './operations';
import './control-dashboard.css';

const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const dateLabel = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const weekdayLabel = new Intl.DateTimeFormat('es-EC', { weekday: 'short', timeZone: 'UTC' });
const timeLabel = new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Guayaquil' });
const percent = new Intl.NumberFormat('es-EC', { style: 'percent', maximumFractionDigits: 0 });
const compactMoney = new Intl.NumberFormat('es-EC', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});

function rangeLabel(range: DateRange) {
  const start = dateLabel.format(toCalendarDate(range.from));
  return range.from === range.to ? start : `${start} – ${dateLabel.format(toCalendarDate(range.to))}`;
}

function useDashboard(initial: Exclude<ReportPeriod, 'custom'>, revision: number) {
  const [filter, setFilter] = useState(() => ({ period: initial as ReportPeriod, range: dashboardRange(initial) }));
  const [result, setResult] = useState<PanelDashboard | null>(null);
  const [error, setError] = useState('');
  const { period, range } = filter;
  const previous = comparisonRange(range, period);
  const previousFrom = previous.from;
  const previousTo = previous.to;

  useEffect(() => {
    let current = true;
    setError('');
    setResult(null);
    readPanelDashboard(range, { from: previousFrom, to: previousTo }).then(data => {
      if (current) setResult(data);
    }).catch(error => {
      if (current) setError(operationError(error, 'No se pudo consultar el período.', 'panel-reportes.sql'));
    });
    return () => { current = false; };
  }, [range, previousFrom, previousTo, revision]);

  return { period, range, previous, result, error, setFilter };
}

const periodOptions = [
  ['today', 'Hoy'], ['yesterday', 'Ayer'], ['week', 'Esta semana'], ['month', 'Este mes'], ['last30', 'Últimos 30 días'], ['custom', 'Rango personalizado'],
] as const;

function PeriodFilter({ period, range, onChange }: {
  period: ReportPeriod; range: DateRange; onChange: (value: { period: ReportPeriod; range: DateRange }) => void;
}) {
  const [custom, setCustom] = useState(period === 'custom');
  const [dateError, setDateError] = useState('');
  const today = dashboardRange('today').to;

  function submitRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const from = String(values.get('from'));
    const to = String(values.get('to'));
    if (!from || !to || from > to || to > today || totalDays({ from, to }) > 366) {
      setDateError('Ingresa un rango de hasta 366 días, con fechas hasta hoy.');
      return;
    }
    setDateError('');
    onChange({ period: 'custom', range: { from, to } });
  }

  return <div className="control-period">
    <span className="control-period-date">{rangeLabel(range)}</span>
    <label className="control-period-select">
      <CalendarDays size={17} aria-hidden="true"/>
      <select aria-label="Período del informe" value={custom ? 'custom' : period} onChange={event => {
        const next = event.target.value as ReportPeriod;
        setCustom(next === 'custom');
        setDateError('');
        if (next !== 'custom') onChange({ period: next, range: dashboardRange(next) });
      }}>
        {periodOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    {custom && <form className="control-custom" key={range.from + range.to} onSubmit={submitRange} onChange={() => setDateError('')}>
      <label>Desde<input type="date" name="from" required defaultValue={range.from} max={today}/></label>
      <label>Hasta<input type="date" name="to" required defaultValue={range.to} max={today}/></label>
      <button className="ops-button" type="submit">Aplicar</button>
      {dateError && <p role="alert" className="ops-error">{dateError}</p>}
    </form>}
  </div>;
}

function Metric({ icon: Icon, label, value, children }: { icon: LucideIcon; label: string; value: string; children?: ReactNode }) {
  return <div className="control-metric">
    <dt><span className="control-metric-icon"><Icon size={25} strokeWidth={1.75} aria-hidden="true"/></span>{label}</dt>
    <dd><strong>{value}</strong>{children && <small>{children}</small>}</dd>
  </div>;
}

function Change({ value, prior }: { value: number; prior: number }) {
  if (prior <= 0) return value > 0 ? <span>Sin registros en el período anterior</span> : null;
  const change = (value - prior) / prior;
  const Icon = change < 0 ? ArrowDownRight : ArrowUpRight;
  return change === 0 ? <span>Sin cambios frente al período anterior</span> : <span className={`control-change ${change < 0 ? 'control-change-down' : ''}`}>
    <Icon size={15} aria-hidden="true"/> {change > 0 ? '+' : ''}{percent.format(change)} <span>vs. período anterior</span>
  </span>;
}

function Card({ title, icon: Icon, children, className = '', action }: {
  title: string; icon?: LucideIcon; children: ReactNode; className?: string; action?: ReactNode;
}) {
  return <section className={`control-card ${className}`}>
    <div className="control-card-heading"><h2>{Icon && <Icon size={22} aria-hidden="true"/>}{title}</h2>{action}</div>
    {children}
  </section>;
}

function DailyChart({ daily, range, comparison }: {
  daily: DailyRevenue[]; range: DateRange; comparison?: { value: number; prior: number };
}) {
  if (!daily.some(row => row.services > 0)) return <p className="control-empty">Todavía no hay ventas en estas fechas.</p>;
  const values = new Map(daily.map(row => [row.day, row.revenue]));
  const rows = Array.from({ length: totalDays(range) }, (_, index) => {
    const day = dayOffset(range.from, index);
    return { day, value: values.get(day) ?? 0 };
  });
  const maximum = Math.max(...rows.map(row => row.value), 5);
  const scale = 10 ** Math.floor(Math.log10(maximum / 5));
  const step = Math.ceil(maximum / 5 / scale) * scale;
  const ceiling = step * 5;
  const last = rows[rows.length - 1].day;

  return <>
    {comparison && <p className="control-chart-comparison"><Change value={comparison.value} prior={comparison.prior}/></p>}
    <div className="control-chart-scroll" tabIndex={rows.length > 8 ? 0 : undefined} aria-label="Gráfico de ingresos diarios">
      <div className="control-chart" style={{ '--days': rows.length } as CSSProperties}>
        <div className="control-chart-axis" aria-hidden="true">{Array.from({ length: 6 }, (_, index) =>
          <span key={index}>{compactMoney.format((5 - index) * step)}</span>)}</div>
        <ul className="control-chart-bars">
          {rows.map(({ day, value }) => <li key={day} className={day === last ? 'control-chart-current' : undefined}
            aria-label={`${dateLabel.format(toCalendarDate(day))} · ${formatMoney(value)}`}
            title={`${dateLabel.format(toCalendarDate(day))} · ${formatMoney(value)}`}>
            <span className="control-chart-column" style={{ '--bar': `${value / ceiling * 100}%` } as CSSProperties} aria-hidden="true"/>
            <span className="control-chart-label" aria-hidden="true">{rows.length <= 7 ? weekdayLabel.format(toCalendarDate(day)) : day.slice(5).split('-').reverse().join('/')}</span>
          </li>)}
        </ul>
      </div>
    </div>
  </>;
}

const serviceColors = ['#efc568', '#c89943', '#aa7e35', '#a39680', '#6f6c67'];

function ServicesChart({ services }: { services: ReportCategory[] }) {
  if (!services.length) return <p className="control-empty">Los servicios aparecerán después de la primera venta.</p>;
  const total = services.reduce((sum, item) => sum + item.count, 0);
  const displayed = services.length <= 5 ? services : [
    ...services.slice(0, 4),
    { id: 'remaining', name: 'Otros servicios', count: services.slice(4).reduce((sum, item) => sum + item.count, 0) },
  ];
  let cursor = 0;
  const arcs = displayed.map(({ count }, index) => {
    const start = cursor;
    cursor += count / total * 100;
    return `${serviceColors[index]} ${start}% ${cursor}%`;
  }).join(', ');
  return <div className="control-services-chart">
    <div className="control-ring" style={{ background: `conic-gradient(${arcs})` }}>
      <div><strong>{formatCount(total)}</strong><span>Servicios</span></div>
    </div>
    <ul className="control-ring-legend">
      {displayed.map(({ id, name, count }, index) => <li key={id ?? name}>
        <span className="control-ring-dot" style={{ background: serviceColors[index] }} aria-hidden="true"/>
        <span>{name}</span><strong>{percent.format(count / total)}</strong>
      </li>)}
    </ul>
  </div>;
}

function RankList({ rows, empty = 'Sin actividad para este período.' }: {
  rows: (ReportCategory & { detail?: string })[]; empty?: string;
}) {
  if (!rows.length) return <p className="control-empty">{empty}</p>;
  const max = Math.max(...rows.map(row => row.count), 1);
  return <ul className="control-ranks">{rows.map(row => <li key={row.id ?? row.name}>
    <span>{row.name}</span><strong>{row.detail ?? formatCount(row.count)}</strong>
    <span aria-hidden="true"><i style={{ width: `${row.count / max * 100}%` }}/></span>
  </li>)}</ul>;
}

function QuickActions({ owner }: { owner: boolean }) {
  return <Card title="Acciones rápidas" className="control-actions-card">
    <a className="control-action-primary" href="#registrar"><Plus size={19} aria-hidden="true"/> Registrar servicio</a>
    <a href="#clientes/nuevo"><UsersRound size={19} aria-hidden="true"/> Nuevo cliente</a>
    <a href="#ventas/hoy"><Receipt size={19} aria-hidden="true"/> Ver ventas de hoy</a>
    {owner && <a href="#promociones"><Tag size={19} aria-hidden="true"/> Gestionar promociones</a>}
  </Card>;
}

function RecentOrders({ rows }: { rows: PanelDashboard['recent_orders'] }) {
  return <Card title="Últimas ventas" className="control-recent" action={<a className="control-text-link" href="#ventas">Ver todas <ArrowRight size={16} aria-hidden="true"/></a>}>
    {rows.length ? <div className="control-sales-scroll" tabIndex={0} aria-label="Últimas ventas">
      <table>
        <thead><tr><th scope="col">Hora</th><th scope="col">Cliente</th><th scope="col">Servicio</th><th scope="col">Barbero</th><th scope="col">Total</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{timeLabel.format(new Date(row.created_at))}</td><td>{row.client_name || 'Venta anónima'}</td>
          <td>{row.service_name}</td><td>{row.barber_name}</td><td>{formatMoney(row.amount)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="control-empty">No hay ventas registradas en este período.</p>}
  </Card>;
}

function CampaignProgress({ revision }: { revision: number }) {
  const [campaign, setCampaign] = useState<GoldCampaignSettings | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    let current = true;
    setStatus('loading');
    readGoldCampaignSettings().then(data => { if (current) { setCampaign(data); setStatus('ready'); } })
      .catch(() => { if (current) setStatus('error'); });
    return () => { current = false; };
  }, [revision]);

  const target = campaign?.target ?? 0;
  const visits = campaign?.valid_visits ?? 0;
  const remaining = Math.max(0, target - visits);
  return <Card title="Cliente de Oro" icon={Crown} className="control-campaign"
    action={<a className="control-icon-link" href="#promociones/oro" aria-label="Gestionar Cliente de Oro"><ArrowUpRight size={18} aria-hidden="true"/></a>}>
    {status === 'loading' ? <p role="status" className="control-empty">Consultando campaña…</p> : status === 'error' ?
      <p role="alert" className="control-empty">No se pudo consultar la campaña.</p> : !campaign?.approved_at || !target ?
      <p className="control-empty">Publica una campaña para ver su avance.</p> : <>
        <p className="control-campaign-total"><strong>{formatCount(visits)}</strong> / {formatCount(target)}</p>
        <progress aria-label="Clientes validados para Cliente de Oro" value={Math.min(visits, target)} max={target}/>
        <p>{campaign.rewarded_at ? 'Premio entregado' : campaign.ended_at ? 'Campaña finalizada' : remaining === 0 ? 'Meta alcanzada'
          : remaining === 1 ? 'Falta un cliente' : `Faltan ${formatCount(remaining)} clientes`}</p>
      </>}
  </Card>;
}

function observationNotes(report: PanelDashboard, range: DateRange) {
  const notes: string[] = [];
  const [top, next] = report.by_service;
  if (report.services >= 4 && top && top.count >= 2 && top.count > (next?.count ?? 0)) notes.push(`${top.name} es el servicio más solicitado.`);
  if (totalDays(range) >= 5 && report.services >= 6 && report.by_weekday.length > 1) {
    const ranked = [...report.by_weekday].sort((a, b) => b.revenue - a.revenue);
    if (ranked[0].revenue > ranked[1].revenue) notes.push(`${weekdays[ranked[0].key - 1]} registró los mayores ingresos del período.`);
    const activeDays = [...report.by_weekday].sort((a, b) => a.count / a.active_days - b.count / b.active_days);
    const [slowest, second] = activeDays;
    if (activeDays.length >= 3 && slowest.count / slowest.active_days < second.count / second.active_days) {
      notes.push(`${weekdays[slowest.key - 1]} tuvo menos servicios por día con registros.`);
    }
  }
  if (report.prior_returning_clients > 0 && report.returning_clients > report.prior_returning_clients) {
    const extra = report.returning_clients - report.prior_returning_clients;
    notes.push(`Volvieron ${formatCount(extra)} clientes más que en el período anterior.`);
  }
  return notes.slice(0, 3);
}

export function ControlDashboard({ owner, revision }: { owner: boolean; revision: number }) {
  const { period, range, result, error, setFilter } = useDashboard('today', revision);
  const isToday = period === 'today';
  const chartRange = isToday ? { from: dayOffset(range.to, -6), to: range.to } : range;
  const observations = result && owner ? observationNotes(result, range) : [];

  return <div className="ops control-dashboard">
    <PeriodFilter period={period} range={range} onChange={setFilter}/>
    {error && <p role="alert" className="ops-error">{error} <button className="ops-button" type="button" onClick={() => setFilter({ period, range: { ...range } })}>Reintentar</button></p>}
    {!result && !error && <p className="control-pending" role="status">Consultando la operación…</p>}
    {result && <>
      <dl className="control-metrics">
        {owner && <Metric icon={Banknote} label="Ingresos de hoy" value={formatMoney(result.today_revenue ?? 0)}>
          {formatMoney(result.month_revenue ?? 0)} acumulados este mes
        </Metric>}
        <Metric icon={Scissors} label="Servicios realizados" value={formatCount(result.services)}>
          <Change value={result.services} prior={result.prior_services}/>
        </Metric>
        <Metric icon={UsersRound} label="Clientes atendidos" value={formatCount(result.clients)}>
          {formatCount(result.new_clients)} nuevos · {formatCount(result.returning_clients)} recurrentes
        </Metric>
        {owner && <Metric icon={Coins} label="Comisiones generadas" value={formatMoney(result.commissions ?? 0)}>
          {result.revenue ? `${percent.format((result.commissions ?? 0) / result.revenue)} de los ingresos del período` : 'Sin ventas en el período'}
        </Metric>}
      </dl>
      <div className="control-grid">
        {owner && <Card title={isToday ? 'Ingresos de los últimos 7 días' : 'Evolución de ingresos'} className="control-revenue"
          action={!isToday && <strong className="control-amount">{formatMoney(result.revenue ?? 0)}</strong>}>
          <DailyChart daily={isToday ? result.by_recent_day : result.by_day} range={chartRange}
            comparison={{ value: result.revenue ?? 0, prior: result.prior_revenue ?? 0 }}/>
        </Card>}
        <Card title="Servicios más solicitados" className="control-services"><ServicesChart services={result.by_service}/></Card>
        <QuickActions owner={owner}/>
        <RecentOrders rows={result.recent_orders}/>
        {owner && <div className="control-highlight-stack">
          <CampaignProgress revision={revision}/>
          <Card title="Fidelización QR" icon={QrCode} action={<a className="control-icon-link" href="#configuracion/fidelidad" aria-label="Configurar fidelización QR"><ChevronRight size={18} aria-hidden="true"/></a>}>
            <p className="control-qr-total"><strong>{formatCount(result.qr_clients ?? 0)}</strong> tarjetas activadas desde el QR</p>
            <p>{formatCount(result.qr_clients_in_period ?? 0)} activadas por QR y {formatCount(result.by_channel.find(item => item.name === 'web')?.count ?? 0)} clientes captados desde la web en el período.</p>
          </Card>
        </div>}
        {observations.length > 0 ? <Card title="Observaciones" icon={Lightbulb} className="control-observations">
          <ul>{observations.map(note => <li key={note}><CheckCircle2 size={17} aria-hidden="true"/>{note}</li>)}</ul>
        </Card> : owner && <Card title="Métodos de pago" className="control-observations">
          <RankList rows={result.by_payment.map(row => ({ ...row, name: payments[row.name as Payment] ?? row.name }))}/>
        </Card>}
      </div>
      {owner && <div className="control-details">
        <Card title="Rendimiento por barbero" action={<a className="control-text-link" href="#barberos">Ver equipo <ArrowRight size={16} aria-hidden="true"/></a>}>
          <RankList rows={result.by_barber.map(row => ({ id: row.id, name: row.name, count: row.revenue, detail: `${formatMoney(row.revenue)} · ${formatCount(row.count)} servicios` }))}/>
        </Card>
        {observations.length > 0 && <Card title="Métodos de pago">
          <RankList rows={result.by_payment.map(row => ({ ...row, name: payments[row.name as Payment] ?? row.name }))}/>
        </Card>}
      </div>}
    </>}
    {!result && error && <QuickActions owner={owner}/>}
  </div>;
}

function DigitalStats({ range, revision }: { range: DateRange; revision: number }) {
  const [impact, setImpact] = useState<DigitalImpactReport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setImpact(null);
    setError('');
    readDigitalImpact(range.from, range.to).then(data => { if (current) setImpact(data); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo consultar el impacto digital.', 'panel-reportes.sql')); });
    return () => { current = false; };
  }, [range, revision]);

  if (!impact) return <p role={error ? 'alert' : 'status'} className={error ? 'ops-error' : 'control-pending'}>{error || 'Consultando el impacto digital…'}</p>;
  const afterCommission = impact.web_revenue - (impact.web_commissions ?? 0);
  const launchInvestment = 100;
  return <div className="control-details">
    <Card title="Interacciones digitales">
      <dl className="control-stats-list">
        <div><dt>Visitas de página</dt><dd>{formatCount(impact.page_views)}</dd></div>
        <div><dt>Clics en WhatsApp</dt><dd>{formatCount(impact.whatsapp_clicks)}</dd></div>
        <div><dt>Clics en Cómo llegar</dt><dd>{formatCount(impact.maps_clicks)}</dd></div>
        <div><dt>Clics en promociones</dt><dd>{formatCount(impact.promotion_clicks ?? 0)}</dd></div>
        <div><dt>Aperturas del QR de espejos</dt><dd>{formatCount(impact.mirror_qr_opens)}</dd></div>
      </dl>
    </Card>
    <Card title="Captación y fidelización">
      <dl className="control-stats-list">
        <div><dt>Nuevos clientes captados desde la web</dt><dd>{formatCount(impact.web_clients)}</dd></div>
        <div><dt>Visitas registradas con origen web</dt><dd>{formatCount(impact.arrivals_from_web ?? 0)}</dd></div>
        <div><dt>Visitas verificadas de clientes captados desde la web</dt><dd>{formatCount(impact.web_visits)}</dd></div>
        <div><dt>Tarjetas activadas desde el QR de espejos</dt><dd>{formatCount(impact.qr_registrations ?? 0)}</dd></div>
        <div><dt>Premios Cliente de Oro entregados</dt><dd>{formatCount(impact.campaign_rewards ?? 0)}</dd></div>
        <div><dt>Beneficios de fidelidad canjeados</dt><dd>{formatCount(impact.loyalty_rewards ?? 0)}</dd></div>
      </dl>
    </Card>
    <Card title="Recuperación de la inversión" className="control-investment">
      <dl className="control-stats-list">
        <div><dt>Ingresos de clientes captados desde la web</dt><dd>{formatMoney(impact.web_revenue)}</dd></div>
        <div><dt>Comisiones asociadas</dt><dd>{formatMoney(impact.web_commissions ?? 0)}</dd></div>
        <div><dt>Descuentos incluidos en el total cobrado</dt><dd>{formatMoney(impact.web_discounts ?? 0)}</dd></div>
        <div><dt>Importe restante antes de otros gastos</dt><dd>{formatMoney(afterCommission)}</dd></div>
        <div><dt>Avance frente a la inversión inicial</dt><dd>{percent.format(afterCommission / launchInvestment)}</dd></div>
      </dl>
      <p className="control-note">La atribución se basa en el canal registrado en cada ficha. El importe restante excluye otros gastos y refleja los descuentos al momento del cobro.</p>
    </Card>
  </div>;
}

function MarketingSegments({ range, revision }: { range: DateRange; revision: number }) {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<SalesSummary | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    setReport(null);
    setError('');
    getSalesSummary(range).then(data => { if (active) setReport(data); })
      .catch(error => { if (active) setError(operationError(error, 'No se pudieron consultar los segmentos.', 'panel-reportes.sql')); });
    return () => { active = false; };
  }, [open, range, revision]);
  return <details className="ops-card" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Segmentos y promociones</summary>
    {open && (report ? <div className="ops-stack">
      <p>Clientes atendidos que dieron permiso de contacto · {formatCount(report.contactable_clients ?? 0)}</p>
      <div className="control-details">
        <Card title="Edad"><RankList rows={(report.by_age ?? []).map(row => ({ name: row.name, count: row.clients }))} empty="Sin edades registradas."/></Card>
        <Card title="Intereses"><RankList rows={(report.by_interest ?? []).map(row => ({ name: row.name, count: row.clients }))} empty="Sin intereses registrados."/></Card>
        <Card title="Promociones usadas"><RankList rows={(report.by_promotion ?? []).map(row => ({ name: row.name, count: row.services }))} empty="Sin promociones aplicadas."/></Card>
      </div>
    </div> : <p className={error ? 'ops-error' : 'control-pending'} role={error ? 'alert' : 'status'}>{error || 'Consultando segmentos…'}</p>)}
  </details>;
}

export function StatisticsPage({ revision }: { revision: number }) {
  const { period, range, previous, result, error, setFilter } = useDashboard('last30', revision);
  const avg = result?.sales ? (result.revenue ?? 0) / result.sales : 0;
  return <div className="ops control-dashboard">
    <PeriodFilter period={period} range={range} onChange={setFilter}/>
    {result ? <>
      <dl className="control-metrics">
        <Metric icon={Banknote} label="Ingresos del período" value={formatMoney(result.revenue ?? 0)}>
          <Change value={result.revenue ?? 0} prior={result.prior_revenue ?? 0}/>
        </Metric>
        <Metric icon={Receipt} label="Ticket promedio" value={formatMoney(avg)}>
          {formatCount(result.sales)} ventas válidas · {formatMoney(result.discounts ?? 0)} en descuentos
        </Metric>
        <Metric icon={Scissors} label="Servicios realizados" value={formatCount(result.services)}>
          <Change value={result.services} prior={result.prior_services}/>
        </Metric>
        <Metric icon={UsersRound} label="Visitas recurrentes" value={formatCount(result.repeat_visits)}>
          {formatCount(result.returning_clients)} clientes recurrentes
        </Metric>
      </dl>
      <div className="control-details">
        <Card title="Ingresos diarios" className="control-investment">
          <DailyChart daily={result.by_day} range={range}/>
          <p className="control-note">Comparación con {rangeLabel(previous)} · {formatMoney(result.prior_revenue ?? 0)} y {formatCount(result.prior_services)} servicios.</p>
        </Card>
        <Card title="Demanda por día">
          <RankList rows={result.by_weekday.map(row => ({ name: weekdays[row.key - 1], count: row.count }))}/>
        </Card>
        <Card title="Demanda por hora">
          <RankList rows={result.by_hour.map(row => ({ name: `${String(row.key).padStart(2, '0')}:00`, count: row.count }))}/>
        </Card>
        <Card title="Servicios más solicitados"><ServicesChart services={result.by_service}/></Card>
        <Card title="Rendimiento por barbero">
          <RankList rows={result.by_barber.map(row => ({ id: row.id, name: row.name, count: row.revenue, detail: formatMoney(row.revenue) }))}/>
        </Card>
        <Card title="Canales de adquisición">
          <RankList rows={result.by_channel.map(row => ({ ...row, name: channels[row.name as Channel] ?? row.name }))} empty="No hay clientes registrados en este período."/>
        </Card>
        <Card title="Clientes atendidos">
          <RankList rows={[{ name: 'Nuevos', count: result.new_clients }, { name: 'Recurrentes', count: result.returning_clients }]}/>
        </Card>
      </div>
    </> : <p role={error ? 'alert' : 'status'} className={error ? 'ops-error' : 'control-pending'}>{error || 'Calculando estadísticas…'}
      {error && <button className="ops-button" type="button" onClick={() => setFilter({ period, range: { ...range } })}>Reintentar</button>}</p>}
    <DigitalStats range={range} revision={revision}/>
    <MarketingSegments range={range} revision={revision}/>
  </div>;
}
