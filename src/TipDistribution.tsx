import type {CatalogBarber} from './commerce';
import type {TipAllocation} from './quickSaleApi';
import {formatMoney} from './operations';
import {moneyCents,validAmount} from './quickSaleModel';
export function TipDistribution({tip,barbers,value,onChange,disabled}:{tip:string;barbers:CatalogBarber[];value:TipAllocation[];onChange:(rows:TipAllocation[])=>void;disabled:boolean}){
  const sum=value.reduce((total,row)=>total+(validAmount(row.amount)?moneyCents(Number(row.amount)):0),0);
  const change=(index:number,patch:Partial<TipAllocation>)=>onChange(value.map((row,i)=>i===index?{...row,...patch}:row));
  return <fieldset className="quick-tip-distribution"><legend>Reparto explícito de propina</legend>
    {value.map((row,index)=><div key={index}><label>Empleado {index+1}<select aria-label={`Empleado ${index+1}`} value={row.barberId} disabled={disabled} onChange={e=>change(index,{barberId:e.target.value})}><option value="">Elegir destinatario</option>{barbers.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
      <label>Propina {index+1} (USD)<input type="number" min=".01" step=".01" value={row.amount} disabled={disabled} onChange={e=>change(index,{amount:e.target.value})}/></label>
      <button type="button" className="quick-icon-button" aria-label={`Quitar destinatario ${index+1}`} disabled={disabled} onClick={()=>onChange(value.filter((_,i)=>i!==index))}>×</button></div>)}
    <button type="button" className="ops-button" disabled={disabled||value.length>=barbers.length} onClick={()=>onChange([...value,{barberId:'',amount:value.length?'':tip}])}>Asignar a empleado</button>
    <small>Asignado: {formatMoney(sum/100)} de {formatMoney(Number(tip)||0)}</small>
  </fieldset>;
}
