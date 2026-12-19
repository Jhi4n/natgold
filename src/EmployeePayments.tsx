import {useEffect,useState} from 'react';
import {CommissionLedger} from './CommercialLedger';
import {readPosCatalog} from './quickSaleApi';
import type {CatalogBarber} from './commerce';
import {panelRpc} from './panelAccess';
import {formatMoney,formatSaleDate,operationError,payments} from './operations';
import type {Payment} from './operations';
import {moneyCents,validAmount} from './quickSaleModel';
import {PosDialog} from './QuickSaleDialogs';
type BalanceLine={id:string;source_type:'commission'|'credit';label:string;occurred_at:string;earned:number;original_amount:number;paid:number;balance:number;voided:boolean};
type PaymentEntry={id:string;amount:number;method:Payment;reference:string|null;reason:string|null;paid_at:string;historical?:boolean};
type Statement={balance:number;earned:number;paid:number;total:number;lines:BalanceLine[];payments:PaymentEntry[];adjustments:{id:string;amount:number;kind:string;reason:string;created_at:string}[]};
type PaymentRequest={p_id:string;p_barber:string;p_method:Payment;p_reference:string;p_reason:string;p_allocations:{source_type:string;source_id:string;amount:number}[]};
function readPending(key:string):PaymentRequest|null{try{const p=JSON.parse(localStorage.getItem(key)??'null');return typeof p?.p_id==='string'&&typeof p.p_barber==='string'&&Array.isArray(p.p_allocations)?p:null;}catch{return null;}}
const message=(e:unknown)=>{const text=e&&typeof e==='object'&&'message'in e?String(e.message):'';
  if(text==='Payment exceeds employee balance')return 'El pago supera el saldo disponible. Revisa los importes y las deudas pendientes.';
  if(text==='Payment source changed or belongs to another employee')return 'Una partida cambió o pertenece a otro empleado. Actualiza el estado de cuenta.';
  if(text==='Adjustment exceeds unresolved paid commission')return 'El ajuste supera el importe pendiente de resolver.';
  if(text==='Financial attempt was cancelled')return 'Este intento ya se canceló. Resuélvelo antes de preparar otro pago.';
  return operationError(e,'No se pudo confirmar la operación. Conserva el identificador y consulta el movimiento antes de repetirla.','panel-pagos-avanzados.sql');};
export function EmployeePayments({revision,onChanged,currentUser}:{revision:number;onChanged:()=>void;currentUser:string}){
  const key=`natgold-employee-payment:${currentUser}`;
  const [pending,setPending]=useState(()=>readPending(key));const [barber,setBarber]=useState(pending?.p_barber??'');
  const [enabled,setEnabled]=useState<boolean|null>(null);const [barbers,setBarbers]=useState<CatalogBarber[]>([]);const [data,setData]=useState<Statement|null>(null);
  const [page,setPage]=useState(0);const [onlyPending,setOnlyPending]=useState(true);const [attempt,setAttempt]=useState(0);const [selected,setSelected]=useState<Record<string,string>>({});
  const [method,setMethod]=useState<Payment>('cash');const [reference,setReference]=useState('');const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const [resolvingAttempt,setResolvingAttempt]=useState(false);
  const [adjust,setAdjust]=useState<BalanceLine|null>(null);const [adjustKind,setAdjustKind]=useState('cash_recovery');const [adjustId,setAdjustId]=useState('');
  useEffect(()=>{let current=true;readPosCatalog().then(c=>{if(current){setEnabled(c.checkout_api==='complete_sale');setBarbers(c.barbers);}}).catch(e=>{if(current)setError(message(e));});return()=>{current=false;};},[revision]);
  useEffect(()=>{if(!enabled||!barber)return;let current=true;setData(null);setSelected({});
    panelRpc<Statement>('get_employee_statement',{p_barber:barber,p_page:page,p_limit:50,p_pending:onlyPending}).then(result=>{if(current)setData(result);}).catch(e=>{if(current)setError(message(e));});
    return()=>{current=false;};},[enabled,barber,page,onlyPending,revision,attempt]);
  const total=Object.values(selected).reduce((sum,value)=>sum+(validAmount(value)?moneyCents(Number(value)):0),0);
  function confirmed(p:PaymentEntry){localStorage.removeItem(key);setPending(null);setSelected({});setSuccess(`Pago registrado: ${formatMoney(p.amount)} · ${payments[p.method]}.`);setError('');setAttempt(n=>n+1);onChanged();}
  async function pay(){if(busy)return;const request=pending??{p_id:crypto.randomUUID(),p_barber:barber,p_method:method,p_reference:reference,p_reason:reason,
    p_allocations:(data?.lines??[]).filter(line=>selected[line.id]).map(line=>({source_type:line.source_type,source_id:line.id,amount:Number(selected[line.id])}))};
    if(!pending&&(!request.p_allocations.length||request.p_allocations.some(line=>!Number.isFinite(line.amount)||line.amount<=0)||total>moneyCents(data?.balance??0))){setError('Selecciona importes válidos que no superen el saldo disponible.');return;}
    try{const prior=readPending(key);if(prior&&prior.p_id!==request.p_id){setPending(prior);setBarber(prior.p_barber);setError('Hay un pago pendiente de confirmar en otra pestaña. Resuélvelo primero.');return;}
      localStorage.setItem(key,JSON.stringify(request));}catch{setError('No se puede conservar el identificador del pago en este navegador.');return;}
    setPending(request);setBusy(true);setError('');
    try{confirmed(await panelRpc<PaymentEntry>('record_employee_payment',request));}catch(e){
      if(!pending&&e&&typeof e==='object'&&'code'in e&&String(e.code)){localStorage.removeItem(key);setPending(null);}setError(message(e));
    }finally{setBusy(false);}
  }
  async function consult(){if(!pending||busy)return;setBusy(true);try{const result=await panelRpc<PaymentEntry|null>('find_employee_payment',{p_id:pending.p_id});if(result)confirmed(result);else setError('Ese pago todavía no aparece confirmado. Reintenta con el mismo identificador.');}catch(e){setError(message(e));}finally{setBusy(false);}}
  async function resolveAttempt(){if(!pending||busy)return;setBusy(true);setError('');try{
    const result=await panelRpc<{state:'cancelled'|'confirmed';record?:PaymentEntry}>('cancel_financial_attempt',{p_kind:'payment',p_id:pending.p_id,p_reason:'El administrador cancela el registro de pago no confirmado para revisar la entrega.'});
    if(result.state==='confirmed'&&result.record)confirmed(result.record);
    else if(result.state==='cancelled'){localStorage.removeItem(key);setPending(null);setSelected({});setSuccess('Intento cancelado. Verifica la entrega de dinero antes de registrar otro pago.');setAttempt(n=>n+1);}
    setResolvingAttempt(false);
  }catch(e){setError(message(e));}finally{setBusy(false);}}
  async function resolve(){if(!adjust||busy||reason.trim().length<3)return;setBusy(true);setError('');try{
    await panelRpc('resolve_employee_adjustment',{p_id:adjustId,p_sale:adjust.id,p_kind:adjustKind,p_amount:Math.abs(adjust.balance),p_method:method,p_reference:reference,p_reason:reason});
    setAdjust(null);setSuccess('Ajuste registrado y vinculado al movimiento original.');setAttempt(n=>n+1);onChanged();
  }catch(e){setError(message(e));}finally{setBusy(false);}}
  if(enabled===false)return <CommissionLedger revision={revision} onChanged={onChanged}/>;
  return <div className="ops ops-stack"><section className="ops-card ops-stack"><h2>Estado de cuenta del empleado</h2>
    <label>Empleado<select aria-label="Empleado" value={barber} disabled={busy||!!pending} onChange={e=>{setBarber(e.target.value);setPage(0);setError('');setAdjust(null);}}><option value="">Seleccionar empleado</option>{barbers.map(b=><option key={b.id} value={b.id}>{b.name}{!b.active?' · Inactivo':''}</option>)}</select></label>
    <div className="ops-actions"><label className="ops-check"><input type="checkbox" checked={onlyPending} disabled={busy||!!pending} onChange={e=>{setOnlyPending(e.target.checked);setPage(0);}}/>Solo partidas con saldo</label>
      <button type="button" className="ops-button" disabled={busy} onClick={()=>setAttempt(n=>n+1)}>Actualizar saldos</button></div></section>
    {error&&<p role="alert" className="ops-error">{error}</p>}{success&&<p role="status" className="ops-success">{success}</p>}
    {pending&&<section className="ops-confirm ops-stack"><strong>Pago pendiente de confirmar</strong><p>Identificador: {pending.p_id}. Los reintentos conservan los mismos datos.</p><div className="ops-actions"><button type="button" className="ops-button" disabled={busy} onClick={()=>void consult()}>Consultar confirmación del pago</button><button type="button" className="admin-primary" disabled={busy} onClick={()=>void pay()}>Reintentar el mismo pago</button><button type="button" className="ops-button" disabled={busy} onClick={()=>setResolvingAttempt(true)}>Resolver intento de pago</button></div></section>}
    {resolvingAttempt&&pending&&<PosDialog title="Resolver intento de pago" onClose={()=>{if(!busy)setResolvingAttempt(false);}}><p>Se comprobará el registro. Si ya existe, se mostrará su confirmación; si no existe, se cancelará ese intento.</p><p>Esta acción solo resuelve el registro. Verifica si ya entregaste el dinero antes de preparar otro pago.</p><div className="ops-actions"><button type="button" className="admin-primary" disabled={busy} onClick={()=>void resolveAttempt()}>Comprobar y resolver pago</button><button type="button" className="ops-button" disabled={busy} onClick={()=>setResolvingAttempt(false)}>Conservar intento</button></div></PosDialog>}
    {data&&<><dl className="ops-metrics"><div><dt>Saldo neto pendiente</dt><dd>{formatMoney(data.balance)}</dd></div><div><dt>Abonos aplicados a partidas</dt><dd>{formatMoney(data.paid)}</dd></div></dl>
      {data.balance<0&&<p className="ops-error">El empleado tiene movimientos pagados de ventas anuladas. Registra una devolución recibida o un ajuste autorizado; no se borran los pagos anteriores.</p>}
      <section className="ops-card ops-stack"><h2>Comisiones, propinas y ajustes</h2><div className="ops-table-wrap"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Original</th><th>Pagado</th><th>Saldo</th><th>Aplicación de pago</th></tr></thead><tbody>{data.lines.map(line=><tr key={line.id}><td>{formatSaleDate(line.occurred_at)}</td><td>{line.label}{line.voided?' · Anulado':''}</td><td>{formatMoney(line.original_amount)}</td><td>{formatMoney(line.paid)}</td><td>{formatMoney(line.balance)}</td><td>
        {line.balance>0?<label>Importe a pagar<input type="number" aria-label={`Pagar ${line.label} ${line.id.slice(0,8)}`} min="0" max={line.balance} step=".01" value={selected[line.id]??''} disabled={busy||!!pending} onChange={e=>setSelected(rows=>({...rows,[line.id]:e.target.value}))}/></label>
          :line.balance<0&&line.voided?<button type="button" className="ops-button" disabled={busy||!!pending} onClick={()=>{setAdjust(line);setAdjustId(crypto.randomUUID());setReason('');}}>Resolver saldo</button>:null}</td></tr>)}</tbody></table></div>
        {!data.lines.length&&<p>No hay partidas en esta página.</p>}<div className="ops-actions"><button type="button" className="ops-button" disabled={page===0||busy||!!pending} onClick={()=>setPage(n=>n-1)}>Anterior</button><span>Página {page+1} · {data.total} partidas</span><button type="button" className="ops-button" disabled={(page+1)*50>=data.total||busy||!!pending} onClick={()=>setPage(n=>n+1)}>Siguiente</button></div></section>
      {!pending&&<section className="ops-card ops-stack"><h2>{adjust?'Resolver movimiento anulado':'Registrar pago al empleado'}</h2>
        <div className="ops-grid"><label>Forma de entrega<select aria-label="Forma de entrega" value={method} disabled={busy} onChange={e=>setMethod(e.target.value as Payment)}>{Object.entries(payments).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
          <label>Referencia<input value={reference} maxLength={120} disabled={busy} onChange={e=>setReference(e.target.value)}/></label></div>
        <label>Motivo / observación<input value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
        {adjust?<><p>{adjust.label} · {formatMoney(Math.abs(adjust.balance))}</p><label>Resolución<select value={adjustKind} disabled={busy} onChange={e=>setAdjustKind(e.target.value)}><option value="cash_recovery">El empleado devolvió el dinero</option><option value="waiver">Autorizar conservar el importe</option></select></label><div className="ops-actions"><button type="button" className="admin-primary" disabled={busy||reason.trim().length<3} onClick={()=>void resolve()}>Confirmar resolución</button><button type="button" className="ops-button" disabled={busy} onClick={()=>setAdjust(null)}>Cancelar ajuste</button></div></>
          :<button type="button" className="admin-primary" disabled={busy||total<=0||total>moneyCents(data.balance)||Object.values(selected).some(v=>v!==''&&!validAmount(v))} onClick={()=>void pay()}>Registrar entrega · {formatMoney(total/100)}</button>}
      </section>}
      <section className="ops-card ops-stack"><h2>Últimos pagos</h2>{data.payments.map(p=><p key={p.id}>{formatSaleDate(p.paid_at)} · {formatMoney(p.amount)} · {p.historical?'Medio no registrado':payments[p.method]}{p.reference&&` · ${p.reference}`}</p>)}<h2>Ajustes vinculados</h2>{data.adjustments.map(a=><p key={a.id}>{formatSaleDate(a.created_at)} · {formatMoney(a.amount)} · {a.reason}</p>)}</section>
    </>}{!barber&&<p>Selecciona un empleado para consultar su saldo y preparar un pago.</p>}</div>;
}
