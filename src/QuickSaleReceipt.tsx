import { CheckCircle2, CircleAlert, Plus } from 'lucide-react';
import type { SaleOrder } from './commerce';
import { formatMoney, formatSaleDate, payments } from './operations';
import { moneyCents } from './quickSaleModel';

export function QuickSaleReceipt({ order,disabled,onNewSale,onDetail }: {
  order:SaleOrder;disabled:boolean;onNewSale:()=>void;onDetail:()=>void;
}) {
  const total=moneyCents(order.amount)+moneyCents(order.tip??0);
  const cash=order.payment_method==='cash';
  const voided=!!order.voided_at;const StatusIcon=voided?CircleAlert:CheckCircle2;
  const professionals=[...new Set(order.lines.map(line=>line.barber_name).filter(Boolean))];
  return <section className="quick-receipt" aria-labelledby="quick-receipt-title" data-voided={voided?true:undefined}>
    <div className="quick-receipt-status" role="status"><StatusIcon size={25} aria-hidden="true"/>
      <div><h2 id="quick-receipt-title" tabIndex={-1}>{voided?'Venta anulada':'Venta cobrada'}</h2><p>{voided?'La anulación quedó registrada.':'El cobro quedó registrado.'}</p></div></div>
    <div className="quick-receipt-customer"><strong>{order.client_name??(order.client_id?'Cliente registrado':'Venta ocasional')}</strong>
      <p>{order.lines.length} {order.lines.length===1?'artículo':'artículos'}{professionals.length>0&&` · ${professionals.join(', ')}`}</p></div>
    <dl className="quick-receipt-totals">
      {(order.tip??0)>0&&<><div><dt>Importe de la venta</dt><dd>{formatMoney(order.amount)}</dd></div>
        <div><dt>Propina</dt><dd>{formatMoney(order.tip??0)}</dd></div></>}
      <div className="quick-receipt-total"><dt>{voided?'Importe original':'Total cobrado'}</dt><dd>{formatMoney(total/100)}</dd></div>
      <div><dt>Forma de pago</dt><dd>{payments[order.payment_method]}</dd></div>
      {!voided&&cash&&order.cash_received!=null&&<div><dt>Recibido</dt><dd>{formatMoney(order.cash_received)}</dd></div>}
    </dl>
    {!voided&&cash&&order.cash_change!=null&&<div className="quick-receipt-change"><span>Cambio a entregar</span><strong>{formatMoney(order.cash_change)}</strong></div>}
    {!cash&&order.payment_reference&&<p className="quick-receipt-reference">Referencia: {order.payment_reference}</p>}
    <div className="quick-receipt-actions"><button type="button" className="admin-primary" disabled={disabled} onClick={onNewSale}><Plus size={16} aria-hidden="true"/>Nueva venta <kbd>F1</kbd></button>
      <button type="button" className="ops-button" onClick={onDetail}>Ver detalle</button></div>
    <p className="quick-receipt-hint">También puedes elegir otro artículo para empezar la siguiente venta.</p>
    <p className="quick-receipt-reference">Venta {order.id.slice(0,8).toUpperCase()} · {formatSaleDate(order.created_at,order.time_recorded)}</p>
  </section>;
}
