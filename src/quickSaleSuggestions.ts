import type { CatalogBarber } from './commerce';
import type { CartLine, PosItem } from './quickSaleApi';
import { categoryOf,comboTier, configuredPrice, includedComponents, isPackageCombo, moneyCents, resolvedMode, validAmount } from './quickSaleModel';

export type SaleSuggestion = { id:string;kind:'extra'|'upgrade';item:PosItem;lineId?:string;choices?:Record<string,string>;cents:number|null;reference:boolean };
export function suggestedPrice(item:PosItem,barber?:CatalogBarber) {
  const configured=configuredPrice(item,barber);
  const value=configured??item.reference_price??(resolvedMode(item)==='from'?item.minimum_price:null);
  return {cents:value==null?null:moneyCents(value),reference:configured==null||resolvedMode(item)!=='fixed'};
}

// Removing included units is part of the upgrade preview and its explicit confirmation.
// Keep intentionally paid extras, other professionals' work and quantities beyond the new combo's allowance.
export function upgradeContents(lines:CartLine[],items:PosItem[],source:CartLine,target:PosItem,choices:Record<string,string>) {
  // Alternatives share one allowance; the source haircut already consumes the included cut.
  const allowance=includedComponents(target,choices).filter(part=>part.group_key!=='cut').map(part=>({
    ids:part.catalog_id!=null?[part.catalog_id]:part.catalog_ids??[],remaining:source.quantity}));
  const absorbed:{name:string;quantity:number;cents:number}[]=[];
  const remaining=lines.flatMap(line=>{
    if(line.id===source.id||line.asExtra)return [line];
    const item=items.find(i=>i.id===line.serviceId);const budget=allowance.find(part=>part.remaining>0&&part.ids.includes(line.serviceId));const available=budget?.remaining??0;
    if(!item||!available||!validAmount(line.amount)||(item.item_kind!=='product'&&line.barberId!==source.barberId))return [line];
    const quantity=Math.min(line.quantity,available);budget!.remaining-=quantity;
    absorbed.push({name:item.name,quantity,cents:moneyCents(Number(line.amount))*quantity});
    return quantity===line.quantity?[]:[{...line,quantity:line.quantity-quantity}];
  });
  return {remaining,absorbed,credit:absorbed.reduce((sum,item)=>sum+item.cents,0)};
}

export function saleSuggestions(lines:CartLine[],items:PosItem[],barbers:CatalogBarber[],selectedBarber:string):SaleSuggestion[] {
  if(!lines.length)return [];
  const selected=lines.map(line=>({line,item:items.find(i=>i.id===line.serviceId)}));
  const included=selected.flatMap(({line,item})=>item?includedComponents(item,line.choices):[]);
  const hasService=selected.some(({item})=>item?.item_kind==='service');
  const hasCategory=(category:string)=>selected.some(({item})=>item&&categoryOf(item)===category);
  const hasKey=(key:string)=>selected.some(({item})=>(item?.pos_key??item?.slug)===key)||included.some(part=>part.key===key);
  const available=items.filter(item=>item.active&&!lines.some(line=>line.serviceId===item.id)
    &&!included.some(part=>part.catalog_id===item.id||part.catalog_ids?.includes(item.id)));
  const result:SaleSuggestion[]=[];
  const source=selected.find(({line,item})=>item&&validAmount(line.amount)&&!line.promotionId&&!line.asExtra
    &&['classic-men','fade','taper','mullet','corte-tijera','corte-plus','corte-premium'].includes(item.pos_key??item.slug));
  const premium=source&&available.find(item=>comboTier(item)===(source.item&&comboTier(source.item)===2?3:2)&&item.combo_definition);
  if(premium&&source){
    const price=suggestedPrice(premium,barbers.find(b=>b.id===source.line.barberId));
    const choices:Record<string,string>={};
    for(const group of isPackageCombo(premium)?[]:premium.combo_definition?.groups??[]){
      if(group.options.some(option=>option.key===source.line.choices[group.key])){choices[group.key]=source.line.choices[group.key];continue;}
      if(group.key==='cut'){const cut=group.options.find(option=>option.catalog_id===source.item?.id);if(cut){choices[group.key]=cut.key;continue;}}
      const present=group.options.find(option=>option.catalog_id!=null&&selected.some(({line,item})=>line.id!==source.line.id&&!line.asExtra
        &&!!item&&item.id===option.catalog_id&&(item.item_kind==='product'||line.barberId===source.line.barberId)));
      if(present)choices[group.key]=present.key;
    }
    const credit=upgradeContents(lines,items,source.line,premium,choices).credit;
    // A reference does not authorize a cheaper replacement or silently remove a promotion.
    const difference=price.cents==null?null:(price.cents-moneyCents(Number(source.line.amount)))*source.line.quantity;
    if(difference==null||difference>=0)result.push({id:`upgrade:${source.line.id}:${premium.id}`,kind:'upgrade',item:premium,
      lineId:source.line.id,choices,cents:difference==null?null:difference-credit,reference:price.reference});
  }
  const extras=available.flatMap(item=>{
    const key=item.pos_key??item.slug;const category=categoryOf(item);let priority=0;
    if(hasService){
      if(key==='lavado-capilar'&&!hasKey('wash')&&!hasKey('lavado-capilar')&&(hasCategory('cuts')||hasKey('corte-plus')))priority=100;
      else if(key==='depilacion-cejas'&&!hasKey('brows')&&!hasKey('cejas')&&!hasCategory('beard')&&!hasKey('corte-cejas'))priority=65;
      else if(category==='drinks'&&!hasCategory('drinks')&&!included.some(part=>part.group_key==='drink'||['water','coffee','tea'].includes(part.key)))priority=50;
      else if(category==='snacks'&&(hasCategory('drinks')||included.some(part=>['coffee','tea'].includes(part.key)))&&!hasCategory('snacks'))priority=30;
    }else if(hasCategory('drinks')&&!hasCategory('snacks')&&category==='snacks')priority=70;
    else if(hasCategory('snacks')&&!hasCategory('drinks')&&category==='drinks')priority=70;
    if(!priority)return [];
    const price=suggestedPrice(item,barbers.find(b=>b.id===selectedBarber));
    return [{priority:priority+Math.min(item.frequency??0,10)+Number(!!item.pos_featured)*2,
      suggestion:{id:`extra:${item.id}`,kind:'extra' as const,item,cents:price.cents,reference:price.reference}}];
  }).sort((a,b)=>b.priority-a.priority||(a.suggestion.cents??Infinity)-(b.suggestion.cents??Infinity)||a.suggestion.item.name.localeCompare(b.suggestion.item.name));
  for(const {suggestion} of extras){
    // At most one extra from each category; every suggestion uses an eligible catalog item.
    if(result.length>=4)break;
    if(result.some(other=>other.kind==='extra'&&categoryOf(other.item)===categoryOf(suggestion.item)))continue;
    result.push(suggestion);
  }
  return result;
}
