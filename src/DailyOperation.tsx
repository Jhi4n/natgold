import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, RefreshCw } from 'lucide-react';
import { panelRpc } from './panelAccess';
import { formatCount, formatMoney, formatSaleDate, operationError, payments, periodRange } from './operations';
import type { Payment } from './operations';
import './operations.css';
import './daily-operation.css';

export type DailyOperationReport = {
  day: string; revenue: number; commissions: number; after_commissions: number;
  services: number; visits: number; identified_clients: number; unassigned_services: number;
  paid_to_team: number; pending_commissions: number;pending_team_balance?:number;unallocated_tips?:number;
  by_barber: { id: string | null; name: string; services: number; revenue: number; commissions: number }[];
  by_payment: { payment_method: Payment; visits: number; amount: number }[];
  recent_orders: { id: string; created_at: string; time_recorded?: boolean; client_name: string | null; services: string; payment_method: Payment; amount: number }[];
};

export function DailyOperation({ revision }: { revision: number }) {
  const today = periodRange('today').to;
  const [day, setDay] = useState(today);
  const [data, setData] = useState<DailyOperationReport | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null); setError('');
    panelRpc<DailyOperationReport>('get_daily_operation', { p_day: day })
      .then(value => { if (active) setData(value); })
      .catch(error => { if (active) setError(operationError(error, 'No se pudo consultar la operación del día.', 'panel-administracion.sql')); });
    return () => { active = false; };
  }, [day, revision, attempt]);
  return <div className="ops ops-stack daily-operation">
    <section className="ops-card ops-card-heading">
      <div><h2>Operación del día</h2><p>Rendimiento del local y comisiones de los servicios registrados.</p></div>
      <div className="ops-actions"><label><span className="daily-date-label"><CalendarDays size={16} aria-hidden="true"/>Fecha de operación</span>
        <input type="date" value={day} max={today} required onChange={event => { if (event.target.value) setDay(event.target.value); }}/></label>
        {day!==today && <button className="ops-button" type="button" onClick={() => setDay(today)}>Hoy</button>}
        <button className="ops-button daily-refresh" type="button" aria-label="Actualizar resumen" onClick={() => setAttempt(value => value+1)}><RefreshCw size={17} aria-hidden="true"/></button>
      </div>
    </section>
    {error && <p className="ops-error" role="alert">{error}</p>}
    {!data && !error && <p role="status">Consultando la operación del día…</p>}
    {data && <>
      <dl className="daily-metrics">
        <div className="ops-card"><dt>Ingresos cobrados</dt><dd>{formatMoney(data.revenue)}</dd><small>{formatCount(data.visits)} atenciones · Sin propinas</small></div>
        <div className="ops-card"><dt>Comisiones del día</dt><dd>{formatMoney(data.commissions)}</dd><small>Calculadas al registrar cada servicio</small></div>
        <div className="ops-card daily-remaining"><dt>Restante antes de otros gastos</dt><dd>{formatMoney(data.after_commissions)}</dd><small>Ingresos menos comisiones generadas</small></div>
        <div className="ops-card"><dt>Servicios realizados</dt><dd>{formatCount(data.services)}</dd><small>{formatCount(data.identified_clients)} clientes identificados</small></div>
        <div className="ops-card"><dt>Pagado al equipo</dt><dd>{formatMoney(data.paid_to_team)}</dd><small>Entregas registradas en la fecha seleccionada</small></div>
        <div className="ops-card"><dt>Pendiente de pagar</dt><dd>{formatMoney(data.pending_team_balance??data.pending_commissions)}</dd><small>{data.pending_team_balance!=null?'Comisiones y propinas pendientes acumuladas':'Comisiones pendientes acumuladas a la fecha actual'}</small></div>
      </dl>
      <div className="daily-actions"><a className="admin-primary" href="#registrar">Registrar servicio<ArrowRight size={17} aria-hidden="true"/></a>
        <a className="ops-button" href="#clientes">Consultar clientes</a><a className="ops-button" href="#comisiones">Comisiones y pagos</a></div>
      <p className="daily-note">El restante aún debe cubrir alquiler, insumos, impuestos y otros gastos del negocio. Los pagos al equipo pueden corresponder a servicios de fechas anteriores; las comisiones se descuentan una sola vez al calcular el restante.</p>
      {!!data.unallocated_tips&&<p className="ops-confirm">Hay {formatMoney(data.unallocated_tips)} de propinas históricas sin reparto registrado. Deben revisarse; no se asignan ni se pagan automáticamente.</p>}
      {!!data.unassigned_services && <p>{formatCount(data.unassigned_services)} servicios anteriores no tienen barbero asignado. Se incluyen en los ingresos y conservan sus datos originales.</p>}
      <section className="ops-card ops-stack"><div className="ops-card-heading"><h2>Rendimiento por barbero</h2><a className="ops-button" href="#equipo/barberos">Ver equipo</a></div>
        {data.by_barber.length ? <div className="ops-table-wrap" tabIndex={0} aria-label="Rendimiento diario por barbero"><table className="daily-team-table"><thead><tr>
          <th scope="col">Barbero</th><th scope="col">Servicios</th><th scope="col">Ingresos</th><th scope="col">Comisión generada</th>
        </tr></thead><tbody>{data.by_barber.map(row => <tr key={row.id || 'unassigned'}><td>{row.name}</td><td data-label="Servicios">{formatCount(row.services)}</td>
          <td data-label="Ingresos">{formatMoney(row.revenue)}</td><td data-label="Comisión">{formatMoney(row.commissions)}</td></tr>)}</tbody></table></div>
          : <p>Aún no hay servicios registrados en esta fecha.</p>}
      </section>
      <div className="daily-details">
        <section className="ops-card ops-stack"><div className="ops-card-heading"><h2>Últimos cobros del día</h2><a className="ops-button" href={day===today ? '#ventas/hoy' : '#ventas'}>Ver ventas</a></div>
          {data.recent_orders.length ? <ul className="daily-recent">{data.recent_orders.map(order => <li key={order.id}>
            <div><strong>{order.client_name || 'Cliente sin identificar'}</strong><small>{order.services}</small>
              <small>{formatSaleDate(order.created_at,order.time_recorded)} · {payments[order.payment_method]}</small></div><strong>{formatMoney(order.amount)}</strong>
          </li>)}</ul> : <p>Aún no hay cobros en esta fecha.</p>}
        </section>
        <section className="ops-card ops-stack"><h2>Cobros por método de pago</h2>
          {data.by_payment.length ? <dl className="daily-payments">{data.by_payment.map(row => <div key={row.payment_method}>
            <dt>{payments[row.payment_method]}<small>{formatCount(row.visits)} atenciones</small></dt><dd>{formatMoney(row.amount)}</dd>
          </div>)}</dl> : <p>Aún no hay pagos registrados.</p>}
        </section>
      </div>
    </>}
  </div>;
}
