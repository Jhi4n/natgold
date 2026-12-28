import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { ClientEditor } from './ServiceDesk';
import type { Client, Channel } from './operations';
import { formatMoney, formatSaleDate } from './operations';
import type { CatalogBarber } from './commerce';
import type { Offer } from './content';
import { offerTime } from './content';
import type { CartLine, PosItem, SaleDraft } from './quickSaleApi';
import { configuredPrice, includedComponents, isPackageCombo, moneyCents, resolvedMode, validAmount } from './quickSaleModel';
import { upgradeContents } from './quickSaleSuggestions';
import {readSavedSales} from './quickSaleApi';
import {clientProfileError,readClientProfile} from './clientProfileApi';

export function PosDialog({ title,children,onClose,busy=false,wide=false }: {title:string;children:ReactNode;onClose:()=>void;busy?:boolean;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const element=ref.current;const overflow=document.body.style.overflow;element?.showModal();document.body.style.overflow='hidden';
    return()=>{element?.close();document.body.style.overflow=overflow;};},[]);
  return <dialog className={`ops quick-dialog${wide?' quick-dialog-wide':''}`} ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <div className="quick-section-head"><h2>{title}</h2><button type="button" className="quick-icon-button" disabled={busy} aria-label="Cerrar ventana" onClick={onClose}><X size={20}/></button></div>{children}
  </dialog>;
}
export function QuickCustomerDialog({client,channel,onSaved,onClose,onSkip}:{client?:Client;channel:Channel;onSaved:(client:Client)=>void;onClose:()=>void;onSkip:()=>void}) {
  const [current,setCurrent]=useState<Client|null>(null);const [error,setError]=useState('');const [attempt,setAttempt]=useState(0);const [busy,setBusy]=useState(false);
  useEffect(()=>{if(!client)return;let active=true;readClientProfile(client.id).then(value=>{if(active){setCurrent(value);setError(value?'':'La ficha ya no está disponible. Busca su versión vigente.');}}).catch(e=>{if(active)setError(clientProfileError(e));});return()=>{active=false;};},[client?.id,attempt]);
  return <PosDialog title={client?'Editar cliente de la venta':'Nuevo cliente'} onClose={onClose} busy={busy}>
    {error?<div className="ops-stack"><p role="alert" className="ops-error">{error}</p><button className="ops-button" onClick={()=>setAttempt(n=>n+1)}>Volver a consultar ficha</button></div>:client&&!current?<p role="status">Consultando ficha actual…</p>:
      <ClientEditor compact client={current??undefined} channel={channel} onSaved={onSaved} onCancel={client?onClose:onSkip} onBusyChange={setBusy}/>}</PosDialog>;
}
export function ConfigureItemDialog({ item,existing,barber,owner,offers,upgrade,onSave,onClose }: {
  item:PosItem;existing?:CartLine;barber?:CatalogBarber;owner:boolean;offers:Offer[];onSave:(amount:string,choices:Record<string,string>,note:string,promotionId:string)=>void;onClose:()=>void;
  upgrade?:{source:CartLine;sourceName:string;lines:CartLine[];items:PosItem[];choices?:Record<string,string>};
}) {
  const base=configuredPrice(item,barber);const mode=resolvedMode(item);
  const [amount,setAmount]=useState((!owner||item.combo_tier!=null)&&mode==='fixed'&&base!=null?String(base):existing?.amount??(base==null?'':String(base)));
  const [choices,setChoices]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(existing?.choices??upgrade?.choices??{}).filter(([key,value])=>item.combo_definition?.groups.some(group=>group.key===key&&group.options.some(option=>option.key===value)))));
  const [note,setNote]=useState(existing?.note??upgrade?.source.note??'');
  const [promotion,setPromotion]=useState(existing?.promotionId??'');
  const [error,setError]=useState('');
  const validOffers=offers.filter(o=>item.combo_tier==null&&o.service===item.id && (!o.kind||o.kind==='promotion') && o.price!=null
    &&(base==null||o.price<=base)&&offerTime(o.starts)<=Date.now()&&Date.now()<offerTime(o.ends));
  const offer=validOffers.find(o=>o.id===promotion);
  const applied=offer?.price!=null?String(offer.price):amount;
  const editable=item.combo_tier==null&&(owner||mode!=='fixed');
  const upgradePlan=upgrade?upgradeContents(upgrade.lines,upgrade.items,upgrade.source,item,choices):null;
  const before=upgrade?.lines.reduce((sum,line)=>sum+(validAmount(line.amount)?moneyCents(Number(line.amount))*line.quantity:0),0)??0;
  const increase=upgrade&&validAmount(applied)?(moneyCents(Number(applied))-moneyCents(Number(upgrade.source.amount)))*upgrade.source.quantity-(upgradePlan?.credit??0):null;
  function submit(e:FormEvent){e.preventDefault();
    if(!validAmount(applied)){setError('Ingresa un precio válido con hasta dos decimales.');return;}
    if(!owner&&Number(applied)<=0){setError('Un administrador debe autorizar los artículos gratuitos.');return;}
    if(!owner && mode==='from' && Number(applied)<(item.minimum_price??item.reference_price??0) && Number(applied)!==base){setError('El importe debe cubrir el precio mínimo del servicio o coincidir con la tarifa del profesional.');return;}
    if(!isPackageCombo(item)&&item.combo_definition?.groups.some(g=>!g.options.some(o=>o.key===choices[g.key]))){setError('Selecciona los complementos incluidos.');return;}
    if(promotion&&!offer){setError('La promoción ya no está disponible.');return;}
    onSave(applied,choices,note,promotion);
  }
  return <PosDialog title={item.name} onClose={onClose}><form className="quick-item-configuration" onSubmit={submit}>
    {upgrade&&<div className="quick-upgrade-preview"><strong>Mejora de {upgrade.sourceName}{upgrade.source.quantity>1?` × ${upgrade.source.quantity}`:''}</strong>
      <p>Este combo sustituye el corte seleccionado.</p>
      {upgradePlan?.absorbed.map((part,index)=><p key={index}>{part.quantity} × {part.name}: incluido, se retira su cobro de {formatMoney(part.cents/100)}.</p>)}
      {increase!=null&&<div><span>Subtotal de artículos: <b>{formatMoney((before+increase)/100)}</b></span><span>{increase>0?'+':increase<0?'−':''}{formatMoney(Math.abs(increase)/100)} respecto al carrito</span></div>}
    </div>}
    {item.pos_note && <p className="quick-muted">{item.pos_note}</p>}
    {!owner&&mode==='fixed'&&existing&&Number(existing.amount)!==base&&<p className="quick-muted">Se aplicará la tarifa actual del catálogo al guardar el cambio.</p>}
    <label>Precio aplicado (USD)<input type="number" min={!owner&&mode==='from'?Math.min(base??item.minimum_price??item.reference_price??0,item.minimum_price??item.reference_price??0):0} max="9999999999.99" step=".01" autoFocus={editable&&base==null}
      value={applied} readOnly={!editable||!!offer} required onChange={e=>{setAmount(e.target.value);setError('');}}/></label>
    {base==null && item.reference_price!=null && <div className="quick-reference"><span>{mode==='from'?'Desde':'Referencia del catálogo'}: {formatMoney(item.reference_price)}</span>
      <button type="button" className="ops-button" onClick={()=>setAmount(String(item.reference_price))}>Usar referencia</button></div>}
    {item.combo_definition?.included.length ? <details className="quick-included" open={!upgrade}><summary>Incluido en el precio</summary><ul>{(isPackageCombo(item)?includedComponents(item,choices):item.combo_definition.included).map(i=><li key={i.key}>{i.label}</li>)}</ul></details>:null}
    {!isPackageCombo(item)&&item.combo_definition?.groups.map(group=><fieldset className="quick-choice-group" key={group.key}><legend>{group.label}</legend>
      {group.options.map(option=><label key={option.key}><input type="radio" name={group.key} value={option.key} checked={choices[group.key]===option.key} required
        onChange={()=>{setChoices(v=>({...v,[group.key]:option.key}));setError('');}}/><span>{option.label}</span></label>)}</fieldset>)}
    {validOffers.length>0 && <label>Promoción<select value={promotion} onChange={e=>setPromotion(e.target.value)}><option value="">Sin promoción</option>
      {validOffers.map(o=><option key={o.id} value={o.id}>{o.title} · {formatMoney(o.price??0)}</option>)}</select></label>}
    <label>Observación del artículo (opcional)<input value={note} onChange={e=>setNote(e.target.value)} maxLength={240}/></label>
    {error&&<p className="ops-error" role="alert">{error}</p>}
    <div className="ops-actions"><button type="submit" className="admin-primary">{upgrade?'Aplicar mejora':existing?'Guardar cambios':'Agregar a la venta'}</button><button type="button" className="ops-button" onClick={onClose}>Cancelar</button></div>
  </form></PosDialog>;
}
export function DraftsDialog({ drafts,filter,busy,error,onRestore,onDelete,onClose }: {
  drafts:SaleDraft[];filter:'draft'|'pending';busy:boolean;error:string;onRestore:(d:SaleDraft)=>void;onDelete:(d:SaleDraft)=>void;onClose:()=>void;
}) {
  const [tab,setTab]=useState(filter);const [deleting,setDeleting]=useState<string|null>(null);
  const [query,setQuery]=useState('');const [page,setPage]=useState(0);const [loadedPage,setLoadedPage]=useState(0);const [total,setTotal]=useState(0);const [visible,setVisible]=useState<SaleDraft[]>([]);const [loading,setLoading]=useState(true);const [loadError,setLoadError]=useState('');
  useEffect(()=>{let current=true;setLoading(true);const timer=setTimeout(()=>{readSavedSales(tab,query,page).then(result=>{if(current){setVisible(result.drafts);setTotal(result.total);setLoadedPage(page);setLoadError('');}}).catch(()=>{if(current)setLoadError('No se pudieron cargar las ventas guardadas.');}).finally(()=>{if(current)setLoading(false);});},150);return()=>{current=false;clearTimeout(timer);};},[tab,query,page,drafts]);
  return <PosDialog title="Ventas guardadas" onClose={onClose} busy={busy} wide><div className="quick-draft-tabs">
    <button type="button" className="ops-button" aria-pressed={tab==='pending'} onClick={()=>{setTab('pending');setPage(0);}}>Pendientes</button>
    <button type="button" className="ops-button" aria-pressed={tab==='draft'} onClick={()=>{setTab('draft');setPage(0);}}>Borradores</button></div>
    <label>Buscar venta guardada<input value={query} maxLength={100} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="Cliente, celular o identificador"/></label>
    {loading&&<p role="status">Consultando ventas guardadas…</p>}{loadError&&<p role="alert" className="ops-error">{loadError}</p>}
    {error&&<p className="ops-error" role="alert">{error}</p>}
    {visible.length?<ul className="quick-drafts">{visible.map(d=><li key={d.id}><div><strong>{d.payload.client?(d.payload.client.name??d.payload.client.phone??'Cliente registrado'):'Venta ocasional'}</strong>
      <small>{d.payload.lines.reduce((n,l)=>n+l.quantity,0)} artículos · {formatSaleDate(d.updated_at)}</small>
      <span>{formatMoney(d.payload.lines.reduce((sum,l)=>sum+Math.round(Number(l.amount||0)*100)*l.quantity,0)/100)} estimado</span></div>
      <div className="ops-actions"><button type="button" className="ops-button" disabled={busy||loading} onClick={()=>onRestore(d)}>Recuperar venta</button>
        {deleting===d.id?<><button type="button" className="ops-button ops-danger" disabled={busy} onClick={()=>onDelete(d)}>Confirmar eliminación</button>
          <button type="button" className="ops-button" disabled={busy} onClick={()=>setDeleting(null)}>Conservar</button></>
          :<button type="button" className="ops-button" disabled={busy} onClick={()=>setDeleting(d.id)}>Eliminar borrador</button>}</div>
    </li>)}</ul>:<p className="quick-empty">{tab==='pending'?'No tienes ventas pendientes.':'No tienes borradores guardados.'}</p>}
    <div className="ops-actions"><button type="button" className="ops-button" disabled={page===0||loading} onClick={()=>setPage(n=>n-1)}>Anterior</button><span>Página {loadedPage+1} · {total} ventas</span><button type="button" className="ops-button" disabled={(page+1)*25>=total||loading} onClick={()=>setPage(n=>n+1)}>Siguiente</button></div>
    <p className="quick-muted">Estas ventas todavía no generan ingresos ni comisiones.</p>
  </PosDialog>;
}

export function IncludedList({ item,line }: {item:PosItem;line:CartLine}) {
  const included=includedComponents(item,line.choices);
  const fixed=included.filter(part=>!part.group_label);
  return included.length?<ul className="quick-cart-included">{included.filter(part=>part.group_label).map(i=><li key={i.key}>{i.group_label}: {i.label}<span>Incluido</span></li>)}
    {fixed.length>0&&<li className="quick-cart-fixed-inclusions">{fixed.map(part=>part.label).join(' · ')}<span>Incluidos</span></li>}</ul>:null;
}
