import {useState} from 'react';
import type {ComboComponent,ComboDefinition,PosItem} from './quickSaleApi';
import {panelRpc} from './panelAccess';
import {operationError} from './operations';
const component=():ComboComponent=>({key:`part_${crypto.randomUUID().slice(0,8)}`,label:'',catalog_id:null});
export function ComboEditor({item,catalog,onSaved,onClose}:{item:PosItem;catalog:PosItem[];onSaved:()=>void;onClose:()=>void}){
  const [definition,setDefinition]=useState<ComboDefinition>(()=>structuredClone(item.combo_definition??{included:[],groups:[]}));
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  function patchIncluded(index:number,patch:Partial<ComboComponent>){setDefinition(value=>({...value,included:value.included.map((part,i)=>i===index?{...part,...patch}:part)}));}
  function patchOption(group:number,index:number,patch:Partial<ComboComponent>){setDefinition(value=>({...value,groups:value.groups.map((g,i)=>i===group?{...g,options:g.options.map((part,j)=>j===index?{...part,...patch}:part)}:g)}));}
  async function save(remove=false){if(busy)return;setBusy(true);setError('');try{await panelRpc('save_combo_definition',{p_id:item.id,p_expected:item.combo_definition??null,p_definition:remove?null:definition});onSaved();}
    catch(e){setError(e&&typeof e==='object'&&'code'in e&&e.code==='22023'&&'message'in e?String(e.message):operationError(e,'No se pudo guardar la composición. Actualiza el catálogo y revisa los componentes.','panel-operacion-avanzada.sql'));}finally{setBusy(false);}}
  function fields(part:ComboComponent,label:string,change:(patch:Partial<ComboComponent>)=>void,cutType=false){return <div className="ops-grid"><label>{label}<input value={part.label} maxLength={80} disabled={busy} onChange={e=>change({label:e.target.value})}/></label>
    <label>Artículo vinculado<select aria-label={`Artículo de ${label}`} value={part.catalog_id??''} disabled={busy} onChange={e=>{const id=e.target.value===''?null:Number(e.target.value);change({catalog_id:id,...(!part.label&&id!=null?{label:catalog.find(i=>i.id===id)?.name??''}: {})});}}><option value="">Sin artículo independiente</option>{catalog.filter(i=>i.id!==item.id&&(!i.combo_definition||cutType&&i.item_kind==='service'&&i.pos_category==='cuts'&&i.combo_tier==null)).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label></div>;}
  return <section className="ops-card ops-stack"><h2>Composición de {item.name}</h2><p>Los complementos incluidos no suman otro cobro ni otra comisión. Vincular el artículo permite detectar cobros duplicados. Las ventas anteriores conservan su composición registrada.</p>
    {definition.included.map((part,index)=><div className="ops-confirm ops-stack" key={part.key}>{fields(part,`Complemento incluido ${index+1}`,patch=>patchIncluded(index,patch))}<button type="button" className="ops-button" disabled={busy} onClick={()=>setDefinition(value=>({...value,included:value.included.filter((_,i)=>i!==index)}))}>Quitar complemento {index+1}</button></div>)}
    <button type="button" className="ops-button" disabled={busy||definition.included.length>=20} onClick={()=>setDefinition(value=>({...value,included:[...value.included,component()]}))}>Añadir complemento incluido</button>
    {definition.groups.map((group,index)=><fieldset className="ops-confirm ops-stack" key={group.key} disabled={busy}><label>Título del grupo {index+1}<input value={group.label} maxLength={80} onChange={e=>setDefinition(value=>({...value,groups:value.groups.map((g,i)=>i===index?{...g,label:e.target.value}:g)}))}/></label>
      {group.options.map((part,j)=><div key={part.key}>{fields(part,`Opción ${index+1}.${j+1}`,patch=>patchOption(index,j,patch),item.combo_tier!=null&&group.key==='cut')}<button type="button" className="ops-button" disabled={item.combo_tier!=null&&group.key==='cut'&&group.options.length===1} onClick={()=>setDefinition(value=>({...value,groups:value.groups.map((g,i)=>i===index?{...g,options:g.options.filter((_,n)=>n!==j)}:g)}))}>Quitar opción {index+1}.{j+1}</button></div>)}
      <button type="button" className="ops-button" disabled={group.options.length>=20} onClick={()=>setDefinition(value=>({...value,groups:value.groups.map((g,i)=>i===index?{...g,options:[...g.options,component()]}:g)}))}>Añadir opción al grupo {index+1}</button>
      <button type="button" className="ops-button" disabled={item.combo_tier!=null&&group.key==='cut'} onClick={()=>setDefinition(value=>({...value,groups:value.groups.filter((_,i)=>i!==index)}))}>Quitar grupo {index+1}</button>
    </fieldset>)}
    <button type="button" className="ops-button" disabled={busy||definition.groups.length>=10} onClick={()=>setDefinition(value=>({...value,groups:[...value.groups,{key:`group_${crypto.randomUUID().slice(0,8)}`,label:'',options:[component()]}]}))}>Añadir grupo de elección</button>
    {error&&<p role="alert" className="ops-error">{error}</p>}<div className="ops-actions"><button type="button" className="admin-primary" disabled={busy} onClick={()=>void save()}>Guardar composición</button><button type="button" className="ops-button" disabled={busy} onClick={onClose}>Cerrar composición</button></div>
  </section>;
}
