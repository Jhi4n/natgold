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

function BarberSummary({ data,financial=true }: { data: BarberActivity;financial?:boolean }) {
  return <>
    <section className="ops-card ops-stack"><h2>{data.name}</h2>
      <dl className="ops-metrics">
        <Metric label="Servicios realizados" value={formatCount(data.services)}/>
        <Metric label="Comisiones generadas" value={formatMoney(data.generated)}/>
        {financial&&<><Metric label="Comisiones pendientes" value={formatMoney(data.pending)}/>
        <Metric label="Pagos recibidos en el período" value={formatMoney(data.paid)}/></>}
      </dl>
    </section>
    <section className="ops-card ops-stack"><h2>Comisiones por servicio</h2>
      {data.line_count > data.lines.length && <p>Se muestran los últimos {data.lines.length} de {formatCount(data.line_count)} servicios. Acota las fechas para consultar más.</p>}
      {!data.lines.length ? <p>No hay servicios en este período.</p> : <div className="ops-table-wrap" tabIndex={0} aria-label="Detalle de comisiones">
        <table><thead><tr><th scope="col">Fecha</th><th scope="col">Servicio</th><th scope="col">Comisión</th>{financial&&<th scope="col">Estado</th>}</tr></thead>
          <tbody>{data.lines.map(line => <tr key={line.id}><td>{formatSaleDate(line.created_at,line.time_recorded)}</td><td>{line.service_name}</td>
            <td>{formatMoney(line.commission)}</td>{financial&&<td>{commissionStatus[line.status]}</td>}</tr>)}</tbody>
        </table>
      </div>}
    </section>
    {financial&&<section className="ops-card ops-stack"><h2>Liquidaciones recibidas</h2>
      {data.payment_count > data.payments.length && <p>Se muestran los últimos {data.payments.length} de {formatCount(data.payment_count)} pagos.</p>}
      {!data.payments.length ? <p>No hay pagos en este período.</p> : <div className="ops-table-wrap" tabIndex={0} aria-label="Detalle de liquidaciones">
        <table><thead><tr><th scope="col">Fecha de pago</th><th scope="col">Importe</th></tr></thead>
          <tbody>{data.payments.map(payment => <tr key={payment.id}><td>{formatSaleDate(payment.paid_at)}</td><td>{formatMoney(payment.amount)}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>}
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
  const [account,setAccount]=useState<{balance:number;total:number;lines:{id:string;label:string;balance:number;paid:number;original_amount:number;voided:boolean;occurred_at:string}[];payments:{id:string;amount:number;method:Payment;paid_at:string;historical?:boolean}[]}|null>(null);
  const [accountPage,setAccountPage]=useState(0);
  const [accountMode,setAccountMode]=useState<'unknown'|'legacy'|'advanced'>('unknown');const [accountError,setAccountError]=useState('');
  useEffect(()=>{if(!barber)return;let current=true;panelRpc<typeof account>('get_my_employee_statement',{p_page:accountPage,p_limit:50}).then(value=>{if(current){setAccount(value);setAccountMode(value?'advanced':'legacy');setAccountError('');}}).catch(e=>{if(!current)return;if(e&&typeof e==='object'&&'code'in e&&['PGRST202','42883'].includes(String(e.code))){setAccountMode('legacy');setAccount(null);}else setAccountError('No se pudo actualizar tu estado de cuenta. Vuelve a consultar antes de dar un saldo por definitivo.');});return()=>{current=false;};},[barber,revision,accountPage]);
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
    <section className="ops-card ops-stack"><h2>{account?'Período de servicios':'Período'}</h2><DateFilter range={range} onChange={setRange}/></section>
    {error && <div className="ops-card ops-stack"><p className="ops-error" role="alert">{error}</p>
      <div><button className="ops-button" type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></div></div>}
    {accountError&&<p className="ops-error" role="alert">{accountError}</p>}
    {account?<>{result?.barber&&<BarberSummary data={result.data} financial={false}/>}<section className="ops-card ops-stack"><h2>Mi saldo: comisiones y propinas</h2><strong>{formatMoney(account.balance)}</strong><p>Saldo acumulado después de pagos y ajustes registrados.</p>
      <div className="ops-table-wrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Importe original</th><th>Abonado</th><th>Saldo de partida</th></tr></thead><tbody>{account.lines.map(line=><tr key={line.id}><td>{formatSaleDate(line.occurred_at)}</td><td>{line.label}{line.voided?' (Anulado)':''}</td><td>{formatMoney(line.original_amount)}</td><td>{formatMoney(line.paid)}</td><td>{formatMoney(line.balance)}</td></tr>)}</tbody></table></div>
      <div className="ops-actions"><button type="button" className="ops-button" disabled={!accountPage} onClick={()=>setAccountPage(n=>n-1)}>Anterior</button><span>Página {accountPage+1} · {account.total} partidas</span><button type="button" className="ops-button" disabled={(accountPage+1)*50>=account.total} onClick={()=>setAccountPage(n=>n+1)}>Siguiente</button></div></section>
      <section className="ops-card ops-stack"><h2>Últimos pagos recibidos</h2>{account.payments.map(p=><p key={p.id}>{formatSaleDate(p.paid_at)} · {formatMoney(p.amount)} · {p.historical?'Medio no registrado':payments[p.method]}</p>)}</section></>
      :result ? result.barber ? <><BarberSummary data={result.data} financial={accountMode==='legacy'}/>{accountMode==='unknown'&&!accountError&&<p role="status">Consultando estado de cuenta…</p>}</> : <CheckoutSummary data={result.data}/>
      : !error && <p role="status">Consultando tu actividad…</p>}
  </div>;
}
