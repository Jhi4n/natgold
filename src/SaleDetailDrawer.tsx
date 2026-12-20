import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { voidSaleOrder } from './commerce';
import type { SaleOrder } from './commerce';
import { channels, formatMoney, formatSaleDate, operationError, payments } from './operations';

export function SaleDetailDrawer({ order, canVoid, onClose, onChanged,onUpdated }: {
  order: SaleOrder; canVoid: boolean; onClose: () => void; onChanged: () => void;onUpdated?:(order:SaleOrder)=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [detail,setDetail] = useState(order);
  const [voiding,setVoiding] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  useEffect(() => {
    const element = dialog.current;
    const previousOverflow = document.body.style.overflow;
    element?.showModal(); document.body.style.overflow = 'hidden';
    return () => { element?.close(); document.body.style.overflow = previousOverflow; };
  },[]);
  async function cancelSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const reason = String(new FormData(event.currentTarget).get('reason')).trim();
    saving.current = true; setBusy(true); setError('');
    try {
      const updated=await voidSaleOrder(detail.id,reason);setDetail(updated);onUpdated?.(updated);setVoiding(false);
      setMessage('Venta anulada. Los indicadores y las comisiones se han actualizado.'); onChanged();
    } catch (e) { setError(operationError(e,'No se pudo anular la venta. Revisa el motivo y el estado de la operación.','panel-ventas.sql')); }
    finally { saving.current = false; setBusy(false); }
  }
  return <dialog className="sales-drawer ops" ref={dialog} aria-labelledby="sale-detail-title"
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <div className="sales-card-head"><h2 id="sale-detail-title">Detalle de venta</h2><button type="button" className="ops-button" aria-label="Cerrar detalle" disabled={busy} onClick={onClose}><X size={20}/></button></div>
    <p className="sales-muted">{formatSaleDate(detail.created_at,detail.time_recorded)}{detail.time_recorded !== false && ' · Hora de Ecuador'}</p>
    <strong className="sales-drawer-client">{detail.client_name ?? 'Cliente ocasional'}</strong>
    {detail.client_id && <a className="sales-inline-link" href="#clientes" onClick={onClose}>Consultar ficha del cliente</a>}
    <ul className="sales-drawer-lines">{detail.lines.map(line => <li key={line.id}>
      <div><strong>{line.service_name}</strong><small>{line.item_kind === 'product' ? 'Producto' : 'Servicio'} · {line.barber_name ?? 'Sin barbero registrado'}</small>
        {line.combo_details?.included.map(part=><small key={part.key}>{part.group_label?`${part.group_label}: `:''}{part.label} · Incluido</small>)}
        {line.as_extra&&<small>Unidad adicional de pago</small>}{line.item_note&&<small>{line.item_note}</small>}
        {line.promotion_title && <small>{line.promotion_title}</small>}
        {line.commission_amount != null && <small>Comisión aplicada: {formatMoney(line.commission_amount)} ({line.commission_percent}%)</small>}</div><b>{formatMoney(line.amount)}</b>
    </li>)}</ul>
    <dl className="sales-financial"><div><dt>Subtotal</dt><dd>{formatMoney(detail.subtotal)}</dd></div>
      <div><dt>Descuentos</dt><dd>−{formatMoney(detail.discount)}</dd></div>
      <div className="sales-financial-total"><dt>Total de venta</dt><dd>{formatMoney(detail.amount)}</dd></div>
      <div><dt>Propinas</dt><dd>{detail.tip == null ? 'Sin registrar' : formatMoney(detail.tip)}</dd></div>
      <div><dt>Total cobrado{detail.tip == null ? ' conocido' : ''}</dt><dd>{formatMoney(detail.amount+(detail.tip ?? 0))}</dd></div>
      {detail.commission_amount != null && <div><dt>Comisiones</dt><dd>{formatMoney(detail.commission_amount)}</dd></div>}
      <div><dt>Método de pago</dt><dd>{payments[detail.payment_method]}</dd></div><div><dt>Canal de llegada</dt><dd>{channels[detail.channel]}</dd></div>
      {detail.cash_received!=null&&<div><dt>Efectivo recibido</dt><dd>{formatMoney(detail.cash_received)}</dd></div>}
      {detail.cash_change!=null&&<div><dt>Cambio entregado</dt><dd>{formatMoney(detail.cash_change)}</dd></div>}
      {detail.payment_reference&&<div><dt>Referencia de pago</dt><dd>{detail.payment_reference}</dd></div>}
    </dl>
    {detail.checkout_note&&<p className="sales-muted">{detail.checkout_note}</p>}
    <small className="sales-muted">Identificador: {detail.id}</small>
    {detail.voided_at && <p className="ops-error">Anulada el {formatSaleDate(detail.voided_at)}. {detail.void_reason}</p>}
    {message && <p className="ops-success" role="status">{message}</p>}
    {error && <p className="ops-error" role="alert">{error}</p>}
    {canVoid && !detail.voided_at && (voiding ? <form className="ops-stack" onSubmit={cancelSale}>
      <p>Se anularán todos los conceptos de esta venta. El motivo quedará en el historial.</p>
      <label>Motivo de anulación<input name="reason" required minLength={3} maxLength={240} disabled={busy}/></label>
      <div className="ops-actions"><button className="ops-button ops-danger" type="submit" disabled={busy}>{busy ? 'Anulando…' : 'Confirmar anulación'}</button>
        <button className="ops-button" type="button" disabled={busy} onClick={() => setVoiding(false)}>Cancelar</button></div>
    </form> : <button className="ops-button ops-danger" type="button" onClick={() => setVoiding(true)}>Anular venta</button>)}
  </dialog>;
}
