import {Coffee,Crown,Eye,Package,Plus,Scissors,Sparkles,Waves} from 'lucide-react';
import type {PosItem,CartLine} from './quickSaleApi';
import type {CatalogBarber} from './commerce';
import {categoryOf,normalizeSearch} from './quickSaleModel';
import {catalogPrice} from './posCatalogPresentation';
export function CatalogItemIcon({item,size=19}:{item:PosItem;size?:number}){const name=normalizeSearch(item.name);const category=categoryOf(item);
  const Icon=/ceja/.test(name)?Eye:/lavado/.test(name)?Waves:category==='combos'||category==='beard'?Crown:category==='cuts'?Scissors:category==='drinks'?Coffee:category==='snacks'||category==='other'?Package:Sparkles;
  return <Icon size={size} aria-hidden="true"/>;
}
export function QuickCatalogCards({items,barber,lines,disabled,onAdd}:{items:PosItem[];barber?:CatalogBarber;lines:CartLine[];disabled:boolean;onAdd:(item:PosItem)=>void}){
  return <div className="quick-catalog-grid quick-service-grid">{items.map(item=>{const count=lines.filter(l=>l.serviceId===item.id).reduce((sum,l)=>sum+l.quantity,0);
    return <button type="button" className="quick-tile quick-service-tile" aria-label={item.name} key={item.id} disabled={disabled} data-selected={count>0?true:undefined} onClick={()=>onAdd(item)} title={item.pos_note??item.name}>
      <CatalogItemIcon item={item}/><span className="quick-service-tile-copy"><strong>{item.name}</strong><span className="quick-tile-price">{catalogPrice(item,barber)}</span></span>
      {count>0&&<b className="quick-tile-count" aria-label={`${count} en el carrito`}>{count}</b>}<span className="quick-service-add" aria-hidden="true"><Plus size={15}/></span>
    </button>;})}</div>;
}
