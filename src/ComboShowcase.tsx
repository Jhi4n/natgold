import {useEffect,useRef,useState} from 'react';
import {Check,Crown,Plus} from 'lucide-react';
import type {CatalogBarber} from './commerce';
import type {CartLine,PosItem} from './quickSaleApi';
import {configuredPrice,includedComponents,isPackageCombo,resolvedMode} from './quickSaleModel';
import {formatMoney} from './operations';
import {catalogPhoto,catalogPrice} from './posCatalogPresentation';
import {CatalogItemIcon} from './QuickCatalogCards';

function ComboCard({item,barber,disabled,editing,onAdd,onConfigure}:{item:PosItem;barber?:CatalogBarber;disabled:boolean;editing?:CartLine;
  onAdd:(item:PosItem,price:string,choices:Record<string,string>,editing?:CartLine)=>void;onConfigure:(item:PosItem)=>void}) {
  const [choices,setChoices]=useState<Record<string,string>>(editing?.choices??{});const [attempted,setAttempted]=useState(false);const ref=useRef<HTMLElement>(null);
  const [expanded,setExpanded]=useState(!!editing);
  const definition=item.combo_definition;const price=configuredPrice(item,barber);const closed=item.combo_tier!=null&&resolvedMode(item)==='fixed'&&price!=null;
  const packaged=isPackageCombo(item);
  const missing=definition?.groups.filter(group=>!group.options.some(option=>option.key===choices[group.key]))??[];
  useEffect(()=>{if(editing)ref.current?.querySelector<HTMLElement>('[data-missing=true] input')?.focus();},[editing?.id]);
  function add(){if(disabled)return;if(!closed){onConfigure(item);return;}
    if(!packaged&&missing.length){setExpanded(true);setAttempted(true);requestAnimationFrame(()=>ref.current?.querySelector<HTMLElement>('[data-missing=true] input')?.focus());return;}
    onAdd(item,String(price),packaged?{}:choices,editing);setAttempted(false);setExpanded(false);
  }
  return <article ref={ref} id={`quick-combo-${item.id}`} className="quick-combo-card" aria-label={item.name} data-editing={editing?true:undefined}>
    <div className="quick-featured-summary"><div className="quick-featured-photo">{catalogPhoto(item)?<img src={catalogPhoto(item)!} alt="" loading="lazy"/>:<CatalogItemIcon item={item} size={32}/>}</div>
    <div className="quick-featured-copy"><h3>{item.combo_tier===3&&<Crown size={12} aria-hidden="true"/>}{item.name}</h3><strong>{catalogPrice(item,barber)}</strong><p>{packaged?'Paquete completo a precio cerrado.':item.pos_note||definition?.included.slice(0,3).map(part=>part.label).join(' · ')||'Consulta las opciones del servicio.'}</p>
      {(packaged||!expanded||!closed)&&<button type="button" className="admin-primary" aria-label={`${editing?'Completar':'Agregar'} ${item.name}${price!=null?` · ${formatMoney(price)}`:''}`} disabled={disabled} onClick={add}><Plus size={12}/>{editing?'Completar':'Agregar'}</button>}</div></div>
    {packaged&&<ul className="quick-package-inclusions">{includedComponents(item,{}).filter(part=>part.group_key!=='cut').map(part=><li key={part.key}><Check size={12} aria-hidden="true"/>{part.label}</li>)}</ul>}
    {closed&&!packaged&&<details className="quick-featured-options" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}><summary>Opciones del combo</summary><div className="quick-combo-body">
      <p className="quick-combo-inclusions">{definition?.included.map(part=>part.label).join(' · ')||item.pos_note||'Consulta los detalles del servicio.'}</p>
      {closed&&definition?.groups.map(group=><fieldset key={group.key} data-missing={(attempted||editing)&&missing.some(row=>row.key===group.key)?true:undefined}>
        <legend>{group.options.length===1?'Incluido':group.label}</legend><div className="quick-combo-options">
          {group.options.map(option=><label key={option.key} className="quick-combo-option" data-selected={choices[group.key]===option.key?true:undefined}>
            <input type={group.options.length===1?'checkbox':'radio'} name={`combo-${item.id}-${group.key}`} value={option.key} checked={choices[group.key]===option.key} disabled={disabled}
              onChange={event=>setChoices(value=>{const next={...value};if(event.target.checked)next[group.key]=option.key;else delete next[group.key];return next;})}/>
            <Check size={10} aria-hidden="true"/><span>{option.label}</span></label>)}
        </div></fieldset>)}
      {attempted&&missing.length>0&&<p className="quick-combo-error" role="status">Completa: {missing.map(group=>group.options.length===1?group.options[0].label:group.label).join(', ')}.</p>}
      {editing&&<p className="quick-combo-edit-note">Completa el combo que ya está en el carrito.</p>}
      <button type="button" className="admin-primary" disabled={disabled} onClick={add}><Plus size={13}/>{editing?'Completar':'Agregar'} {item.name}{price!=null&&` · ${formatMoney(price)}`}</button>
    </div></details>}
  </article>;
}

export function ComboShowcase({items,barber,disabled,editing,onAdd,onConfigure}:{items:PosItem[];barber?:CatalogBarber;disabled:boolean;editing?:CartLine;
  onAdd:(item:PosItem,price:string,choices:Record<string,string>,editing?:CartLine)=>void;onConfigure:(item:PosItem)=>void}) {
  return <div className="quick-combo-showcase" aria-label="Servicios destacados">{items.map(item=><ComboCard key={`${item.id}:${editing?.serviceId===item.id?editing.id:'new'}:${JSON.stringify(item.combo_definition)}`}
    item={item} barber={editing?.serviceId===item.id?undefined:barber} disabled={disabled} editing={editing?.serviceId===item.id?editing:undefined} onAdd={onAdd} onConfigure={onConfigure}/>)}</div>;
}
