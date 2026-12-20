import {ArrowRight,Check,LoaderCircle} from 'lucide-react';
import {formatMoney} from './operations';
import type {CheckoutIssue} from './quickSaleValidation';

type GuideAction={kind:'browse'|'issue'|'checkout'|'check'|'reload'|'review'|'receipt';label:string;issue?:CheckoutIssue};
type GuideState={hasItems:boolean;issues:CheckoutIssue[];total:number;canCheckout:boolean;busy:boolean;pending:boolean;confirmed:boolean;voided:boolean;
  loading:boolean;catalogUnavailable:boolean;catalogError:string;blockedReason:string;error:string};
type Guidance={step:number;title:string;description:string;action?:GuideAction;waiting?:boolean};

function guidance(state:GuideState):Guidance {
  const review=state.issues.find(issue=>!['payment','received','loading','catalog','migration'].includes(issue.id));
  const step=state.hasItems?(review?1:2):0;
  if(state.blockedReason)return {step,title:'Revisa la venta antes de continuar',description:state.blockedReason};
  if(state.confirmed)return {step:3,title:state.voided?'El cobro fue anulado':'Venta registrada',description:state.voided?'Puedes consultar el registro original o iniciar otra venta.':'El recibo está disponible. Puedes preparar la siguiente venta.',action:{kind:'receipt',label:'Ir al recibo'}};
  if(state.busy)return {step:state.pending?2:step,title:'Guardando la operación',description:'Espera la confirmación antes de continuar.',waiting:true};
  if(state.pending)return {step:2,title:'Confirma el resultado del cobro',description:'Consulta si la venta quedó registrada antes de preparar otro cobro.',action:{kind:'check',label:'Consultar resultado'}};
  if(state.loading)return {step,title:'Preparando caja',description:'Cargando artículos y tarifas para comenzar.',waiting:true};
  if(state.catalogUnavailable||state.catalogError)return {step,title:'Revisa la disponibilidad de caja',description:'Actualiza el catálogo para continuar. Si el aviso persiste, consulta al administrador.',action:{kind:'reload',label:'Actualizar caja'}};
  if(state.error)return {step,title:'Revisa el aviso del cobro',description:state.error,action:{kind:'review',label:'Revisar aviso'}};
  if(!state.hasItems)return {step:0,title:'Agrega un servicio o producto',description:'Busca en el catálogo para empezar. Identificar al cliente es opcional.',action:{kind:'browse',label:'Buscar artículos'}};
  if(review)return {step:1,title:'Completa los detalles',description:review.message,action:{kind:review.action?'issue':'review',label:'Ir al dato pendiente',issue:review}};
  const payment=state.issues.find(issue=>issue.id==='payment'||issue.id==='received');
  if(payment)return {step:2,title:'Completa el cobro',description:payment.message,action:{kind:'issue',label:'Completar dato de cobro',issue:payment}};
  if(state.canCheckout)return {step:2,title:'Lista para cobrar',description:`Revisa el total de ${formatMoney(state.total)} y registra la venta cuando recibas el pago.`,action:{kind:'checkout',label:'Ir a cobrar'}};
  return {step,title:'Revisa el resumen de venta',description:'Comprueba los datos pendientes antes de registrar el cobro.',action:{kind:'review',label:'Revisar resumen'}};
}

export function QuickSaleGuide({state,onAction}:{state:GuideState;onAction:(action:GuideAction)=>void}) {
  const guide=guidance(state);const labels=['Artículos','Detalles','Cobro'];
  return <section className="quick-guide" aria-label="Guía de venta">
    <div className="quick-guide-header"><strong>Guía de venta <span>· {guide.step===3?'Completada':`Paso ${guide.step+1} de 3`}</span></strong>
      <ol aria-label="Pasos de la venta">{labels.map((label,index)=><li key={label} data-state={index<guide.step?'complete':index===guide.step?'current':'pending'} aria-current={index===guide.step?'step':undefined}>
        <span aria-hidden="true">{index<guide.step?<Check size={11}/>:index+1}</span>{label}</li>)}</ol>
    </div>
    <div className="quick-guide-content"><div role="status" aria-live="polite" aria-atomic="true"><h2>{guide.waiting&&<LoaderCircle className="quick-guide-spinner" size={14} aria-hidden="true"/>}{guide.title}</h2><p>{guide.description}</p></div>
      {guide.action&&<button type="button" className="ops-button" onClick={()=>guide.action&&onAction(guide.action)}>{guide.action.label}<ArrowRight size={13} aria-hidden="true"/></button>}
    </div>
  </section>;
}
