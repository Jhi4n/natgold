import type { CatalogBarber } from './commerce';
import type { CartLine, ComboComponent, PosCategory, PosItem } from './quickSaleApi';

export const moneyCents=(n:number)=>Math.round(n*100);
export const validAmount=(value:string)=>typeof value==='string' && value.trim()!=='' && Number.isFinite(Number(value)) && Number(value)>=0 && Number(value)<=9999999999.99
  && moneyCents(Number(value))/100===Number(value);
export const normalizeSearch=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function categoryOf(item:PosItem):PosCategory {
  if(item.pos_category)return item.pos_category;
  const name=normalizeSearch(item.name+' '+item.slug);
  if(item.combo_definition || /corte (plus|premium|premiun|vip)/.test(name))return 'combos';
  if(item.item_kind==='product') {
    if(/cafe|te\b|bebida|capuchino|monster|agua|gaseosa|limonada/.test(name))return 'drinks';
    if(/galleta|papa|chicharron|madur|platano|snack/.test(name))return 'snacks';
    return 'other';
  }
  if(/barba|ceja|afeitado/.test(name)&&!name.includes('corte'))return 'beard';
  if(/decolor|permanente|tintur|facial/.test(name))return 'treatments';
  if(/lavado|diseno|hidrat/.test(name))return 'extras';
  return 'cuts';
}
export function configuredPrice(item:PosItem,barber?:CatalogBarber) { return item.combo_tier!=null?item.price:barber?.service_prices[item.id]??item.price; }
export function resolvedMode(item:PosItem) { return item.combo_tier!=null?'fixed':item.price_mode??(item.price==null?'manual':'fixed'); }
export function comboTier(item:PosItem) { return item.combo_tier??({'corte-plus':1,'corte-premium':2,'corte-vip':3}[item.pos_key??item.slug]??0); }
export function isPackageCombo(item:PosItem) { return item.combo_tier!=null&&item.combo_definition?.selection_mode==='package'; }
export function includedComponents(item:PosItem,choices:Record<string,string>):ComboComponent[] {
  return [...(item.combo_definition?.included??[]),...(item.combo_definition?.groups??[]).flatMap<ComboComponent>(group=>{
    const selected=group.options.find(option=>option.key===choices[group.key]);
    if(selected)return [{...selected,group_label:group.label,group_key:group.key}];
    if(!isPackageCombo(item))return [];
    return [{key:group.key,group_key:group.key,label:group.key==='cut'?'Corte incluido':group.options.length===1?group.options[0].label:
      `${group.label} (${group.options.map(option=>option.label).join(' o ')})`,
      catalog_ids:[...new Set(group.options.flatMap(option=>option.catalog_id==null?[]:[option.catalog_id]))].sort((a,b)=>a-b)}];
  })];
}
export function includesItem(combo:PosItem,choices:Record<string,string>,candidate:PosItem) {
  return includedComponents(combo,choices).some(part=>part.catalog_id===candidate.id||part.catalog_ids?.includes(candidate.id));
}
export function cartTotals(lines:CartLine[],items:PosItem[],barbers:CatalogBarber[]) {
  let services=0,products=0,commission=0,subtotal=0,units=0;
  for(const line of lines) {
    units+=Number.isInteger(line.quantity)?Math.max(0,line.quantity):0;
    const item=items.find(s=>s.id===line.serviceId); if(!item || !validAmount(line.amount))continue;
    const amount=moneyCents(Number(line.amount));const barber=barbers.find(b=>b.id===line.barberId);
    const original=configuredPrice(item,barber);
    const rate=item.item_kind==='product'?item.product_commission_percent:barber?.commission_percent;
    const sum=amount*line.quantity;
    if(item.item_kind==='product')products+=sum;else services+=sum;
    subtotal+=Math.max(amount,original==null?amount:moneyCents(original))*line.quantity;
    commission+=Math.round(amount*moneyCents(rate??0)/10000)*line.quantity;
  }
  return {services,products,revenue:services+products,subtotal,discount:subtotal-services-products,commission,units};
}
export function requiresBarber(item:PosItem) { return item.seller_required??(item.item_kind!=='product' || (item.product_commission_percent??0)>0); }
