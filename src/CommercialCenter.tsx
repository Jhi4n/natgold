import {useEffect,useRef,useState} from 'react';
import {ArrowRight,BarChart3,Bell,CalendarDays,CheckCircle2,Clock3,Download,Gift,MessageCircle,Package,Sparkles,Ticket,Users,Wallet,Workflow} from 'lucide-react';
import {PosDialog} from './QuickSaleDialogs';
import {DateFilter,Metric} from './PanelFilters';
import {formatCount,formatMoney,periodRange} from './operations';
import {panelRpc} from './panelAccess';
import {commercialError,commercialStates,markCommercialNotification,notifyCommercialChange,quoteCommercialTrial,readCommercialCenter,readCommercialNotifications,readCommercialReport,readTrialResults,requestCommercialPurchase,resourceLabels,startCommercialTrial} from './commercialApi';
import type {CommercialCenterData,CommercialModule,CommercialReport,CommercialTerms,Notifications,TrialQuote,TrialResults} from './commercialApi';
import './commercial.css';

const icons={chart:BarChart3,users:Users,ticket:Ticket,message:MessageCircle,workflow:Workflow,wallet:Wallet,package:Package,calendar:CalendarDays};
export const commercialDate=(value:string|null)=>value?new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',dateStyle:'medium',timeStyle:'short'}).format(new Date(value)):'Sin registrar';
function useCommercialClock(server:string,active:boolean){const [now,setNow]=useState(()=>Date.parse(server)||0);
  useEffect(()=>{const anchor=performance.now();const base=Date.parse(server)||0;setNow(base);if(!active)return;
    const tick=()=>{if(document.visibilityState==='visible')setNow(base+Math.max(0,performance.now()-anchor));};const timer=window.setInterval(tick,1000);document.addEventListener('visibilitychange',tick);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);};},[server,active]);return now;
}
export function CommercialPrice({terms}:{terms:Pick<CommercialTerms,'activation_price'|'recurring_price'|'billing_type'>}){
  return <div className="commercial-price"><strong>{terms.activation_price==null?'Precio por configurar':formatMoney(terms.activation_price)}<small>Activación</small></strong>
    {terms.billing_type!=='one_time'&&<span>{terms.recurring_price==null?'Por configurar':formatMoney(terms.recurring_price)} / {terms.billing_type==='monthly'?'mes':'año'}</span>}
    {terms.billing_type==='one_time'&&<span>Sin cargo recurrente configurado</span>}</div>;
}
export function TrialProgress({module,now}:{module:CommercialModule;now:number}){
  if(!module.trial_started_at||!module.trial_ends_at||module.state!=='trial_active')return null;
  const remaining=Math.max(0,Date.parse(module.trial_ends_at)-now);const total=Math.max(1,Date.parse(module.trial_ends_at)-Date.parse(module.trial_started_at));
  return <div className="commercial-trial-progress"><span><Clock3 size={13}/>Prueba gratuita · {Math.ceil(remaining/86400000)} días restantes</span>
    <div role="progressbar" aria-label={`Tiempo restante de ${module.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1,remaining/total)*100)}><i style={{width:`${Math.min(1,remaining/total)*100}%`}}/></div>
    <small>Finaliza: {commercialDate(module.trial_ends_at)}</small></div>;
}

function TrialConfirmation({module,onClose,onStarted}:{module:CommercialModule;onClose:()=>void;onStarted:()=>void}){
  const [quote,setQuote]=useState<TrialQuote|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);const submitting=useRef(false);const request=useRef(crypto.randomUUID());
  useEffect(()=>{let active=true;quoteCommercialTrial(module.code).then(value=>{if(active)setQuote(value);}).catch(e=>{if(active)setError(commercialError(e));});return()=>{active=false;};},[module.code]);
  async function confirm(){if(!quote||submitting.current)return;submitting.current=true;setBusy(true);setError('');
    try{await startCommercialTrial(quote.id,request.current);notifyCommercialChange();onStarted();}
    catch(e){setError(commercialError(e));}finally{submitting.current=false;setBusy(false);}}
  return <PosDialog title={`Confirmar prueba de ${module.name}`} onClose={onClose} busy={busy}>
    {quote?<div className="commercial ops-stack"><p>Revisa las condiciones antes de activar la herramienta.</p><ul>{quote.terms.features.map(feature=><li key={feature}>{module.feature_labels[feature]??feature}</li>)}</ul>
      <dl className="commercial-dates"><div><dt>Duración</dt><dd>{quote.terms.trial_duration_days} días</dd></div><div><dt>Inicio estimado al confirmar</dt><dd>{commercialDate(quote.estimated_start)}</dd></div><div><dt>Finalización estimada</dt><dd>{commercialDate(quote.estimated_end)}</dd></div></dl>
      <p className="commercial-muted">Las fechas efectivas se fijan al confirmar con la hora del servidor.</p><h3>Precio de contratación posterior</h3><CommercialPrice terms={quote.terms}/>
      <p>{quote.terms.conditions}</p><div className="commercial-limits">{Object.entries(quote.terms.limits).map(([resource,limit])=><span key={resource}>{resourceLabels[resource]??resource}: {formatCount(limit)}</span>)}</div>
      <p className="commercial-assurance">No se realizará ningún cobro automático. Al finalizar la prueba, podrás decidir si deseas contratar el módulo.</p>
      <div className="ops-actions"><button type="button" className="ops-button" disabled={busy} onClick={onClose}>Volver sin activar</button><button type="button" className="admin-primary" disabled={busy} onClick={()=>void confirm()}>{busy?'Confirmando…':'Confirmar e iniciar prueba'}</button></div>
    </div>:!error&&<p role="status">Consultando condiciones y fechas del servidor…</p>}{error&&<p className="ops-error" role="alert">{error}</p>}
  </PosDialog>;
}

function PurchaseDialog({code,name,terms,onClose,onRequested}:{code:string;name:string;terms:CommercialTerms;onClose:()=>void;onRequested:()=>void}){
  const [note,setNote]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');const id=useRef(crypto.randomUUID());const submitting=useRef(false);
  async function submit(){if(submitting.current)return;submitting.current=true;setBusy(true);setError('');try{await requestCommercialPurchase(code,note,id.current);onRequested();}catch(e){setError(commercialError(e));}finally{submitting.current=false;setBusy(false);}}
  return <PosDialog title={`Solicitar activación de ${name}`} onClose={onClose} busy={busy}><div className="commercial ops-stack"><CommercialPrice terms={terms}/>
    <p>La solicitud será revisada por el administrador de plataforma. No confirma un pago ni realiza un cargo.</p><label>Observación opcional<textarea value={note} maxLength={500} onChange={e=>setNote(e.target.value)} disabled={busy}/></label>
    {error&&<p role="alert" className="ops-error">{error}</p>}<div className="ops-actions"><button type="button" className="ops-button" disabled={busy} onClick={onClose}>Volver</button><button type="button" className="admin-primary" disabled={busy} onClick={()=>void submit()}>Enviar solicitud de activación</button></div></div></PosDialog>;
}

const metricLabels:Record<string,string>={sales_analysed:'Ventas del reporte',revenue:'Ingresos registrados',services:'Servicios',products:'Productos',commissions:'Comisiones generadas',clients_analysed:'Clientes analizados',returning_clients:'Clientes recurrentes',inactive_clients:'Sin visita en 30 días',without_visits:'Sin visitas registradas',clients_in_period:'Clientes atendidos en el período',average_visit_gap_days:'Días promedio entre visitas',benefits_used:'Beneficios realmente canjeados',recovered_clients:'Clientes recuperados mediante atribución',paid_in_period:'Entregas registradas en el período',current_balance:'Saldo acumulado actual',employees_analysed:'Empleados analizados'};
const moneyMetrics=new Set(['revenue','commissions','paid_in_period','current_balance']);
export function CommercialReportView({report}:{report:CommercialReport}){
  return <div className="ops-stack"><dl className="ops-metrics commercial-report-metrics">{Object.entries(report.metrics).map(([key,value])=><Metric key={key} label={metricLabels[key]??key} value={value==null?'No medido':moneyMetrics.has(key)?formatMoney(value):formatCount(value)}/>)}</dl>
    <p className="commercial-muted">{report.observation}</p>
    {!!report.services?.length&&<section className="ops-card ops-stack"><h3>Servicios y productos con mayores ingresos</h3><div className="ops-table-wrap"><table><thead><tr><th>Concepto</th><th>Unidades</th><th>Ingresos</th></tr></thead><tbody>{report.services.map(s=><tr key={`${s.service_id}-${s.name}`}><td>{s.name}</td><td>{formatCount(s.units)}</td><td>{formatMoney(s.revenue)}</td></tr>)}</tbody></table></div></section>}
    {!!report.barbers?.length&&<section className="ops-card ops-stack"><h3>Rendimiento por empleado</h3><div className="ops-table-wrap"><table><thead><tr><th>Empleado</th>{report.module_code==='advanced_commissions'?<><th>Generado en el período</th><th>Entregado en el período</th><th>Saldo actual</th></>:<><th>Unidades</th><th>Ingresos</th><th>Comisiones</th></>}</tr></thead><tbody>{report.barbers.map((b,index)=><tr key={b.id??index}><td>{b.name}</td>{report.module_code==='advanced_commissions'?<><td>{formatMoney(b.generated??0)}</td><td>{formatMoney(b.paid_in_period??0)}</td><td>{formatMoney(b.current_balance??0)}</td></>:<><td>{formatCount(b.units??0)}</td><td>{formatMoney(b.revenue??0)}</td><td>{formatMoney(b.commissions??0)}</td></>}</tr>)}</tbody></table></div></section>}
    {!!report.segments?.length&&<section className="ops-card ops-stack"><h3>Frecuencia registrada</h3>{report.segments.map(s=><p key={s.name}>{s.name}: <strong>{formatCount(s.clients)}</strong></p>)}</section>}
  </div>;
}
function downloadCommercialReport(report:CommercialReport){const cell=(value:unknown)=>{let text=String(value??'');if(typeof value==='string'&&/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
  const rows=[['Reporte NATGOLD',report.module_code],['Desde',report.from],['Hasta',report.to],...Object.entries(report.metrics).map(([key,value])=>[metricLabels[key]??key,value==null?'No medido':value]),['Observación',report.observation]];
  const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'}));const link=document.createElement('a');link.href=url;link.download=`natgold-${report.module_code}-${report.from}-${report.to}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function CommercialReportWorkspace({code,preview=false,enabled=true,onGenerated}:{code:string;preview?:boolean;enabled?:boolean;onGenerated?:()=>void}){
  const [range,setRange]=useState(()=>periodRange('month'));const [report,setReport]=useState<CommercialReport|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const request=useRef<{key:string;id:string}|null>(null);
  async function generate(){if(busy||!enabled)return;setBusy(true);setError('');const key=JSON.stringify([code,range,preview]);if(!request.current||request.current.key!==key)request.current={key,id:crypto.randomUUID()};
    try{const result=await readCommercialReport(code,range.from,range.to,request.current.id,preview);setReport(result);request.current=null;onGenerated?.();}
    catch(e){setError(commercialError(e));}finally{setBusy(false);}}
  return <section className="ops-card ops-stack commercial-report-workspace"><h2>{preview?'Demostración interna con datos autorizados':'Analizar el historial del negocio'}</h2>
    {preview&&<p className="commercial-assurance">Vista privada del desarrollador. No inicia una prueba del cliente ni cuenta como resultado comercial.</p>}
    <DateFilter range={range} onChange={setRange}/><div className="ops-actions"><button type="button" className="admin-primary" disabled={busy||!enabled} onClick={()=>void generate()}>{busy?'Generando reporte…':'Generar reporte'}</button>
      {report&&<button type="button" className="ops-button" onClick={()=>downloadCommercialReport(report)}><Download size={15}/>Descargar reporte CSV</button>}</div>
    {error&&<p role="alert" className="ops-error">{error}</p>}{report&&<><p className="commercial-muted">Período del reporte: {report.from} al {report.to} · Generado: {commercialDate(report.generated_at)}</p><CommercialReportView report={report}/>
      {report.usage&&<p className="commercial-muted">Reportes utilizados: {report.usage.used} de {report.usage.limit} en este período de acceso.</p>}</>}
  </section>;
}

function TrialResultsSection({code,revision}:{code:string;revision:number}){
  const [data,setData]=useState<TrialResults|null>(null);const [error,setError]=useState('');
  useEffect(()=>{let active=true;setData(null);setError('');readTrialResults(code).then(value=>{if(active){setData(value);setError('');}}).catch(e=>{if(active)setError(commercialError(e));});return()=>{active=false;};},[code,revision]);
  return <section className="ops-card ops-stack"><h2>Resultados de tu prueba</h2>{error&&<p role="alert" className="ops-error">{error}</p>}{data?<><p>Reportes generados: <strong>{data.reports_generated}</strong></p>
    {data.trial&&<p className="commercial-muted">{commercialDate(data.trial.started_at)} — {commercialDate(data.trial.ends_at)}</p>}
    {data.last_report?<><h3>Último análisis guardado</h3><p className="commercial-muted">Período: {data.last_report.from} al {data.last_report.to}. Esta información se conserva después del vencimiento.</p><CommercialReportView report={data.last_report}/></>:<p>Todavía no se han generado reportes durante esta prueba.</p>}
    <p className="commercial-muted">{data.note}</p></>:!error&&<p role="status">Consultando los resultados registrados…</p>}</section>;
}

export function CommercialNotificationButton({revision}:{revision:number}){
  const [unread,setUnread]=useState(0);useEffect(()=>{let active=true;readCommercialNotifications().then(value=>{if(active)setUnread(value.unread);}).catch(()=>{});return()=>{active=false;};},[revision]);
  return <a className="commercial-notification-button" href="#impulsa/notificaciones" aria-label={`Seguimiento de módulos${unread?` · ${unread} sin leer`:''}`}><Bell size={18}/>{unread>0&&<span>{unread}</span>}</a>;
}

export function CommercialCenter({revision,onChanged,section,active=true}:{revision:number;onChanged:()=>void;section?:string;active?:boolean}){
  const [data,setData]=useState<CommercialCenterData|null>(null);const [notifications,setNotifications]=useState<Notifications>({unread:0,items:[]});const [error,setError]=useState('');const [notice,setNotice]=useState('');const [attempt,setAttempt]=useState(0);
  const [trial,setTrial]=useState<CommercialModule|null>(null);const [preview,setPreview]=useState<CommercialModule|null>(null);const [purchase,setPurchase]=useState<CommercialModule|null>(null);const [busy,setBusy]=useState(false);
  const [preferences,setPreferences]=useState({email_opt_in:false,whatsapp_opt_in:false});const clock=useCommercialClock(data?.server_time??'',active);
  useEffect(()=>{if(!active)return;let current=true;setError('');Promise.all([readCommercialCenter(),readCommercialNotifications()]).then(([center,messages])=>{if(current){setData(center);setPreferences(center.notification_preferences);setNotifications(messages);}}).catch(e=>{if(current)setError(commercialError(e));});return()=>{current=false;};},[revision,attempt,active]);
  useEffect(()=>{if(active&&data&&section==='notificaciones')requestAnimationFrame(()=>document.getElementById('commercial-notifications')?.scrollIntoView({block:'start',behavior:'auto'}));},[active,data,section]);
  function changed(message:string){setNotice(message);setAttempt(n=>n+1);notifyCommercialChange();onChanged();}
  const selected=data?.modules.find(m=>m.code===section);const history=data?.history.find(m=>m.code===section);const state=selected?.state==='trial_active'&&selected.trial_ends_at&&Date.parse(selected.trial_ends_at)<=clock?'trial_expired':selected?.state;
  const canOperate=!!selected?.has_access&&(state==='purchased'||state==='trial_active');
  async function savePreferences(){if(busy)return;setBusy(true);setError('');try{await panelRpc('save_commercial_notification_preferences',{p_email:preferences.email_opt_in,p_whatsapp:preferences.whatsapp_opt_in});setNotice('Preferencias guardadas. El envío externo sigue pendiente de integración y autorización.');}catch(e){setError(commercialError(e));}finally{setBusy(false);}}
  return <div className="commercial ops ops-stack">{error&&<p className="ops-error" role="alert">{error}</p>}{notice&&<p className="ops-success" role="status">{notice}</p>}
    {!data?!error&&<p role="status">Consultando herramientas y acceso del negocio…</p>:<>
      <section className="commercial-base"><CheckCircle2 size={22}/><div><strong>{data.business.base_plan_name} · {formatMoney(data.business.base_plan_price)}</strong><p>Tu caja, clientes, comisiones, pagos y resumen diario siguen disponibles. Las pruebas son adicionales y no generan cobros automáticos.</p></div></section>
      {section&&section!=='notificaciones'?<>
        <a className="commercial-back" href="#impulsa">Volver a Impulsa tu negocio</a>
        {selected||history?<>
          <section className="ops-card ops-stack"><h2>{selected?.name??history?.name}</h2>{state==='trial_expired'||!selected&&history?.state==='trial_expired'?<><h3>Tu prueba ha finalizado</h3><p>Las operaciones adicionales están bloqueadas. Se conservan los datos, las configuraciones y los resultados de la prueba.</p></>:selected&&<><p>{selected.description}</p><TrialProgress module={selected} now={clock}/></>}
            {selected&&<><CommercialPrice terms={selected.conversion_terms}/><ul>{selected.licensed_features.map(feature=><li key={feature}>{selected.feature_labels[feature]??feature}</li>)}</ul>
              {state!=='purchased'&&selected.development_status==='production_ready'&&<button type="button" className="admin-primary" onClick={()=>setPurchase(selected)}>Solicitar activación del módulo</button>}</>}
            <a className="ops-button" href="#inicio">Continuar con mi paquete básico</a>
          </section>
          {canOperate&&selected?.licensed_features.some(f=>['commercial_reports','crm_insights','commission_insights'].includes(f))&&<CommercialReportWorkspace key={selected.code} code={selected.code} onGenerated={()=>setAttempt(n=>n+1)}/>}
          {canOperate&&selected?.licensed_features.includes('extended_sales_analysis')&&<a className="ops-button" href="#ventas">Abrir ventas: semana y mes</a>}
          {(selected?.trial_used||history?.trial_started_at)&&<TrialResultsSection code={section} revision={revision+attempt}/>}
        </>:<section className="ops-card"><h2>Herramienta no disponible</h2><p>Solo se muestran herramientas preparadas y autorizadas para este negocio.</p></section>}
      </>:<>
        <div className="commercial-intro"><Sparkles size={24}/><div><h2>Herramientas para el siguiente paso de tu negocio</h2><p>Revisa sus funciones y decide si quieres probarlas. Mirar una vista previa no activa ninguna prueba.</p></div></div>
        {!data.modules.length&&<section className="ops-card"><h3>Las herramientas aparecerán cuando estén listas</h3><p>El administrador de plataforma debe preparar y autorizar cada oferta antes de presentarla aquí.</p></section>}
        <div className="commercial-grid">{data.modules.map(module=>{const Icon=icons[module.icon as keyof typeof icons]??Gift;const effective=module.state==='trial_active'&&module.trial_ends_at&&Date.parse(module.trial_ends_at)<=clock?'trial_expired':module.state;
          return <article className="commercial-card" key={module.code} aria-label={module.name}><div className="commercial-card-heading"><span className="commercial-icon"><Icon size={22}/></span><span className={`commercial-state commercial-state-${effective}`}>{module.development_status==='demo_ready'?'Vista previa':commercialStates[effective]}</span></div>
            <h3>{module.name}</h3><p>{module.description}</p><p className="commercial-problem">{module.problem}</p><ul className="commercial-benefits">{module.benefits.map(benefit=><li key={benefit}><CheckCircle2 size={13}/>{benefit}</li>)}</ul>
            <details><summary>Funciones incluidas</summary><ul>{module.offered_features.map(feature=><li key={feature}>{module.feature_labels[feature]??feature}</li>)}</ul></details>
            <CommercialPrice terms={module.conversion_terms}/><TrialProgress module={module} now={clock}/>
            {data.usage.filter(u=>u.module_code===module.code).map(u=><small className="commercial-usage" key={u.resource}>{resourceLabels[u.resource]??u.resource}: {u.used} de {module.usage_limits[u.resource]??0} utilizados</small>)}
            <div className="commercial-card-actions"><button type="button" className="ops-button" onClick={()=>setPreview(module)}>Ver vista previa</button>
              {module.trial_available&&effective==='available'&&<button type="button" className="admin-primary" onClick={()=>setTrial(module)}>Probar gratis durante {module.trial_duration_days} días</button>}
              {module.has_access&&['trial_active','purchased'].includes(effective)&&<a className="admin-primary" href={`#impulsa/${module.code}`}>Abrir herramienta<ArrowRight size={15}/></a>}
              {module.trial_used&&<a className="ops-button" href={`#impulsa/${module.code}`}>Resultados de tu prueba</a>}
              {module.development_status==='production_ready'&&effective!=='purchased'&&<button type="button" className="ops-button" onClick={()=>setPurchase(module)}>Solicitar activación del módulo</button>}
            </div>
            {data.requests.some(r=>r.module_code===module.code&&r.status==='pending')&&<p className="commercial-muted">Solicitud de contratación pendiente de revisión.</p>}
          </article>;
        })}</div>
        {!!data.history.length&&<section className="ops-card ops-stack"><h2>Historial de acceso</h2>{data.history.map(item=><p key={item.code}><a className="commercial-back" href={`#impulsa/${item.code}`}>{item.name}</a> · {commercialStates[item.state]}{item.trial_ends_at&&` · Fin de prueba: ${commercialDate(item.trial_ends_at)}`}</p>)}</section>}
      </>}
      <section id="commercial-notifications" className="ops-card ops-stack"><h2>Seguimiento de tus módulos</h2>{!notifications.items.length&&<p>No hay notificaciones de pruebas todavía.</p>}{notifications.items.map(item=><article className="commercial-notice" key={item.id}><strong>{item.title}</strong><small>{commercialDate(item.due_at)}</small><p>{item.body}</p>{!item.read_at&&<button type="button" className="ops-button" onClick={()=>{void markCommercialNotification(item.id).then(()=>changed('Notificación marcada como leída.')).catch(e=>setError(commercialError(e)));}}>Marcar como leída</button>}</article>)}</section>
      <section className="ops-card ops-stack"><h2>Preferencias de seguimiento</h2><p className="commercial-muted">Los avisos dentro del panel están disponibles. Las integraciones externas están pendientes; estas preferencias no envían mensajes.</p>
        <label className="ops-check"><input type="checkbox" checked={preferences.email_opt_in} onChange={e=>setPreferences(p=>({...p,email_opt_in:e.target.checked}))}/>Autorizar futuros avisos de mis módulos por correo</label>
        <label className="ops-check"><input type="checkbox" checked={preferences.whatsapp_opt_in} onChange={e=>setPreferences(p=>({...p,whatsapp_opt_in:e.target.checked}))}/>Autorizar futuros avisos de mis módulos por WhatsApp</label>
        <button type="button" className="ops-button" disabled={busy} onClick={()=>void savePreferences()}>Guardar preferencias de seguimiento</button>
      </section>
    </>}
    {trial&&<TrialConfirmation module={trial} onClose={()=>setTrial(null)} onStarted={()=>{setTrial(null);changed('Prueba iniciada con las fechas del servidor. No se realizó ningún cobro.');}}/>}
    {preview&&<PosDialog title={`Vista previa de ${preview.name}`} onClose={()=>setPreview(null)}><div className="commercial ops-stack"><p>{preview.preview}</p><h3>Funciones incluidas</h3><ul>{preview.offered_features.map(feature=><li key={feature}>{preview.feature_labels[feature]??feature}</li>)}</ul><p>{preview.conditions}</p><p className="commercial-assurance">Esta vista previa no inicia la prueba ni utiliza servicios externos.</p><button type="button" className="ops-button" onClick={()=>setPreview(null)}>Cerrar vista previa</button></div></PosDialog>}
    {purchase&&<PurchaseDialog code={purchase.code} name={purchase.name} terms={purchase.conversion_terms} onClose={()=>setPurchase(null)} onRequested={()=>{setPurchase(null);changed('Solicitud registrada. La activación será confirmada manualmente por plataforma.');}}/>}
  </div>;
}
