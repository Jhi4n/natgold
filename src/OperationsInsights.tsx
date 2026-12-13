import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import {
  channels, formatCount, formatMoney, formatSaleDate, getBarbers, getSales, getSalesSummary,
  operationError, payments, periodRange, saveBarber, voidSale,
} from './operations';
import type { Barber, DateRange, Sale, SalesSummary } from './operations';

function useReport(range: DateRange, revision: number) {
  const [report, setReport] = useState<SalesSummary | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setReport(null);
    setError('');
    getSalesSummary(range).then(value => { if (current) setReport(value); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo consultar el período.')); });
    return () => { current = false; };
  }, [range, revision]);
  return { report, error };
}

function DateFilter({ range, onChange }: { range: DateRange; onChange: (range: DateRange) => void }) {
  const [error, setError] = useState('');
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const from = String(data.get('from'));
    const to = String(data.get('to'));
    if (from > to) { setError('La fecha de inicio debe ser igual o anterior a la fecha final.'); return; }
    setError('');
    onChange({ from, to });
  }
  const today = periodRange('today').to;
  return <div className="ops-filter">
    <div className="ops-actions" aria-label="Períodos rápidos">
      {([['today', 'Hoy'], ['month', 'Este mes'], ['last30', 'Últimos 30 días']] as const).map(([id, label]) => {
        const preset = periodRange(id);
        return <button className="ops-button" key={id} type="button"
          aria-pressed={preset.from === range.from && preset.to === range.to} onClick={() => { setError(''); onChange(preset); }}>{label}</button>;
      })}
    </div>
    <form className="ops-date-fields" onSubmit={apply} key={range.from + range.to} onChange={() => setError('')}>
      <label>Desde<input name="from" type="date" max={today} defaultValue={range.from} required/></label>
      <label>Hasta<input name="to" type="date" max={today} defaultValue={range.to} required/></label>
      <button className="ops-button" type="submit">Consultar</button>
    </form>
    {error && <p className="ops-error" role="alert">{error}</p>}
  </div>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="ops-metric"><dt>{label}</dt><dd>{value}</dd></div>;
}

function ReportStatus({ error, children = 'Consultando ventas…' }: { error: string; children?: string }) {
  return <p className={error ? 'ops-error' : 'ops-muted'} role={error ? 'alert' : 'status'}>{error || children}</p>;
}

function Bars({ title, rows, money = false, empty = 'Sin ventas en este período.' }: {
  title: string; rows: { name: string; value: number }[]; money?: boolean; empty?: string;
}) {
  const max = Math.max(1, ...rows.map(row => row.value));
  return <section className="ops-card ops-stack">
    <h2>{title}</h2>
    {rows.length ? <ul className="ops-bars">{rows.map(({ name, value }) => <li key={name}>
      <span>{name}</span><strong>{money ? formatMoney(value) : formatCount(value)}</strong>
      <div aria-hidden="true"><i style={{ width: `${value / max * 100}%` }}/></div>
    </li>)}</ul> : <p className="ops-muted">{empty}</p>}
  </section>;
}

export function SalesDashboard({ owner, revision }: { owner: boolean; revision: number }) {
  const [range, setRange] = useState(() => periodRange('month'));
  const { report, error } = useReport(range, revision);
  return <div className="ops ops-stack">
    <div className="ops-card ops-stack">
      <div className="ops-card-heading"><h2>Actividad de la barbería</h2>
        <a className="ops-button" href="#registrar">Registrar servicio <ArrowRight size={17} aria-hidden="true"/></a></div>
      <DateFilter range={range} onChange={setRange}/>
    </div>
    {report ? <>
      <dl className="ops-metrics">
        <Metric label="Ingresos" value={formatMoney(report.revenue)}/>
        <Metric label="Servicios cobrados" value={formatCount(report.services)}/>
        <Metric label="Clientes nuevos" value={formatCount(report.new_clients)}/>
        <Metric label="Clientes recurrentes" value={formatCount(report.returning_clients)}/>
        <Metric label="Ticket promedio" value={formatMoney(report.average_ticket)}/>
        {owner && report.commissions != null && <Metric label="Comisiones" value={formatMoney(report.commissions)}/>}
        {owner && report.after_commission != null && <Metric label="Ingresos después de comisiones" value={formatMoney(report.after_commission)}/>}
      </dl>
      <div className="ops-charts">
        <Bars title="Ingresos por día" money rows={report.by_day.map(row => ({ name: row.date.split('-').reverse().join('/'), value: row.revenue }))}/>
        <Bars title="Servicios más solicitados" rows={report.by_service.map(row => ({ name: row.name, value: row.services }))}/>
        <Bars title="Ingresos por barbero" money rows={report.by_barber.map(row => ({ name: row.name, value: row.revenue }))}/>
        <Bars title="Servicios por canal de llegada" rows={report.by_channel.map(row => ({ name: channels[row.channel] ?? row.channel, value: row.services }))}/>
      </div>
      {owner && <details className="ops-card">
        <summary>Segmentos y promociones</summary>
        <p>Clientes atendidos con permiso de contacto · {formatCount(report.contactable_clients ?? 0)}</p>
        <div className="ops-charts">
          <Bars title="Clientes por edad" empty="Sin edades registradas." rows={(report.by_age ?? []).map(row => ({ name: row.name, value: row.clients }))}/>
          <Bars title="Intereses registrados" empty="Sin intereses registrados." rows={(report.by_interest ?? []).map(row => ({ name: row.name, value: row.clients }))}/>
          <Bars title="Servicios con promoción" empty="Sin promociones aplicadas." rows={(report.by_promotion ?? []).map(row => ({ name: row.name, value: row.services }))}/>
        </div>
      </details>}
    </> : <ReportStatus error={error}/>}
  </div>;
}

export function BarbersManagement({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const [barbers, setBarbers] = useState<Barber[] | null>(null);
  const [editing, setEditing] = useState<{ id: string; barber?: Barber } | null>(null);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [range] = useState(() => periodRange('month'));
  const { report, error: reportError } = useReport(range, revision);
  useEffect(() => {
    let current = true;
    setError('');
    getBarbers().then(rows => { if (current) setBarbers(rows); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo cargar el equipo.')); });
    return () => { current = false; };
  }, [revision]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !editing) return;
    const data = new FormData(event.currentTarget);
    setSaveError('');
    setMessage('');
    setBusy(true);
    try {
      await saveBarber(editing.id, String(data.get('name')).trim(), data.has('active'), Number(data.get('percent')));
      setEditing(null);
      setMessage('Barbero guardado.');
      onChanged();
    } catch (error) {
      setSaveError(operationError(error, 'No se pudo guardar. Revisa el nombre y el porcentaje.'));
    } finally {
      setBusy(false);
    }
  }

  return <div className="ops ops-stack">
    <section className="ops-card ops-stack">
      <div className="ops-card-heading"><div><h2>Equipo</h2><p>Actividad acumulada este mes</p></div>
        <button className="ops-button" type="button" disabled={busy} onClick={() => { setSaveError(''); setEditing({ id: crypto.randomUUID() }); }}><Plus size={18}/> Nuevo barbero</button>
      </div>
      {message && <p className="ops-success" role="status">{message}</p>}
      {reportError && <ReportStatus error={reportError}/>}
      {error || !barbers ? <ReportStatus error={error}>Cargando barberos…</ReportStatus> : !barbers.length
        ? <p className="ops-muted">Agrega al equipo para empezar a registrar servicios.</p>
        : <ul className="ops-team">{barbers.map(barber => {
          const totals = report?.by_barber.find(row => row.barber_id === barber.id);
          return <li key={barber.id}>
            <div><strong>{barber.name}</strong><small>{barber.active ? 'Activo' : 'Inactivo'} · {barber.commission_percent}% de comisión</small></div>
            {report && <div><strong>{formatMoney(totals?.revenue ?? 0)}</strong><small>{formatCount(totals?.services ?? 0)} servicios · {formatMoney(totals?.commissions ?? 0)} de comisión</small></div>}
            <button className="ops-button" type="button" disabled={busy} onClick={() => { setSaveError(''); setEditing({ id: barber.id, barber }); }}>Editar<span className="ops-sr"> a {barber.name}</span></button>
          </li>;
        })}</ul>}
    </section>
    {editing && <form className="ops-card ops-stack" key={editing.id} onSubmit={submit}>
      <h2>{editing.barber ? `Editar a ${editing.barber.name}` : 'Nuevo barbero'}</h2>
      <fieldset className="ops-grid" disabled={busy}>
        <label>Nombre<input name="name" defaultValue={editing.barber?.name ?? ''} required maxLength={100}/></label>
        <label>Comisión (%)<input name="percent" type="number" step="0.01" min="0" max="100" defaultValue={editing.barber?.commission_percent ?? ''} required/></label>
        <label className="ops-check"><input type="checkbox" name="active" defaultChecked={editing.barber?.active ?? true}/> Activo para registrar ventas</label>
      </fieldset>
      {saveError && <ReportStatus error={saveError}/>}
      <div className="ops-actions"><button className="admin-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar barbero'}</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancelar</button></div>
    </form>}
  </div>;
}

export function SalesHistory({ owner, revision, onChanged }: { owner: boolean; revision: number; onChanged: () => void }) {
  const [range, setRange] = useState(() => periodRange('month'));
  const [barber, setBarber] = useState('');
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [page, setPage] = useState(0);
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Sale | null>(null);
  const [busy, setBusy] = useState(false);
  const [voidError, setVoidError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let current = true;
    getBarbers().then(rows => { if (current) setBarbers(rows); }).catch(() => {});
    return () => { current = false; };
  }, [revision]);

  useEffect(() => {
    let current = true;
    setSales(null);
    setError('');
    getSales(range, barber, page * 50).then(rows => { if (current) setSales(rows); })
      .catch(error => { if (current) setError(operationError(error, 'No se pudo cargar el historial.')); });
    return () => { current = false; };
  }, [range, barber, page, revision]);

  async function confirmVoid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending || busy) return;
    const reason = String(new FormData(event.currentTarget).get('reason')).trim();
    setBusy(true);
    setVoidError('');
    setMessage('');
    try {
      await voidSale(pending.id, reason);
      setPending(null);
      setMessage('Venta anulada. El historial conserva la fecha y el motivo.');
      onChanged();
    } catch (error) {
      setVoidError(operationError(error, 'No se pudo anular la venta. Verifica el motivo.'));
    } finally {
      setBusy(false);
    }
  }

  return <div className="ops ops-stack">
    <div className="ops-card ops-stack"><DateFilter range={range} onChange={value => { setRange(value); setPage(0); }}/>
      <label className="ops-field">Barbero<select value={barber} onChange={event => { setBarber(event.target.value); setPage(0); }}>
        <option value="">Todos los barberos</option>{barbers.map(barber => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
      </select></label>
    </div>
    {message && <p className="ops-success" role="status">{message}</p>}
    {pending && <form className="ops-card ops-stack" key={pending.id} onSubmit={confirmVoid}>
      <h2>Anular {pending.service_name} · {formatMoney(pending.amount)}</h2>
      <p>La venta se excluirá de ingresos, comisiones y visitas validadas.</p>
      <label className="ops-field">Motivo de anulación<input name="reason" required minLength={3} maxLength={240} disabled={busy}/></label>
      {voidError && <ReportStatus error={voidError}/>}
      <div className="ops-actions"><button type="submit" className="ops-button ops-danger" disabled={busy}>{busy ? 'Anulando…' : 'Confirmar anulación'}</button>
        <button type="button" className="ops-button" disabled={busy} onClick={() => setPending(null)}>Cancelar</button></div>
    </form>}
    <section className="ops-card ops-stack"><h2>Ventas del período</h2>
      {!sales ? <ReportStatus error={error}/> : !sales.length ? <p className="ops-muted">No hay ventas para estos filtros.</p>
        : <div className="ops-table-wrap" tabIndex={0} aria-label="Tabla de ventas"><table>
          <thead><tr><th scope="col">Fecha</th><th scope="col">Servicio / cliente</th><th scope="col">Barbero</th>
            <th scope="col">Importe / pago</th><th scope="col">Canal</th>{owner && <th scope="col">Comisión</th>}<th scope="col">Estado</th></tr></thead>
          <tbody>{sales.map(sale => <tr key={sale.id}>
            <td>{formatSaleDate(sale.created_at)}</td>
            <td><strong>{sale.service_name}</strong><small>{sale.client_name ?? (sale.client_id ? 'Cliente registrado' : 'Venta anónima')}</small>
              {sale.promotion_title && <small>{sale.promotion_title}</small>}</td>
            <td>{sale.barber_name}</td><td><strong>{formatMoney(sale.amount)}</strong><small>{payments[sale.payment_method]}</small></td>
            <td>{channels[sale.channel]}{sale.gold_eligible && <small>Cliente de Oro</small>}</td>
            {owner && <td>{formatMoney(sale.commission_amount ?? 0)}<small>{sale.commission_percent}%</small></td>}
            <td>{sale.voided_at ? <><strong>Anulada</strong><small>{formatSaleDate(sale.voided_at)} · {sale.void_reason}</small></>
              : owner ? <button className="ops-button ops-danger" type="button" disabled={busy}
                onClick={() => { setVoidError(''); setPending(sale); }}>Anular<span className="ops-sr"> {sale.service_name}</span></button> : 'Válida'}</td>
          </tr>)}</tbody>
        </table></div>}
      {(page > 0 || sales?.length === 50) && <div className="ops-actions">
        <button className="ops-button" type="button" onClick={() => setPage(page - 1)} disabled={page === 0}>Anterior</button>
        <span>Página {page + 1}</span><button className="ops-button" type="button" onClick={() => setPage(page + 1)} disabled={sales?.length !== 50}>Siguiente</button>
      </div>}
    </section>
  </div>;
}

export function Commissions({ revision }: { revision: number }) {
  const [range, setRange] = useState(() => periodRange('month'));
  const { report, error } = useReport(range, revision);
  return <div className="ops ops-stack">
    <div className="ops-card ops-stack"><DateFilter range={range} onChange={setRange}/>
      <p className="ops-muted">Cada venta conserva el porcentaje aplicado al registrarla.</p></div>
    {report ? <>
      <dl className="ops-metrics">
        <Metric label="Comisiones del período" value={formatMoney(report.commissions ?? 0)}/>
        <Metric label="Ingresos después de comisiones" value={formatMoney(report.after_commission ?? 0)}/>
      </dl>
      <section className="ops-card ops-stack"><h2>Comisiones por barbero</h2>
        {report.by_barber.length ? <ul className="ops-team">{report.by_barber.map(barber => <li key={barber.barber_id}>
          <div><strong>{barber.name}</strong><small>{barber.services} servicios · {formatMoney(barber.revenue)} cobrados</small></div>
          <strong>{formatMoney(barber.commissions ?? 0)}</strong>
        </li>)}</ul> : <p className="ops-muted">No hay comisiones para este período.</p>}
      </section>
    </> : <ReportStatus error={error}/>}
  </div>;
}
