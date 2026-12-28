import type {CatalogBarber} from './commerce';
import type {PosItem} from './quickSaleApi';
import {categoryOf,comboTier,configuredPrice,normalizeSearch,resolvedMode} from './quickSaleModel';
import {formatMoney} from './operations';

export const registerCategories=[['frequent','Frecuentes'],['combos','Combos NATGOLD'],['services','Servicios'],['specials','Especiales'],['refreshments','Bebidas y snacks']] as const;
export function inRegisterCategory(item:PosItem,category:string){const group=categoryOf(item);return category==='frequent'||category==='services'&&['cuts','beard','extras'].includes(group)||category==='specials'&&['treatments','other'].includes(group)||category==='refreshments'&&['drinks','snacks'].includes(group)||category===group;}
export function catalogPrice(item:PosItem,barber?:CatalogBarber){const price=configuredPrice(item,barber);const mode=resolvedMode(item);const reference=price??item.reference_price;
  return reference==null?'Elegir precio':`${mode==='from'?'Desde ':mode==='manual'?'Ref. ':''}${formatMoney(reference)}`;
}
export function catalogPhoto(item:PosItem){const name=normalizeSearch(`${item.pos_key??''} ${item.name}`);
  if(item.item_kind==='product')return null;
  if(/corte.*barba|premium|premiun/.test(name))return '/services/corte-y-barba.jpg';
  if(/fade/.test(name))return '/services/fade.jpg';
  if(/taper/.test(name))return '/services/taper.jpg';
  if(/afeitado/.test(name))return '/services/afeitado.jpg';
  if(/barba/.test(name))return '/services/barba.jpg';
  if(['cuts','combos'].includes(categoryOf(item)))return '/services/corte.jpg';
  return null;
}
export function featuredCatalog(items:PosItem[],category:string){
  if(category==='combos')return items.filter(i=>categoryOf(i)==='combos').sort((a,b)=>comboTier(a)-comboTier(b)||a.name.localeCompare(b.name));
  if(category!=='frequent')return [];
  const priority=(item:PosItem)=>{const key=item.pos_key??item.slug;return key==='classic-men'?0:comboTier(item)===2?1:comboTier(item)===3?2:/corte.*barba/.test(key)?3:comboTier(item)===1?4:5;};
  return items.filter(i=>['cuts','combos'].includes(categoryOf(i))).sort((a,b)=>priority(a)-priority(b)||(b.frequency??0)-(a.frequency??0)||a.name.localeCompare(b.name)).slice(0,4);
}
export function quickExtras(items:PosItem[]){const groups=[['Cejas',/ceja/],['Barba',/barba/],['Lavado',/lavado/],['Diseño',/diseno/],['Bebida',null],['Snack',null]] as const;
  return groups.flatMap(([label,pattern])=>{const item=items.find(i=>pattern?i.item_kind!=='product'&&categoryOf(i)!=='combos'&&pattern.test(normalizeSearch(i.name)):categoryOf(i)===(label==='Bebida'?'drinks':'snacks'));return item?[{label,item}]:[];});
}
