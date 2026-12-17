import { useState } from 'react';
import { Banknote, Scissors, Trophy, TrendingUp } from 'lucide-react';
import { formatCount, formatMoney, payments } from './operations';
import type { Payment } from './operations';
import { share, ticket } from './salesAnalysis';
import type { SalesMetric, SalesStats } from './salesAnalysis';

const metricLabels: Record<SalesMetric,string> = { revenue: 'Ventas', balance: 'Saldo NATGOLD', visits: 'Atenciones', commissions: 'Comisiones' };
const colors = ['#e9b85d','#c99b5b','#a68b60','#d8d4c9','#8c9490','#b8a789'];
const percent = (value: number) => new Intl.NumberFormat('es-EC',{ maximumFractionDigits: 1 }).format(value) + '%';

export function RevenueChart({ stats, daily }: { stats: SalesStats; daily: boolean }) {
  const [metric,setMetric] = useState<SalesMetric>('revenue');
  const [selected,setSelected] = useState<string | null>(null);
  const data = daily ? Array.from({ length: 24 }, (_,hour) => {
    const label = String(hour).padStart(2,'0') + ':00';
    return stats.series.find(p => p.label === label) ?? { label, revenue: 0, balance: 0, visits: 0, commissions: 0 };
  }) : stats.series;
  const peak = Math.max(1,...data.map(p => p[metric]));
  const x = (i: number) => 45 + i / Math.max(data.length-1,1)*600;
  const y = (v: number) => 192 - v/peak*150;
  const points = data.map((p,i) => `${x(i)},${y(p[metric])}`).join(' ');
  const point = data.find(p => p.label === selected);
  const value = (n: number) => metric === 'visits' ? formatCount(n) : formatMoney(n);
  return <section className="sales-card sales-evolution" aria-labelledby="sales-evolution-title">
    <div className="sales-card-head"><h2 id="sales-evolution-title"><TrendingUp size={20}/> {daily ? 'Ventas por hora' : 'Evolución de ventas'}</h2>
      <select aria-label="Indicador de evolución" value={metric} onChange={e => setMetric(e.target.value as SalesMetric)}>
        {Object.entries(metricLabels).map(([key,label]) => <option value={key} key={key}>{label}</option>)}
      </select></div>
    {daily && !!stats.untimed_visits && <p className="sales-muted">{stats.untimed_visits} atenciones solo tienen fecha. Se incluyen en los totales, sin asignarles una hora.</p>}
    {stats.visits && (!daily || stats.series.length > 0) ? <><div className="sales-line-chart">
      <svg viewBox="0 0 670 230" role="group" aria-label={`${metricLabels[metric]} ${daily ? 'por hora de Ecuador' : 'por día'}`}>
        {[0,.25,.5,.75,1].map(t => <g key={t}><line x1="45" x2="645" y1={y(t*peak)} y2={y(t*peak)} stroke="#2c2c2c"/>
          <text x="37" y={y(t*peak)+4} textAnchor="end">{metric === 'visits' ? Math.round(t*peak) : '$'+(t*peak).toFixed(0)}</text></g>)}
        <polygon points={`45,192 ${points} ${x(data.length-1)},192`} fill="#e9b85d" opacity=".09"/>
        <polyline points={points} fill="none" stroke="#e9b85d" strokeWidth="2.5" strokeLinejoin="round"/>
        {data.map((p,i) => <g key={p.label}>
          {(i % Math.max(1,Math.ceil(data.length/6)) === 0 || i === data.length-1) && <text x={x(i)} y="217" textAnchor="middle">{daily ? p.label : p.label.slice(5)}</text>}
          <circle cx={x(i)} cy={y(p[metric])} r={selected === p.label ? 6 : 3.5} fill="#e9b85d"/>
          <circle cx={x(i)} cy={y(p[metric])} r="10" fill="transparent" tabIndex={0} role="button"
            aria-label={`${p.label}: ${value(p[metric])}`} onMouseEnter={() => setSelected(p.label)} onFocus={() => setSelected(p.label)}
            onClick={() => setSelected(p.label)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(p.label); } }}>
            <title>{p.label} · {value(p[metric])}</title></circle>
        </g>)}
      </svg></div>
      <p className="sales-chart-caption" aria-live="polite">{point ? `${point.label} · ${metricLabels[metric]}: ${value(point[metric])}` : 'Selecciona un punto para consultar el detalle.'} <span>Hora de Ecuador</span></p>
    </> : <p className="sales-empty">{stats.visits ? 'Sin horarios registrados para mostrar una distribución por hora.' : 'Todavía no hay ventas válidas en este día.'}</p>}
  </section>;
}

export function ServiceDistribution({ stats, selected, onSelect }: {
  stats: SalesStats; selected?: number | ''; onSelect: (id: number) => void;
}) {
  const [mode,setMode] = useState<'quantity'|'revenue'>('quantity');
  const services = stats.by_service.filter(s => s.item_kind !== 'product');
  const total = services.reduce((sum,s) => sum+s[mode],0);
  let cursor = 0;
  const gradient = services.map((s,i) => {
    const start = cursor; cursor += share(s[mode],total);
    return `${colors[i % colors.length]} ${start}% ${cursor}%`;
  }).join(',');
  return <section className="sales-card" aria-labelledby="sales-services-title">
    <div className="sales-card-head"><h2 id="sales-services-title"><Scissors size={20}/> Servicios más solicitados</h2>
      <select aria-label="Distribución de servicios" value={mode} onChange={e => setMode(e.target.value as typeof mode)}>
        <option value="quantity">Cantidad</option><option value="revenue">Ingresos</option>
      </select></div>
    {services.length ? <div className="sales-service-distribution"><div className="sales-donut" role="img"
      aria-label={`${formatCount(stats.services)} servicios; distribución por ${mode === 'quantity' ? 'cantidad' : 'ingresos'}`}
      style={{ background: total ? `conic-gradient(${gradient})` : '#2c2c2c' }}>
      <div><strong>{mode === 'quantity' ? formatCount(stats.services) : formatMoney(total)}</strong><small>{mode === 'quantity' ? 'Servicios' : 'En servicios'}</small></div></div>
      <ul className="sales-legend">{services.map((s,i) => <li key={s.service_id}><button type="button" aria-pressed={selected === s.service_id}
        onClick={() => onSelect(s.service_id)}><i style={{ background: colors[i % colors.length] }}/><span><strong>{s.name}</strong>
          <small>{formatCount(s.quantity)} servicios · {formatMoney(s.revenue)}</small></span><b>{percent(share(s[mode],total))}</b></button></li>)}</ul>
    </div> : <p className="sales-empty">Sin servicios para los filtros seleccionados.</p>}
  </section>;
}

function Avatar({ name, photo }: { name: string; photo: string | null }) {
  const [broken,setBroken] = useState(false);
  return <span className="sales-avatar" aria-hidden="true">{photo && !broken ? <img src={photo} alt="" loading="lazy" onError={() => setBroken(true)}/>
    : name.split(/\s+/).slice(0,2).map(p => p[0]).join('')}</span>;
}

export function BarberPerformance({ stats, selected, onSelect }: { stats: SalesStats; selected?: string; onSelect: (id: string) => void }) {
  const [sort,setSort] = useState<'revenue'|'visits'|'commissions'>('revenue');
  const rows = [...stats.by_barber].sort((a,b) => b[sort]-a[sort] || a.name.localeCompare(b.name));
  const max = Math.max(1,...rows.map(b => b[sort]));
  return <section className="sales-card" aria-labelledby="sales-barbers-title">
    <div className="sales-card-head"><h2 id="sales-barbers-title"><Trophy size={20}/> Rendimiento por barbero</h2>
      <select aria-label="Ordenar barberos" value={sort} onChange={e => setSort(e.target.value as typeof sort)}>
        <option value="revenue">Ventas</option><option value="visits">Atenciones</option><option value="commissions">Comisiones</option>
      </select></div>
    <ul className="sales-ranking">{rows.map(b => <li key={b.barber_id ?? 'unassigned'}><button type="button" disabled={!b.barber_id}
      aria-pressed={selected === b.barber_id} onClick={() => b.barber_id && onSelect(b.barber_id)} aria-label={`Filtrar ventas de ${b.name}`}>
      <Avatar key={b.photo_url ?? b.name} name={b.name} photo={b.photo_url}/><span className="sales-rank-info"><span><strong>{b.name}</strong><b>{sort === 'visits' ? formatCount(b.visits) : formatMoney(b[sort])}</b></span>
        <i className="sales-bar"><i style={{ width: `${b[sort]/max*100}%` }}/></i>
        <small>{formatCount(b.visits)} atenciones · {formatMoney(b.commissions)} comisión · Ticket {formatMoney(ticket(b.revenue,b.visits))}</small></span>
    </button></li>)}</ul>
    {!rows.length && <p className="sales-empty">Sin rendimiento registrado.</p>}
  </section>;
}

export function PaymentDistribution({ stats, selected, onSelect }: { stats: SalesStats; selected?: Payment | ''; onSelect: (method: Payment) => void }) {
  return <section className="sales-card" aria-labelledby="sales-payments-title">
    <div className="sales-card-head"><h2 id="sales-payments-title"><Banknote size={20}/> Métodos de pago</h2><span>Ventas sin propinas</span></div>
    <div className="sales-payment-grid">{Object.entries(payments).map(([key,label]) => {
      const p = stats.by_payment.find(p => p.payment_method === key);
      return <button type="button" key={key} aria-pressed={selected === key} onClick={() => onSelect(key as Payment)}>
        <span className={`sales-payment sales-payment-${key}`}>{label}</span><strong>{formatMoney(p?.revenue ?? 0)}</strong>
        <small>{formatCount(p?.visits ?? 0)} ventas · {percent(share(p?.revenue ?? 0,stats.revenue))}</small>
        <i className="sales-bar"><i style={{ width: `${share(p?.revenue ?? 0,stats.revenue)}%` }}/></i></button>;
    })}</div>
  </section>;
}
