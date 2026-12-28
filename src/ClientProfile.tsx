import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import type {Channel,Client} from './operations';
import {channels,formatCount,formatMoney,formatSaleDate,payments,searchClients} from './operations';
import {panelRpc} from './panelAccess';
import {clientConsent,clientInformationState,clientProfileError,consentStates,dismissClientSuggestion,informationStates,readClientSuggestion,readObservedPatterns,saveClientProfile} from './clientProfileApi';
import type {EnrichmentSuggestion,InformationState,MarketingConsent,ObservedPatterns} from './clientProfileApi';
import './client-profile.css';

const extraFields=[['birthday','Cumpleaños','date'],['sector','Sector','text'],['cut_frequency_days','Frecuencia habitual de corte (días)','number'],['preferences','Preferencias declaradas','text'],['age','Edad','number'],['interest','Intereses','text']] as const;
function StateSelector({field,label,value,onChange,disabled}:{field:string;label:string;value:InformationState;onChange:(state:InformationState)=>void;disabled:boolean}){
  return <label className="client-field-state">Estado de {label}<select aria-label={`Estado de ${label}`} name={`${field}_state`} value={value} disabled={disabled} onChange={e=>onChange(e.target.value as InformationState)}>
    {Object.entries(informationStates).map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>;
}
function seedIdentity(query=''){const value=query.trim();return /^[+\d][\d\s()+.-]*$/.test(value)?{name:'',phone:value}:{name:value,phone:''};}
function localMobile(value:string){const digits=value.replace(/[^\d]/g,'');return /^09\d{8}$/.test(digits)?'593'+digits.slice(1):/^5939\d{8}$/.test(digits)?digits:'';}
export function ClientEditor({client,channel,initialQuery,onSaved,onCancel,compact=false,onBusyChange}:{client?:Client;channel?:Channel;initialQuery?:string;onSaved:(client:Client)=>void;onCancel:()=>void;compact?:boolean;onBusyChange?:(busy:boolean)=>void}){
  const id=useRef(client?.id??crypto.randomUUID());const saving=useRef(false);const request=useRef<{payload:string;id:string}|null>(null);
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [confirm,setConfirm]=useState(false);
  const seed=seedIdentity(initialQuery);
  const initial:Record<string,string>={name:client?.name??seed.name,phone:client?.phone??seed.phone,acquisition_channel:client?.acquisition_channel??(compact?'unknown':channel??'unknown'),birthday:client?.birthday??'',sector:client?.sector??'',cut_frequency_days:client?.cut_frequency_days?.toString()??'',preferences:client?.preferences??'',preferred_barber_id:client?.preferred_barber_id??'',age:client?.age?.toString()??'',interest:client?.interest??'',marketing_consent:clientConsent(client)};
  const [values,setValues]=useState(initial);const [states,setStates]=useState<Record<string,InformationState>>(()=>Object.fromEntries(Object.entries(initial).filter(([k])=>!['name','marketing_consent'].includes(k)).map(([k,v])=>[k,clientInformationState(client,k,v)])));
  const [matchingPhones,setMatchingPhones]=useState<Client[]>([]);const [checkedPhone,setCheckedPhone]=useState('');const [phoneSearchError,setPhoneSearchError]=useState(false);
  const phoneKey=localMobile(values.phone);
  useEffect(()=>{if(client||!compact||!phoneKey){setMatchingPhones([]);setCheckedPhone('');setPhoneSearchError(false);return;}let current=true;setCheckedPhone('');setPhoneSearchError(false);const timer=window.setTimeout(()=>{searchClients(phoneKey).then(rows=>{if(current){setMatchingPhones(rows.filter(row=>localMobile(row.phone??'')===phoneKey));setCheckedPhone(phoneKey);}}).catch(()=>{if(current){setMatchingPhones([]);setPhoneSearchError(true);setCheckedPhone(phoneKey);}});},180);return()=>{current=false;window.clearTimeout(timer);};},[client,compact,phoneKey]);
  const phoneMatches=checkedPhone===phoneKey?matchingPhones:[];
  const [barbers,setBarbers]=useState<{id:string;name:string}[]>([]);const [extras,setExtras]=useState(false);const [barberError,setBarberError]=useState('');
  useEffect(()=>{if(!extras)return;let current=true;panelRpc<{id:string;name:string}[]>('get_client_preferred_barbers').then(data=>{if(current){setBarbers(data);setBarberError('');}}).catch(()=>{if(current)setBarberError('No se pudo cargar el equipo. Puedes guardar sin cambiar el barbero preferido.');});return()=>{current=false;};},[extras]);
  function change(field:string,value:string){setValues(old=>({...old,[field]:value}));if(field!=='name'&&field!=='marketing_consent')setStates(old=>({...old,[field]:value&&value!=='unknown'?'provided':'not_asked'}));setConfirm(false);}
  function changeState(field:string,state:InformationState){setStates(old=>({...old,[field]:state}));if(['declined','not_asked'].includes(state))setValues(old=>({...old,[field]:field==='acquisition_channel'?'unknown':''}));setConfirm(false);}
  const overwriting=!!client&&(Object.keys(values).some(key=>initial[key]!==''&&initial[key]!=='unknown'&&initial[key]!=='not_asked'&&initial[key]!==values[key])||Object.keys(states).some(key=>client.field_states?.[key]==='declined'&&states[key]!=='declined'));
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(saving.current)return;
    if(!client&&compact&&phoneKey&&checkedPhone!==phoneKey){setError('Estamos comprobando el celular. Vuelve a guardar cuando termine la búsqueda.');return;}
    if(!client&&compact&&phoneMatches.length){setError('Este celular ya está registrado. Revisa la ficha existente antes de continuar.');return;}
    if(!client&&!values.name.trim()){setError('Indica al menos un nombre o continúa sin registrar al cliente.');return;}
    if(values.marketing_consent==='authorized'&&!values.phone.trim()){setError('Agrega un celular válido para registrar la autorización de promociones. Puedes dejar el consentimiento como no consultado.');return;}
    if(overwriting&&!confirm){setError('Confirma que el cliente autoriza modificar los datos existentes.');return;}
    const patch:Record<string,unknown>={};const changedStates:Record<string,InformationState>={};
    for(const [key,value] of Object.entries(values))if(!client||value!==initial[key])patch[key]=['age','cut_frequency_days'].includes(key)?value?Number(value):null:key==='acquisition_channel'||key==='marketing_consent'?value:value.trim()||null;
    for(const [key,value] of Object.entries(states))if(!client||value!==clientInformationState(client,key,initial[key]))changedStates[key]=value;
    if(Object.keys(changedStates).length)patch.field_states=changedStates;
    const payload=JSON.stringify(patch);if(!request.current||request.current.payload!==payload)request.current={payload,id:crypto.randomUUID()};
    saving.current=true;setBusy(true);onBusyChange?.(true);setError('');try{onSaved(await saveClientProfile(id.current,patch,client?.updated_at??null,confirm,request.current.id));}catch(e){setError(clientProfileError(e));}finally{saving.current=false;setBusy(false);onBusyChange?.(false);}
  }
  return <form className={`ops-card ops-stack client-profile-editor${compact?' client-profile-compact':''}`} onSubmit={submit} aria-busy={busy}>
    {!compact&&<h2>{client?'Editar ficha':'Nuevo cliente'}</h2>}<p className="ops-muted">{client?'Completa solo lo que el cliente quiera compartir. Su historial se conserva.':'Con un nombre es suficiente. Los demás datos son voluntarios.'}</p>
    <fieldset className="ops-grid" disabled={busy}><label>Nombre<input name="name" value={values.name} onChange={e=>change('name',e.target.value)} maxLength={120} autoComplete="name" autoFocus={compact&&!client&&!seed.name} required={!client}/></label>
      <div><label>Celular<input name="phone" type="tel" placeholder="Opcional" value={values.phone} onChange={e=>{change('phone',e.target.value);if(!e.target.value.trim()&&values.marketing_consent==='authorized'&&!client)change('marketing_consent','not_asked');}} maxLength={25} autoComplete="tel" autoFocus={compact&&!client&&!!seed.name&&!seed.phone} disabled={busy||(compact&&states.phone==='declined')} /></label>
        {compact&&!client?<label className="ops-check client-decline"><input type="checkbox" checked={states.phone==='declined'} onChange={e=>{changeState('phone',e.target.checked?'declined':'not_asked');if(e.target.checked&&values.marketing_consent==='authorized')change('marketing_consent','not_asked');}}/>Prefiere no compartirlo</label>:<StateSelector field="phone" label="celular" value={states.phone} onChange={state=>changeState('phone',state)} disabled={busy}/>}</div></fieldset>
    {!client&&compact&&phoneKey&&checkedPhone!==phoneKey&&<p role="status" className="ops-muted">Comprobando celular…</p>}
    {!client&&compact&&phoneKey&&checkedPhone===phoneKey&&phoneSearchError&&<p role="status" className="ops-muted">No se pudo comprobar el celular anticipadamente. El servidor volverá a validar al guardar.</p>}
    {!client&&compact&&phoneMatches.length>0&&<div className="ops-confirm ops-stack"><strong>Este celular ya está registrado</strong><p>Confirma que corresponde a la misma persona antes de seleccionar una ficha.</p>{phoneMatches.map(match=><button key={match.id} type="button" disabled={busy} className="ops-button" onClick={()=>onSaved(match)}>Usar ficha de {match.name??match.phone}</button>)}</div>}
    <fieldset disabled={busy}><legend>¿Cómo conoció la barbería? <small>Opcional</small></legend><div className="client-channel-buttons" role="group" aria-label="Canal de adquisición">{Object.entries(channels).map(([key,text])=><button type="button" className="ops-button" key={key} aria-pressed={values.acquisition_channel===key} onClick={()=>change('acquisition_channel',key)}>{key==='unknown'?'No consultado':text}</button>)}</div>
      {compact&&!client?<label className="ops-check client-decline"><input type="checkbox" checked={states.acquisition_channel==='declined'} onChange={e=>changeState('acquisition_channel',e.target.checked?'declined':values.acquisition_channel==='unknown'?'not_asked':'provided')}/>Prefiere no responder</label>:<StateSelector field="acquisition_channel" label="canal de adquisición" value={states.acquisition_channel} onChange={state=>changeState('acquisition_channel',state)} disabled={busy}/>}</fieldset>
    {(!compact||!!values.phone.trim()||values.marketing_consent!=='not_asked')&&<><label>Permiso para promociones<select aria-label="Permiso para promociones" name="consent" value={values.marketing_consent} disabled={busy} onChange={e=>change('marketing_consent',e.target.value)}>{Object.entries(consentStates).map(([key,text])=><option value={key} key={key}>{text}</option>)}</select></label>
    <p className="ops-muted">Tener un celular no autoriza promociones. Guardar esta ficha no envía mensajes.</p></>}
    <details onToggle={e=>setExtras(e.currentTarget.open)}><summary>Información adicional (opcional)</summary><fieldset className="ops-grid" disabled={busy}>
      {extraFields.filter(([key])=>key!=='age'||client?.age!=null).map(([key,label,type])=><div key={key}><label>{label}<input name={key} type={type} value={values[key]} onChange={e=>change(key,e.target.value)} maxLength={key==='preferences'?1000:120} min={type==='number'?1:type==='date'?'1900-01-01':undefined} max={key==='age'?120:key==='cut_frequency_days'?730:undefined}/></label>
        <StateSelector field={key} label={label.toLowerCase()} value={states[key]} onChange={state=>changeState(key,state)} disabled={busy}/></div>)}
      <div><label>Barbero preferido<select aria-label="Barbero preferido" name="preferred_barber_id" value={values.preferred_barber_id} onChange={e=>change('preferred_barber_id',e.target.value)}><option value="">Sin registrar</option>{values.preferred_barber_id&&!barbers.some(b=>b.id===values.preferred_barber_id)&&<option value={values.preferred_barber_id}>Preferencia guardada</option>}{barbers.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <StateSelector field="preferred_barber_id" label="barbero preferido" value={states.preferred_barber_id} onChange={state=>changeState('preferred_barber_id',state)} disabled={busy}/></div>
    </fieldset>{barberError&&<p role="status">{barberError}</p>}</details>
    {overwriting&&<label className="ops-check"><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/>El cliente autoriza modificar los datos existentes.</label>}
    {error&&<p role="alert" className="ops-error">{error}</p>}<div className="ops-actions"><button className="admin-primary" type="submit" disabled={busy||(!client&&compact&&!!phoneKey&&checkedPhone!==phoneKey)||(!client&&compact&&phoneMatches.length>0)}>{busy?'Guardando…':compact?'Guardar y continuar venta':'Guardar cliente'}</button>
      <button className="ops-button" type="button" onClick={onCancel} disabled={busy}>{compact&&!client?'Continuar sin registrar cliente':'Cancelar'}</button></div>
  </form>;
}

export function ClientEnrichmentSuggestion({client,revision,onEdit}:{client:Client;revision:number;onEdit:()=>void}){
  const [suggestion,setSuggestion]=useState<EnrichmentSuggestion|null>(null);const [dismissed,setDismissed]=useState(false);const [error,setError]=useState('');
  const shownField=useRef<string|null>(null);
  useEffect(()=>{let current=true;setSuggestion(null);readClientSuggestion(client.id).then(value=>{if(current){if(value&&shownField.current===null)shownField.current=value.field;setSuggestion(value?.field===shownField.current?value:null);}}).catch(()=>{});return()=>{current=false;};},[client.id,client.updated_at,revision]);
  if(dismissed||!suggestion)return null;
  return <aside className="client-enrichment-suggestion" aria-label="Sugerencia de ficha"><p>{suggestion.message} Puedes seguir cobrando sin completarlo.</p><div className="ops-actions"><button type="button" className="ops-button" onClick={onEdit}>Completar ficha</button>
    <button type="button" className="ops-button" onClick={()=>{setDismissed(true);void dismissClientSuggestion(client.id,suggestion.field).catch(()=>{setDismissed(false);setError('No se pudo guardar el descarte. Puedes continuar con la venta.');});}}>Descartar sugerencia</button></div>{error&&<p role="status">{error}</p>}</aside>;
}
export function ClientWelcome({client}:{client:Client}){
  const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [prepared,setPrepared]=useState<{phone:string;message:string}|null>(null);
  const allowed=clientConsent(client)==='authorized'&&!!client.phone;
  useEffect(()=>{setPrepared(null);setError('');},[client.id,client.updated_at]);
  async function prepare(){if(busy)return;setBusy(true);setError('');try{setPrepared(await panelRpc('prepare_client_welcome',{p_client:client.id}));}catch(e){setPrepared(null);setError(clientProfileError(e));}finally{setBusy(false);}}
  return <div className="client-manual-welcome"><button type="button" className="ops-button" disabled={!allowed||busy} onClick={()=>void prepare()}>Preparar bienvenida manual</button>
    {!allowed&&<small>Requiere celular y consentimiento comercial autorizado.</small>}{error&&<p role="alert" className="ops-error">{error}</p>}{prepared&&allowed&&<div className="ops-confirm ops-stack"><p>{prepared.message}</p><p>Revisa el mensaje en WhatsApp. El envío es manual.</p><a className="ops-button" href={`https://wa.me/${prepared.phone}?text=${encodeURIComponent(prepared.message)}`} target="_blank" rel="noopener noreferrer">Abrir WhatsApp y revisar</a></div>}</div>;
}
export function ClientObservedPatterns({clientId,revision}:{clientId:string;revision:number}){
  const [data,setData]=useState<ObservedPatterns|null>(null);const [error,setError]=useState('');
  useEffect(()=>{let current=true;setData(null);setError('');readObservedPatterns(clientId).then(value=>{if(current)setData(value);}).catch(e=>{if(current)setError(clientProfileError(e));});return()=>{current=false;};},[clientId,revision]);
  return <details className="ops-card client-observed-patterns"><summary>Patrones observados del historial</summary>{error&&<p role="status">{error}</p>}{data?<div className="ops-stack"><p>{data.note}</p><dl className="ops-detail-grid">
    <div><dt>Visitas registradas</dt><dd>{formatCount(data.visits)}</dd></div><div><dt>Primera visita</dt><dd>{data.first_visit?formatSaleDate(data.first_visit,false):'Sin visitas'}</dd></div><div><dt>Última visita</dt><dd>{data.last_visit?formatSaleDate(data.last_visit,false):'Sin visitas'}</dd></div>
    <div><dt>Ticket promedio</dt><dd>{formatMoney(data.average_ticket)}</dd></div><div><dt>Consumo acumulado</dt><dd>{formatMoney(data.total_spent)}</dd></div><div><dt>Intervalo real entre visitas</dt><dd>{data.actual_frequency_days==null?'Aún no calculable':`${formatCount(data.actual_frequency_days)} días`}</dd></div>
    <div><dt>Barbero más visitado</dt><dd>{data.most_visited_barber?.name??'Sin datos'}</dd></div></dl>
    <p>Servicios más adquiridos: {data.top_services.map(s=>`${s.name} (${s.units})`).join(', ')||'Sin datos'}</p><p>Horarios habituales: {data.usual_hours.map(h=>`${String(h.hour).padStart(2,'0')}:00 (${h.visits} visitas)`).join(', ')||'Sin horas conocidas'}</p>
    <p>Métodos de pago: {data.payment_methods.map(m=>`${payments[m.payment_method as keyof typeof payments]??m.payment_method} (${m.visits})`).join(', ')||'Sin datos'}</p></div>:!error&&<p role="status">Consultando historial…</p>}</details>;
}
