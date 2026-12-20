import { ArrowLeftRight, Banknote, CheckCircle2, CircleAlert, CreditCard, Minus, Plus, Wallet, X } from 'lucide-react';
import type { CatalogBarber } from './commerce';
import { formatMoney, payments } from './operations';
import type { Payment } from './operations';
import type { CartLine, PosItem } from './quickSaleApi';
import { cartTotals, moneyCents, validAmount } from './quickSaleModel';
import { IncludedList } from './QuickSaleDialogs';
import type { CheckoutIssue } from './quickSaleValidation';
import type {ReactNode} from 'react';

const icons={cash:Banknote,transfer:ArrowLeftRight,card:CreditCard,other:Wallet};
export function QuickSaleCart({ lines,items,barbers,owner,clientName,methods,payment,setPayment,tip,setTip,received,setReceived,reference,setReference,note,setNote,
  busy,locked,canCheckout,canCancel,retry,error,issues,conflicts,tipDistribution,highlightedIssue,onIssue,onBarber,onEdit,onQuantity,onRemove,onMarkExtra,onSubmit,onCancel,onCheck,onCancelAttempt,onDraft,onPending }: {
  lines:CartLine[];items:PosItem[];barbers:CatalogBarber[];owner:boolean;clientName:string;methods:Payment[];payment:Payment;setPayment:(p:Payment)=>void;
  tip:string;setTip:(s:string)=>void;received:string;setReceived:(s:string)=>void;reference:string;setReference:(s:string)=>void;note:string;setNote:(s:string)=>void;
  busy:boolean;locked:boolean;canCheckout:boolean;canCancel:boolean;retry:boolean;error:string;issues:CheckoutIssue[];conflicts:string[];onIssue:(issue:CheckoutIssue)=>void;onBarber:(l:CartLine,id:string)=>void;onEdit:(l:CartLine)=>void;onQuantity:(l:CartLine,n:number)=>void;onRemove:(l:CartLine)=>void;
  onMarkExtra:(l:CartLine)=>void;onSubmit:()=>void;onCancel:()=>void;onCheck:()=>void;onDraft:()=>void;onPending:()=>void;
  tipDistribution?:ReactNode;onCancelAttempt?:()=>void;highlightedIssue?:string|null;
}) {
  const totals=cartTotals(lines,items,barbers);const tipCents=tip===''?0:validAmount(tip)?moneyCents(Number(tip)):0;
  const due=totals.revenue+tipCents;const cash=validAmount(received)?moneyCents(Number(received)):0;const difference=cash-due;
  const commonBarber=lines.length&&lines.every(line=>line.barberId===lines[0].barberId)?barbers.find(b=>b.id===lines[0].barberId):null;
  const hint=issues.find(issue=>issue.id===highlightedIssue);
  const suggestedCash=[5,10,20,50].find(amount=>amount*100>=due);
  return <div className="quick-cart-content"><div className="quick-section-head"><div><h2 id="quick-cart-title" tabIndex={-1}>Resumen de venta</h2><p>{clientName}{commonBarber&&` · ${commonBarber.name}`}</p></div><span className="quick-count">{totals.units} artículos</span></div>
    {!retry&&!busy&&issues.length>0&&<div className="quick-checkout-issues" id="quick-checkout-issues" tabIndex={-1} role="status" aria-live="polite" data-compact={issues.length===1&&issues[0].id==='received'?true:undefined}>
      <div><CircleAlert size={15} aria-hidden="true"/><strong>{issues[0].id==='loading'?'Preparando caja':issues.length===1?'Falta un dato para cobrar':`Revisa ${issues.length} datos antes de cobrar`}</strong></div>
      <ul>{issues.map(issue=><li key={issue.id}><span>{issue.message}</span>{issue.action&&<button type="button" disabled={locked&&issue.action!=='reload'} onClick={()=>onIssue(issue)}>{issue.actionLabel}</button>}</li>)}</ul></div>}
    {lines.length?<ul className="quick-cart-lines">{lines.map(line=>{const item=items.find(i=>i.id===line.serviceId);const barber=barbers.find(b=>b.id===line.barberId);
      const needsBarber=issues.some(issue=>issue.id===`barber:${line.id}`);
      return <li key={line.id} id={`quick-line-${line.id}`} tabIndex={-1} className={conflicts.includes(line.id)||needsBarber?'quick-cart-conflict':''}><div className="quick-cart-item-head"><div><strong>{item?.name??'Artículo no disponible'}</strong>
        {(!commonBarber&&barber||line.asExtra)&&<small>{!commonBarber&&barber?.name}{line.asExtra&&' · Extra adicional'}</small>}</div>
        <div className="quick-cart-controls"><div className="quick-quantity"><button type="button" aria-label={`Disminuir cantidad de ${item?.name??'artículo no disponible'}`} disabled={locked||!item||line.quantity<=1} onClick={()=>onQuantity(line,line.quantity-1)}><Minus size={12}/></button>
          <output aria-label={`Cantidad de ${item?.name??'artículo no disponible'}`}>{line.quantity}</output><button type="button" aria-label={`Aumentar cantidad de ${item?.name??'artículo no disponible'}`} disabled={locked||!item||totals.units>=20} onClick={()=>onQuantity(line,line.quantity+1)}><Plus size={12}/></button></div>
          <button type="button" className="quick-icon-button" aria-label={`Quitar ${item?.name??'artículo'}`} disabled={locked} onClick={()=>onRemove(line)}><X size={13}/></button></div></div>
        {item&&<IncludedList item={item} line={line}/>}
        {needsBarber&&<label className="quick-line-barber">Barbero para {item?.name??'este artículo'}<select id={`quick-barber-${line.id}`} aria-label={`Barbero para ${item?.name??'este artículo'}`} value={barber?.id??''} disabled={locked||!barbers.length} aria-invalid="true" onChange={e=>onBarber(line,e.target.value)}>
          <option value="">Selecciona un barbero</option>{barbers.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select>
          {hint?.id===`barber:${line.id}`&&<small className="quick-field-help" role="status">Elige quién realizó este servicio para calcular su comisión.</small>}</label>}
        {line.note&&<p className="quick-muted">{line.note}</p>}
        {conflicts.includes(line.id)&&<div className="quick-conflict-note"><span>Este artículo ya está incluido en un combo.</span><button type="button" disabled={locked} onClick={()=>onMarkExtra(line)}>Marcar como unidad adicional de pago</button></div>}
        <div className="quick-cart-item-bottom"><button type="button" className="quick-edit-price" disabled={locked||!item} onClick={()=>onEdit(line)}>{formatMoney(Number(line.amount)||0)} c/u · Editar</button>
          <b>{formatMoney(Math.round((Number(line.amount)||0)*100)*line.quantity/100)}</b></div></li>;
    })}</ul>:<div className="quick-cart-empty"><Wallet size={30}/><p>Agrega un servicio o producto para comenzar.</p></div>}
    <dl className="quick-totals"><div><dt>Subtotal servicios</dt><dd>{formatMoney(totals.services/100)}</dd></div><div><dt>Subtotal productos</dt><dd>{formatMoney(totals.products/100)}</dd></div>
      <div><dt>Descuentos aplicados</dt><dd>{formatMoney(totals.discount/100)}</dd></div>
      {owner&&<div><dt>Comisión estimada</dt><dd>{formatMoney(totals.commission/100)}</dd></div>}</dl>
    <label className="quick-inline-label">Propina (USD)<input id="quick-tip" type="number" inputMode="decimal" min="0" max="9999999999.99" step=".01" placeholder="0,00" value={tip} disabled={locked} aria-invalid={issues.some(issue=>issue.id==='tip')||undefined} onChange={e=>setTip(e.target.value)}/></label>
    {tipDistribution}
    <div className="desk-total quick-total"><strong>Total a cobrar</strong><strong>{formatMoney(due/100)}</strong></div>
    <div className="quick-payments" role="group" aria-label="Método de pago">{methods.map(method=>{const Icon=icons[method];return <button type="button" key={method} aria-pressed={payment===method}
      disabled={locked} onClick={()=>setPayment(method)}><Icon size={16}/>{payments[method]}</button>;})}</div>
    {payment==='cash'?<div className="quick-cash"><label className="quick-inline-label">Dinero recibido (USD)<input id="quick-cash-received" type="number" min="0" step=".01" inputMode="decimal" max="9999999999999.99"
      placeholder="Importe entregado" value={received} disabled={locked} aria-invalid={issues.some(issue=>issue.id==='received')||undefined} onChange={e=>setReceived(e.target.value)}/></label>
      {hint?.id==='received'&&<p className="quick-field-help" role="status">Indica cuánto dinero recibiste para calcular el cambio.</p>}
      <div className="quick-cash-shortcuts"><button type="button" disabled={locked||!lines.length} onClick={()=>setReceived(String(due/100))}>Exacto</button>
        {[5,10,20,50].map(amount=><button type="button" key={amount} data-suggested={suggestedCash===amount?true:undefined} title={suggestedCash===amount?'Importe sugerido':undefined} disabled={locked||amount*100<due||!lines.length} onClick={()=>setReceived(String(amount))}>{formatMoney(amount)}</button>)}</div>
      {received!==''&&<div className={difference>=0?'quick-change':'quick-cash-missing'}><span>{difference>=0?'Cambio a devolver':'Faltan'}</span><strong>{formatMoney(Math.abs(difference)/100)}</strong></div>}
    </div>:<label>Referencia de pago (opcional)<input value={reference} maxLength={120} disabled={locked} onChange={e=>setReference(e.target.value)} placeholder="Número de operación"/></label>}
    <details className="quick-note"><summary>Observación de la venta</summary><textarea value={note} maxLength={500} rows={2} disabled={locked} onChange={e=>setNote(e.target.value)} aria-label="Observación de la venta"/></details>
    {error&&<p className="ops-error" role="alert">{error}</p>}
    {error&&!retry&&<button type="button" className="ops-button" disabled={busy} onClick={()=>onIssue({id:'reload-after-error',message:error,action:'reload'})}>Actualizar catálogo</button>}
    {!retry&&!busy&&lines.length>0&&canCheckout&&!error&&<p className="quick-checkout-ready" role="status"><CheckCircle2 size={13} aria-hidden="true"/>Todo listo para cobrar</p>}
    <div className="quick-checkout-actions"><button id="quick-checkout" type="button" className="admin-primary quick-checkout" disabled={busy||locked&&!canCheckout} data-blocked={!canCheckout?true:undefined} aria-describedby={!retry&&issues.length?'quick-checkout-issues':undefined} onClick={onSubmit}>{busy?'Registrando…':retry?'Reintentar registro':'Cobrar y registrar'}<kbd>F9</kbd></button>
      <button type="button" className="ops-button ops-danger" disabled={!canCancel} onClick={onCancel}>Cancelar</button></div>
    {retry&&<button type="button" className="ops-button" disabled={busy} onClick={onCheck}>Consultar confirmación</button>}
    {retry&&onCancelAttempt&&<button type="button" className="ops-button" disabled={busy} onClick={onCancelAttempt}>Resolver intento no confirmado</button>}
    <div className="quick-save-actions"><button type="button" className="ops-button" disabled={locked||!lines.length} onClick={onDraft}>Guardar borrador</button>
      <button type="button" className="ops-button" disabled={locked||!lines.length} onClick={onPending}>Dejar pendiente</button></div>
  </div>;
}
