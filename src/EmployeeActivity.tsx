import { useEffect, useState } from 'react';
import { DateFilter, Metric } from './PanelFilters';
import { formatCount, formatMoney, formatSaleDate, operationError, payments, periodRange } from './operations';
import type { Payment } from './operations';
import { panelRpc } from './panelAccess';
import './operations.css';

const commissionStatus = {
  pending: 'Pendiente', paid: 'Pagada', voided: 'Anulada', voided_paid: 'Pagada · servicio anulado', no_commission: 'Sin comisión',
};

type BarberActivity = {
  name: string;
  services: number; generated: number; pending: number; paid: number;
  line_count: number; payment_count: number;
  lines: { id: string; created_at: string; time_recorded?: boolean; service_name: string; commission: number; status: keyof typeof commissionStatus }[];
  payments: { id: string; paid_at: string; amount: number }[];
};
type CheckoutActivity = {
  visits: number; services: number; collected: number;
  payments: { payment_method: Payment; visits: number; amount: number }[];
};
type Activity = { barber: true; data: BarberActivity } | { barber: false; data: CheckoutActivity };

function BarberSummary({ data }: { data: BarberActivity }) {
  return <>
    <section className="ops-card ops-stack"><h2>{data.name}</h2>
      <dl className="ops-metrics">
        <Metric label="Servicios realizados" value={formatCount(data.services)}/>
        <Metric label="Comisiones generadas" value={formatMoney(data.generated)}/>
        <Metric label="Comisiones pendientes" value={formatMoney(data.pending)}/>
        <Metric label="Pagos recibidos en el período" value={formatMoney(data.paid)}/>
      </dl>
    </section>
    <section className="ops-card ops-stack"><h2>Comisiones por servicio</h2>
      {data.line_count > data.lines.length && <p>Se muestran los últimos {data.lines.length} de {formatCount(data.line_count)} servicios. Acota las fechas para consultar más.</p>}
      {!data.lines.length ? <p>No hay servicios en este período.</p> : <div className="ops-table-wrap" tabIndex={0} aria-label="Detalle de comisiones">
        <table><thead><tr><th scope="col">Fecha</th><th scope="col">Servicio</th><th scope="col">Comisión</th><th scope="col">Estado</th></tr></thead>
          <tbody>{data.lines.map(line => <tr key={line.id}><td>{formatSaleDate(line.created_at,line.time_recorded)}</td><td>{line.service_name}</td>
            <td>{formatMoney(line.commission)}</td><td>{commissionStatus[line.status]}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>
    <section className="ops-card ops-stack"><h2>Liquidaciones recibidas</h2>
      {data.payment_count > data.payments.length && <p>Se muestran los últimos {data.payments.length} de {formatCount(data.payment_count)} pagos.</p>}
      {!data.payments.length ? <p>No hay pagos en este período.</p> : <div className="ops-table-wrap" tabIndex={0} aria-label="Detalle de liquidaciones">
        <table><thead><tr><th scope="col">Fecha de pago</th><th scope="col">Importe</th></tr></thead>
          <tbody>{data.payments.map(payment => <tr key={payment.id}><td>{formatSaleDate(payment.paid_at)}</td><td>{formatMoney(payment.amount)}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>
  </>;
}

function CheckoutSummary({ data }: { data: CheckoutActivity }) {
  return <>
    <section className="ops-card ops-stack"><h2>Mis registros</h2>
      <dl className="ops-metrics">
        <Metric label="Atenciones registradas" value={formatCount(data.visits)}/>
        <Metric label="Servicios registrados" value={formatCount(data.services)}/>
        <Metric label="Total cobrado" value={formatMoney(data.collected)}/>
      </dl>
    </section>
    <section className="ops-card ops-stack"><h2>Cobros por método de pago</h2>
      {!data.payments.length ? <p>No registraste cobros en este período.</p> : <div className="ops-table-wrap" tabIndex={0} aria-label="Detalle de cobros">
        <table><thead><tr><th scope="col">Método</th><th scope="col">Atenciones</th><th scope="col">Importe</th></tr></thead>
          <tbody>{data.payments.map(payment => <tr key={payment.payment_method}><td>{payments[payment.payment_method]}</td>
            <td>{formatCount(payment.visits)}</td><td>{formatMoney(payment.amount)}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>
  </>;
}

export function EmployeeActivity({ barber = false, revision }: { barber?: boolean; revision: number }) {
  const [range, setRange] = useState(() => periodRange('month'));
  const [result, setResult] = useState<Activity | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const args = { p_from: range.from, p_to: range.to };
    setResult(null);
    setError('');
    const request: Promise<Activity> = barber
      ? panelRpc<BarberActivity>('get_my_barber_activity', args).then(data => ({ barber: true, data }))
      : panelRpc<CheckoutActivity>('get_my_checkout_activity', args).then(data => ({ barber: false, data }));
    request.then(value => { if (active) setResult(value); })
      .catch(error => { if (active) setError(operationError(error, 'No se pudo consultar tu actividad.', 'panel-equipo.sql')); });
    return () => { active = false; };
  }, [barber, range, revision, attempt]);

  return <div className="ops ops-stack">
    <section className="ops-card ops-stack"><h2>Período</h2><DateFilter range={range} onChange={setRange}/></section>
    {error && <div className="ops-card ops-stack"><p className="ops-error" role="alert">{error}</p>
      <div><button className="ops-button" type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></div></div>}
    {result ? result.barber ? <BarberSummary data={result.data}/> : <CheckoutSummary data={result.data}/>
      : !error && <p role="status">Consultando tu actividad…</p>}
  </div>;
}
