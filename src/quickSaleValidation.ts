import type { CatalogBarber } from './commerce';
import type { CartLine, PosItem } from './quickSaleApi';
import { formatMoney, operationError } from './operations';
import { cartTotals, configuredPrice, includesItem, isPackageCombo, moneyCents, requiresBarber, resolvedMode, validAmount } from './quickSaleModel';

export type CheckoutIssue = { id:string;message:string;lineId?:string;action?:'barber'|'clear_seller'|'edit'|'review'|'quantity'|'received'|'tip'|'payment'|'reload';actionLabel?:string };
export function checkoutIssues({lines,items,barbers,owner,payment,methods,tip,received,ready,loading,catalogError}: {
  lines:CartLine[];items:PosItem[];barbers:CatalogBarber[];owner:boolean;payment:string;methods:string[];tip:string;received:string;
  ready:boolean;loading:boolean;catalogError:string;
}):CheckoutIssue[] {
  if(loading)return [{id:'loading',message:'Cargando catálogo y tarifas. Espera un momento.'}];
  if(catalogError)return [{id:'catalog',message:catalogError,action:'reload',actionLabel:'Reintentar carga'}];
  if(!ready)return [{id:'migration',message:'Falta activar Caja rápida en Supabase. Ejecuta panel-caja-rapida.sql y actualiza el catálogo.',action:'reload',actionLabel:'Actualizar catálogo'}];
  const issues:CheckoutIssue[]=[];
  for(const line of lines){
    const item=items.find(i=>i.id===line.serviceId);const name=item?.name??'Este artículo';
    const add=(id:string,message:string,action:CheckoutIssue['action']='edit',actionLabel='Revisar artículo')=>issues.push({id:`${id}:${line.id}`,message,lineId:line.id,action,actionLabel});
    if(!item?.active){add('unavailable',`${name} ya no está disponible. Retíralo de la venta.`, 'review','Ver artículo');continue;}
    if(!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>20)add('quantity',`La cantidad de ${name} debe ser un número entero de 1 a 20.`, 'quantity','Usar 1 unidad');
    const barber=barbers.find(b=>b.id===line.barberId&&b.active);
    if(requiresBarber(item)&&!barber)add('barber',barbers.some(b=>b.active)?`Selecciona un barbero para ${name}.`:`No hay barberos activos para ${name}. Solicita al administrador activar uno.`, 'barber','Elegir barbero');
    else if(line.barberId&&!barber)add('seller',`El vendedor de ${name} ya no está activo. Este producto permite vender sin vendedor.`, 'clear_seller','Vender sin vendedor');
    if(!validAmount(line.amount))add('price',`Indica un precio válido para ${name}, con hasta dos decimales.`, 'edit','Corregir precio');
    else if(item.combo_tier!=null&&(Number(line.amount)!==item.price||!!line.promotionId))add('closed-combo',`${name} usa el precio cerrado de ${formatMoney(item.price??0)}. Revisa el combo.`, 'edit','Actualizar combo');
    else if(!owner&&!line.promotionId){
      const price=Number(line.amount),configured=configuredPrice(item,barber),mode=resolvedMode(item);
      if(price<=0)add('free',`El precio de ${name} debe ser mayor a cero. Un administrador puede autorizar un artículo gratuito.`, 'edit','Corregir precio');
      else if(mode==='fixed'&&configured!==price)add('price',configured==null?`Falta configurar la tarifa de ${name}. Solicita al administrador definirla.`:`La tarifa autorizada de ${name} es ${formatMoney(configured)}. Revisa su precio.`, 'edit','Revisar precio');
      else if(mode==='from'&&price<(item.minimum_price??item.reference_price??configured??0)&&price!==configured)
        add('minimum',`${name} tiene un mínimo de ${formatMoney(item.minimum_price??item.reference_price??configured??0)}. Revisa su precio.`, 'edit','Corregir precio');
    }
    for(const group of item.combo_definition?.groups??[])if((!isPackageCombo(item)||Object.hasOwn(line.choices,group.key))&&!group.options.some(option=>option.key===line.choices[group.key]))
      add(`choice:${group.key}`,`Falta seleccionar «${group.label}» en ${name}.`, 'edit','Completar combo');
    if(Object.keys(line.choices).some(key=>!item.combo_definition?.groups.some(group=>group.key===key)))
      add('choice-changed',`Las opciones de ${name} cambiaron. Revisa el artículo antes de cobrar.`, 'edit','Actualizar opciones');
    const including=lines.find(other=>other.id!==line.id&&items.some(combo=>combo.id===other.serviceId&&includesItem(combo,other.choices,item)));
    if(including&&!line.asExtra)add('included',`${name} ya está incluido en un combo. Retíralo o confirma que es una unidad adicional de pago.`, 'review','Revisar extra');
  }
  const totals=cartTotals(lines,items.filter(i=>i.active),barbers);
  if(totals.units>20)issues.push({id:'units',message:`La venta tiene ${totals.units} unidades. El máximo es 20; reduce las cantidades.`});
  if(!lines.length)return issues;
  if(!methods.includes(payment))issues.push({id:'payment',message:methods.length?'Elige una forma de pago habilitada.':'No hay formas de pago habilitadas. Solicita al administrador configurar una.',action:'payment',actionLabel:'Revisar método de pago'});
  const tipValid=tip===''||validAmount(tip);
  if(!tipValid)issues.push({id:'tip',message:'La propina debe ser un importe válido, mayor o igual a cero y con hasta dos decimales.',action:'tip',actionLabel:'Corregir propina'});
  if(payment==='cash'){
    const total=totals.revenue+(tipValid?moneyCents(Number(tip||0)):0);
    if(!validAmount(received))issues.push({id:'received',message:received.trim()===''?`Indica cuánto dinero recibiste. Total a cobrar: ${formatMoney(total/100)}.`:'Ingresa un importe de efectivo válido, con hasta dos decimales.',action:'received',actionLabel:'Indicar efectivo recibido'});
    else if(moneyCents(Number(received))<total)issues.push({id:'received',message:`Faltan ${formatMoney((total-moneyCents(Number(received)))/100)} para cubrir el total de ${formatMoney(total/100)}.`,action:'received',actionLabel:'Corregir efectivo recibido'});
  }
  return issues;
}

export function checkoutError(error:unknown,fallback:string) {
  const message=error&&typeof error==='object'&&'message' in error?String(error.message):'';
  const messages:Record<string,string>={
    'Allocate the full tip to employees':'Reparte la propina completa entre los empleados antes de cobrar.',
    'Invalid tip distribution':'Revisa los destinatarios y los importes del reparto de propina.',
    'Use the closed combo price':'Este combo tiene precio cerrado. Actualiza el catálogo y utiliza su tarifa actual.',
    'Financial attempt was cancelled':'Este intento ya se canceló. Resuélvelo para revisar el carrito antes de preparar otro cobro.',
    'Tip recipient must be active':'Un destinatario de la propina ya no está activo. Actualiza el catálogo y selecciona otro.',
    'La ficha se consolidó en otro cliente. Busca y selecciona la ficha vigente.':'La ficha se consolidó en otro cliente. Busca y selecciona la ficha vigente.',
    'Select the barber or seller for this item':'Selecciona un barbero o vendedor activo para cada artículo que lo requiera.',
    'Barber must be active':'El barbero elegido ya no está activo. Actualiza el catálogo y selecciona otro.',
    'Service must be active':'Uno de los artículos dejó de estar activo. Actualiza el catálogo y retíralo del carrito.',
    'Use the configured price':'La tarifa cambió o no coincide con el precio autorizado. Actualiza el catálogo y revisa los importes.',
    'An administrator must authorize a free item':'Solo un administrador puede autorizar un artículo gratuito.',
    'Cash received must cover the total':'El efectivo recibido debe cubrir el total, incluida la propina.',
    'Payment method not configured':'La forma de pago ya no está habilitada. Actualiza el catálogo y selecciona otra.',
    'Complete combo choices':'Completa las opciones incluidas en el combo antes de cobrar.',
    'Unknown combo choice':'Las opciones del combo cambiaron. Actualiza el catálogo y vuelve a seleccionarlas.',
    'This item is included in a combo; mark an additional paid unit':'Un artículo ya está incluido en un combo. Retíralo o confirma que es una unidad adicional de pago.',
    'Invalid sale amount':'Revisa los importes de los artículos; deben ser válidos y tener hasta dos decimales.'
  };
  return messages[message]??operationError(error,fallback,'panel-caja-rapida.sql');
}
