import { CircleAlert, Plus,Printer } from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {printSaleReceipt} from './printSaleReceipt';
import type { SaleOrder } from './commerce';
import { formatMoney, formatSaleDate, payments } from './operations';
import { moneyCents } from './quickSaleModel';

export function QuickSaleReceipt({ order,disabled,onNewSale,onDetail,autoClose=false,onDismiss }: {
  order:SaleOrder;disabled:boolean;onNewSale:()=>void;onDetail:()=>void;autoClose?:boolean;onDismiss?:()=>void;
}) {
  const total=moneyCents(order.amount)+moneyCents(order.tip??0);
  const ref=useRef<HTMLElement>(null);const [printError,setPrintError]=useState('');
  const [remaining,setRemaining]=useState(3000);const [hovered,setHovered]=useState(false);const [focused,setFocused]=useState(false);const [pinned,setPinned]=useState(false);
  const cash=order.payment_method==='cash';
  const voided=!!order.voided_at;
  const professionals=[...new Set(order.lines.map(line=>line.barber_name).filter(Boolean))];
  const client=order.client_name??(order.client_id?'Cliente registrado':'Venta ocasional');
  useEffect(()=>{if(!autoClose||hovered||focused||pinned||voided||disabled)return;let previous=Date.now();
    const timer=window.setInterval(()=>{const now=Date.now();if(document.visibilityState==='visible')setRemaining(value=>Math.max(0,value-(now-previous)));previous=now;},50);return()=>clearInterval(timer);
  },[autoClose,hovered,focused,pinned,voided,disabled]);
  useEffect(()=>{if(autoClose&&!pinned&&!voided&&remaining===0)onDismiss?.();},[remaining,autoClose,pinned,voided,onDismiss]);
  return <section ref={ref} className="quick-receipt" aria-label={voided?'Venta anulada':'Venta cobrada'} data-voided={voided?true:undefined}
    onPointerEnter={()=>setHovered(true)} onPointerLeave={()=>setHovered(false)}
    onFocusCapture={event=>setFocused(!!(event.target as HTMLElement).closest('button'))}
    onBlurCapture={event=>setFocused(!!event.relatedTarget&&ref.current?.contains(event.relatedTarget as Node)===true&&!!(event.relatedTarget as HTMLElement).closest('button'))}>
    <div className="quick-section-head quick-receipt-header"><div><h2>Resumen de venta</h2><p>{client}</p></div>
      <span className="quick-receipt-badge">#{order.id.slice(0,8).toUpperCase()} · {voided?'Anulada':'Registrada'}</span></div>
    <div className="quick-receipt-status" role="status">
      {voided?<CircleAlert size={42} aria-hidden="true"/>:<div className="quick-success-orbit" aria-hidden="true">
        <span/><span/><span/><span/>
        <svg viewBox="0 0 80 80"><circle className="quick-success-track" cx="40" cy="40" r="28"/>
          <circle className="quick-success-ring" cx="40" cy="40" r="28"/><path className="quick-success-tick" d="M27 40l9 9 18-20"/></svg></div>}
      <h3 id="quick-receipt-title" tabIndex={-1}>{voided?'Venta anulada':<>¡Venta registrada <strong>con éxito!</strong></>}</h3>
      <p>{voided?'La anulación quedó registrada.':`Venta #${order.id.slice(0,8).toUpperCase()} · ${client}`}</p></div>
    <dl className="quick-receipt-totals">
      {(order.tip??0)>0&&<><div><dt>Importe de la venta</dt><dd>{formatMoney(order.amount)}</dd></div>
        <div><dt>Propina</dt><dd>{formatMoney(order.tip??0)}</dd></div></>}
      <div className="quick-receipt-total"><dt>{voided?'Importe original':'Total cobrado'}</dt><dd>{formatMoney(total/100)}</dd></div>
      <div><dt>Forma de pago</dt><dd>{payments[order.payment_method]}</dd></div>
      {!voided&&cash&&order.cash_received!=null&&<div><dt>Recibido</dt><dd>{formatMoney(order.cash_received)}</dd></div>}
      {professionals.length>0&&<div><dt>Atendió / Barbero</dt><dd>{professionals.join(', ')}</dd></div>}
    </dl>
    <ul className="quick-receipt-print-items">{order.lines.map(line=><li key={line.id}><span>{line.service_name}{line.as_extra?' · Extra adicional':''}{line.combo_details?.included.map(part=><small key={part.key} style={{display:'block'}}>{part.group_label?`${part.group_label}: `:''}{part.label} · Incluido</small>)}</span><strong>{formatMoney(line.amount)}</strong></li>)}</ul>
    {!voided&&cash&&order.cash_change!=null&&<div className="quick-receipt-change"><span>Cambio a entregar</span><strong>{formatMoney(order.cash_change)}</strong></div>}
    {!cash&&order.payment_reference&&<p className="quick-receipt-reference">Referencia: {order.payment_reference}</p>}
    <div className="quick-receipt-actions"><button type="button" className="admin-primary" disabled={disabled} onClick={onNewSale}><Plus size={16} aria-hidden="true"/>Nueva venta <kbd>F1</kbd></button>
      {!voided&&<button type="button" data-print-receipt className="ops-button" onClick={()=>{setPrintError('');if(ref.current)printSaleReceipt(ref.current,setPrintError);}}><Printer size={14} aria-hidden="true"/>Imprimir ticket <kbd>F7</kbd></button>}
      <button type="button" className="ops-button" onClick={onDetail}>Ver detalle</button></div>
    {printError&&<p className="ops-error quick-receipt-print-error" role="alert">{printError}</p>}
    {autoClose&&!voided&&!pinned&&<div className="quick-receipt-countdown"><div><span>{hovered||focused?'Cierre en pausa':`Nueva venta en ${Math.ceil(remaining/1000)} s`}</span><button type="button" className="quick-edit-price" onClick={()=>setPinned(true)}>Conservar recibo</button></div>
      <div role="progressbar" aria-label="Cierre automático del recibo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(remaining/30)}><span style={{width:`${remaining/30}%`}}/></div></div>}
    <p className="quick-receipt-hint">También puedes elegir otro artículo para empezar la siguiente venta.</p>
    <p className="quick-receipt-reference">Venta {order.id.slice(0,8).toUpperCase()} · {formatSaleDate(order.created_at,order.time_recorded)}</p>
  </section>;
}
