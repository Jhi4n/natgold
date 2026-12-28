import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, BadgeCheck, CalendarDays, Check, CheckCircle2, Coffee, FilePenLine, History, Lightbulb, Package, Plus, Scissors, Search, ShoppingCart, Sparkles, Star, UserRound, ArrowLeftRight, Pencil, X } from 'lucide-react';
import { ClientSearch, ChannelOptions } from './ServiceDesk';
import { readContent,offerTime } from './content';
import type { Offer } from './content';
import { readPublicGoldCampaign } from './GoldCampaignApi';
import { getClientHistory,formatMoney,formatSaleDate,operationError } from './operations';
import type { Channel,Client,ClientHistory,Payment } from './operations';
import type { CatalogBarber,SaleOrder } from './commerce';
import { SaleDetailDrawer } from './SaleDetailDrawer';
import { ConfigureItemDialog,DraftsDialog,PosDialog,QuickCustomerDialog } from './QuickSaleDialogs';
import { QuickSaleCart } from './QuickSaleCart';
import { QuickSaleReceipt } from './QuickSaleReceipt';
import { QuickSaleGuide } from './QuickSaleGuide';
import { ComboShowcase } from './ComboShowcase';
import {TipDistribution} from './TipDistribution';
import { posCategories,readPosCatalog,readPosDrafts,readPosRecent,recordPosSale,removePosDraft,savePosDraft,findPosOrder,cancelSaleAttempt } from './quickSaleApi';
import type { CartLine,PosCatalog,PosCheckout,PosItem,SaleDraft,SaleDraftPayload,TipAllocation } from './quickSaleApi';
import { cartTotals,categoryOf,comboTier,configuredPrice,includesItem,moneyCents,normalizeSearch,resolvedMode,validAmount } from './quickSaleModel';
import { saleSuggestions,suggestedPrice,upgradeContents } from './quickSaleSuggestions';
import type {SaleSuggestion} from './quickSaleSuggestions';
import { checkoutError,checkoutIssues } from './quickSaleValidation';
import type { CheckoutIssue } from './quickSaleValidation';
import {usePosRecovery} from './posRecovery';
import type {RecoveredSale} from './posRecovery';
import './quick-sale.css';
import {ClientEnrichmentSuggestion,ClientWelcome} from './ClientProfile';

type PendingCheckout={id:string;checkout:PosCheckout;snapshot:SaleDraftPayload};
const categoryIcons={combos:Sparkles,cuts:Scissors,beard:UserRound,treatments:Sparkles,extras:Plus,drinks:Coffee,snacks:Package,other:Package};
const errorText=(e:unknown,fallback:string)=>operationError(e,fallback,'panel-caja-rapida.sql');
function readPending(key:string):PendingCheckout|null {
  try{const value=JSON.parse(sessionStorage.getItem(key)??'null');
    return typeof value?.id==='string' && Array.isArray(value?.snapshot?.lines) && value.snapshot.lines.length<=20
      && Array.isArray(value?.checkout?.lines)?value:null;
  }catch{return null;}
}
function BarberMark({barber}:{barber:CatalogBarber}) {
  const [broken,setBroken]=useState(false);
  return <span className="quick-avatar" aria-hidden="true">{barber.photo_url&&!broken?<img src={barber.photo_url} alt="" onError={()=>setBroken(true)}/>
    :barber.name.split(/\s+/).slice(0,2).map(n=>n[0]).join('')}</span>;
}
export function QuickSalePage({owner,revision,onChanged,campaignAllowed=true,currentUser,active=true,historyAllowed=owner}:{owner:boolean;revision:number;onChanged:()=>void;campaignAllowed?:boolean;currentUser:string;active?:boolean;historyAllowed?:boolean}) {
  const storageKey='natgold-pos-pending:'+currentUser;
  const recovery=usePosRecovery(currentUser);
  const [pending,setPending]=useState<PendingCheckout|null>(()=>recovery.initial?.pending??readPending(storageKey));
  const initial=pending?.snapshot??recovery.initial?.payload;
  const [catalog,setCatalog]=useState<PosCatalog|null>(null);const [catalogError,setCatalogError]=useState('');
  const [loading,setLoading]=useState(true);const [attempt,setAttempt]=useState(0);
  const [lines,setLines]=useState<CartLine[]>(initial?.lines??[]);const [client,setClient]=useState<Client|null>(initial?.client??null);
  const [barberId,setBarberId]=useState(initial?.barberId??'');
  const [payment,setPayment]=useState<Payment>(initial?.payment??'cash');const [channel,setChannel]=useState<Channel>(initial?.channel??'unknown');
  const [tip,setTip]=useState(initial?.tip??'');const [received,setReceived]=useState(pending?.checkout.received==null?recovery.initial?.received??'':String(pending.checkout.received));
  const [tipAllocations,setTipAllocations]=useState<TipAllocation[]>(initial?.tipAllocations??[]);
  const [reference,setReference]=useState(initial?.reference??'');const [note,setNote]=useState(initial?.note??'');
  const [query,setQuery]=useState('');const [category,setCategory]=useState('combos');const [message,setMessage]=useState('');const [error,setError]=useState('');
  const [inlineComboId,setInlineComboId]=useState<string|null>(null);
  const [highlightedIssue,setHighlightedIssue]=useState<string|null>(null);
  const [offers,setOffers]=useState<Offer[]>([]);const [clientHistory,setClientHistory]=useState<ClientHistory|null>(null);
  const [busy,setBusy]=useState(false);const saving=useRef(false);
  const [customerDialog,setCustomerDialog]=useState<'new'|'edit'|null>(null);const [customerQuery,setCustomerQuery]=useState('');const [customerSeed,setCustomerSeed]=useState('');const [customerSearchKey,setCustomerSearchKey]=useState(0);const [configured,setConfigured]=useState<{item:PosItem;line?:CartLine;replace?:string;extra?:boolean;choices?:Record<string,string>}|null>(null);
  const [choosingClient,setChoosingClient]=useState(false);const [reassigning,setReassigning]=useState(false);
  const [resolvingAttempt,setResolvingAttempt]=useState(false);
  const [cancellingSale,setCancellingSale]=useState(false);
  const [includedWarning,setIncludedWarning]=useState<PosItem|null>(null);
  const [upgradeWarning,setUpgradeWarning]=useState<SaleSuggestion|null>(null);
  const [drafts,setDrafts]=useState<SaleDraft[]>([]);const [draftError,setDraftError]=useState('');const [draftFilter,setDraftFilter]=useState<'draft'|'pending'|null>(null);
  const [draftTotals,setDraftTotals]=useState<{pending?:number;draft?:number}>({});
  const [activeDraft,setActiveDraft]=useState<SaleDraft|null>(recovery.initial?.draft??null);const [recent,setRecent]=useState<SaleOrder[]>([]);const [recentError,setRecentError]=useState('');
  const draftIdentity=useRef<string|null>(null);
  const [receipt,setReceipt]=useState<SaleOrder|null>(null);const [detail,setDetail]=useState<SaleOrder|null>(null);
  const [lastReceipt,setLastReceipt]=useState<SaleOrder|null>(null);const [autoReceipt,setAutoReceipt]=useState(false);
  const [goldActive,setGoldActive]=useState(false);const [gold,setGold]=useState(recovery.initial?.gold??false);
  const [transition,setTransition]=useState<(()=>void)|null>(null);const [cartOpen,setCartOpen]=useState(false);
  const [dismissedSuggestions,setDismissedSuggestions]=useState('');
  const searchRef=useRef<HTMLInputElement>(null);const recentRef=useRef<HTMLElement>(null);const cartRef=useRef<HTMLElement>(null);const customerRef=useRef<HTMLElement>(null);
  const items=catalog?.services.filter(s=>s.active)??[];const barbers=catalog?.barbers.filter(b=>b.active)??[];
  const methods=catalog?.payment_methods??[];const totals=cartTotals(lines,items,barbers);
  const locked=busy||loading||!!catalogError||pending!==null||recovery.takenOver;
  const canCancel=!busy&&!pending&&!recovery.takenOver;
  const issues=pending?[]:checkoutIssues({lines,items:catalog?.services??[],barbers:catalog?.barbers??[],owner,payment,methods,tip,received,
    ready:!!catalog?.pos_ready,loading,catalogError});
  const conflicts=issues.filter(issue=>issue.id.startsWith('included:')&&issue.lineId).map(issue=>issue.lineId!);
  const tipsRequired=catalog?.checkout_api==='complete_sale'&&Number(tip)>0;
  if(!pending&&tipsRequired&&(tipAllocations.length===0||tipAllocations.some(row=>!barbers.some(b=>b.id===row.barberId)||!validAmount(row.amount)||Number(row.amount)<=0)
    ||new Set(tipAllocations.map(row=>row.barberId)).size!==tipAllocations.length||tipAllocations.reduce((sum,row)=>sum+moneyCents(Number(row.amount||0)),0)!==moneyCents(Number(tip))))
    issues.push({id:'tip-distribution',message:'Asigna la propina completa a los empleados, sin repetir destinatarios.',action:'tip',actionLabel:'Revisar reparto de propina'});
  const validTip=tip===''||validAmount(tip);const due=totals.revenue+(validTip?moneyCents(Number(tip||0)):0);
  const canCheckout=!recovery.error&&!recovery.takenOver&&(!!pending||lines.length>0&&issues.length===0);
  const canMarkGold=campaignAllowed&&goldActive&&!!client&&lines.some(l=>items.find(i=>i.id===l.serviceId)?.item_kind!=='product'&&Number(l.amount)>0);

  useEffect(()=>{let current=true;setLoading(true);setCatalogError('');
    readPosCatalog().then(value=>{if(!current)return;setCatalog(value);setPayment(p=>value.payment_methods.includes(p)?p:value.payment_methods[0]??'cash');
      if(value.barbers.filter(b=>b.active).length===1)setBarberId(previous=>previous||value.barbers.find(b=>b.active)!.id);
    }).catch(e=>{if(current)setCatalogError(errorText(e,'No se pudo cargar el catálogo.'));}).finally(()=>{if(current)setLoading(false);});
    return()=>{current=false;};
  },[revision,attempt]);
  useEffect(()=>{let current=true;setDraftError('');setRecentError('');
    readPosDrafts().then(value=>{if(current){setDrafts(value.drafts);setDraftTotals({pending:value.pending_total,draft:value.draft_total});}}).catch(e=>{if(current)setDraftError(errorText(e,'No se pudieron consultar las ventas guardadas.'));});
    readPosRecent().then(rows=>{if(current)setRecent(rows);}).catch(e=>{if(current)setRecentError(errorText(e,'No se pudo consultar el historial de hoy.'));});
    return()=>{current=false;};
  },[revision,attempt,catalog?.checkout_api]);
  useEffect(()=>{let current=true;
    readContent().then(({data})=>{if(current)setOffers(data.offers);}).catch(()=>{});
    readPublicGoldCampaign().then(c=>{if(current)setGoldActive(c?.status==='active');}).catch(()=>{});
    return()=>{current=false;};
  },[revision]);
  useEffect(()=>{let current=true;setClientHistory(null);if(client&&historyAllowed)getClientHistory(client.id).then(h=>{if(current)setClientHistory(h);}).catch(()=>{});
    return()=>{current=false;};},[client?.id,historyAllowed,revision]);
  useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(lines.length||pending){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[lines.length,pending]);
  useEffect(()=>{if(!message)return;const timer=window.setTimeout(()=>setMessage(''),4500);return()=>window.clearTimeout(timer);},[message]);
  const persisted=JSON.stringify({payload:{client,barberId,lines,payment,channel,tip,reference,note,tipAllocations},received,draft:activeDraft,gold,pending});
  useEffect(()=>{if(!recovery.takenOver)recovery.save(JSON.parse(persisted));},[persisted,recovery.id,recovery.save,recovery.takenOver]);
  useEffect(()=>{if(!receipt||!active)return;
    const frame=requestAnimationFrame(()=>{cartRef.current?.querySelector<HTMLHeadingElement>('#quick-receipt-title')?.focus({preventScroll:true});
      if(window.matchMedia('(max-width:760px)').matches)cartRef.current?.scrollIntoView({block:'start',behavior:'smooth'});});
    return()=>cancelAnimationFrame(frame);
  },[receipt?.id,active]);
  function clearPending(){setPending(null);try{sessionStorage.removeItem(storageKey);}catch{/* Session storage can be disabled. */}}
  function snapshot():SaleDraftPayload{return {client,barberId,lines,payment,channel,tip,reference,note,tipAllocations};}
  function clearSale(){resetCustomerSearch();recovery.clear();setLines([]);setClient(null);setTip('');setTipAllocations([]);setReceived('');setReference('');setNote('');setChannel('unknown');setPayment(methods.includes('cash')?'cash':methods[0]??'cash');setGold(false);setError('');setReceipt(null);setInlineComboId(null);setHighlightedIssue(null);setQuery('');setCategory('combos');setActiveDraft(null);draftIdentity.current=null;setCartOpen(false);clearPending();}
  function recoverSale(entry:RecoveredSale){if(pending)return;requestTransition(()=>{clearSale();recovery.recover(entry);const p=entry.payload;setLines(p.lines);setClient(p.client);setBarberId(p.barberId);setPayment(p.payment);setChannel(p.channel);setTip(p.tip);setReference(p.reference);setNote(p.note);setReceived(entry.received);setTipAllocations(p.tipAllocations??[]);setActiveDraft(entry.draft);setGold(entry.gold);setPending(entry.pending);setMessage('Venta recuperada. Revisa los datos antes de continuar.');});}
  function requestTransition(next:()=>void){if(lines.length||client||tip||note){setTransition(()=>next);}else next();}
  function startNewSale(){requestTransition(()=>{clearSale();requestAnimationFrame(()=>searchRef.current?.focus());});}
  function cancelCurrentSale(){if(!canCancel||saving.current)return;clearSale();setBarberId(barbers.length===1?barbers[0].id:'');setDismissedSuggestions('');setCancellingSale(false);setMessage('Venta cancelada. Puedes iniciar una nueva.');requestAnimationFrame(()=>searchRef.current?.focus());}
  function confirmSale(order:SaleOrder){clearSale();setReceipt(order);setLastReceipt(order);setAutoReceipt(items.some(item=>item.combo_tier!=null));setMessage('');onChanged();}
  function patchLine(id:string,patch:Partial<CartLine>){if(locked)return;setLines(rows=>rows.map(l=>l.id===id?{...l,...patch}:l));setError('');}
  function selectBarber(id:string){if(locked)return;setBarberId(id);setError('');}
  function newCustomer(query=''){setCustomerSeed(query.trim());setChoosingClient(false);setCustomerDialog('new');}
  function resetCustomerSearch(){setCustomerQuery('');setCustomerSeed('');setCustomerSearchKey(k=>k+1);}
  function chooseClient(){if(locked)return;setChoosingClient(true);requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('dialog[aria-label="Elegir cliente"] input')?.focus());}
  function selectLineBarber(line:CartLine,id:string){if(locked)return;patchLine(line.id,{barberId:id});if(!barberId)setBarberId(id);}
  function focusCart(selector:string){setCartOpen(true);requestAnimationFrame(()=>{const target=cartRef.current?.querySelector<HTMLElement>(selector);
    (target??cartRef.current)?.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});target?.focus({preventScroll:true});});}
  function resolveIssue(issue:CheckoutIssue){
    if(issue.action==='reload'){setAttempt(n=>n+1);return;}if(locked)return;
    setHighlightedIssue(issue.id);
    const line=lines.find(l=>l.id===issue.lineId);const item=line&&items.find(i=>i.id===line.serviceId);
    if(issue.action==='edit'&&line&&item){setConfigured({item,line});return;}
    if(issue.action==='clear_seller'&&line){patchLine(line.id,{barberId:''});return;}
    if(issue.action==='quantity'&&line){patchLine(line.id,{quantity:1});return;}
    setCartOpen(true);requestAnimationFrame(()=>{
      const target=issue.action==='barber'?document.getElementById(`quick-barber-${issue.lineId}`)
        :issue.action==='received'?document.getElementById('quick-cash-received'):issue.id==='tip-distribution'?cartRef.current?.querySelector<HTMLElement>('.quick-tip-distribution select:not(:disabled), .quick-tip-distribution button:not(:disabled)'):issue.action==='tip'?document.getElementById('quick-tip')
        :issue.action==='payment'?cartRef.current?.querySelector<HTMLElement>('.quick-payments button'):document.getElementById(`quick-line-${issue.lineId}`);
      target?.scrollIntoView({block:'nearest',behavior:'smooth'});target?.focus({preventScroll:true});
    });
  }
  function putLine(item:PosItem,amount:string,choices:Record<string,string>,itemNote:string,promotionId:string,extra=false,replaceId?:string,upgrade=false){
    if(locked)return;const target=replaceId?lines.find(l=>l.id===replaceId):undefined;
    if(!target&&totals.units>=20){setError('Esta venta admite hasta 20 artículos.');return;}
    const line:CartLine={id:target?.id??crypto.randomUUID(),serviceId:item.id,barberId:target?.barberId??barberId,
      amount,quantity:target?.quantity??1,choices,note:itemNote,promotionId,asExtra:extra};
    setLines(rows=>{if(target){const remaining=upgrade?upgradeContents(rows,items,target,item,choices).remaining:rows;return remaining.map(l=>l.id===target.id?line:l);}
      const same=rows.find(l=>l.serviceId===line.serviceId&&l.barberId===line.barberId&&l.amount===line.amount&&l.promotionId===promotionId
        &&l.asExtra===extra&&l.note===itemNote&&JSON.stringify(l.choices)===JSON.stringify(choices));
      return same?rows.map(l=>l.id===same.id?{...l,quantity:l.quantity+1}:l):[...rows,line];});
    setConfigured(null);setInlineComboId(null);setError('');setReceipt(null);setMessage(upgrade?`Mejora aplicada: ${item.name}.`:`${item.name} agregado a la venta.`);
  }
  function lostUpgradeChoices(suggestion:SaleSuggestion){const source=lines.find(line=>line.id===suggestion.lineId);const original=items.find(item=>item.id===source?.serviceId);
    return Object.entries(source?.choices??{}).filter(([key,value])=>!suggestion.item.combo_definition?.groups.some(group=>group.key===key&&group.options.some(option=>option.key===value))).map(([key,value])=>{
      const group=original?.combo_definition?.groups.find(row=>row.key===key);return `${group?.label??key}: ${group?.options.find(option=>option.key===value)?.label??value}`;});
  }
  function upgradeSale(suggestion:SaleSuggestion,confirmed=false){if(locked)return;const source=lines.find(line=>line.id===suggestion.lineId);if(!source)return;
    const price=suggestedPrice(suggestion.item,barbers.find(person=>person.id===source.barberId));
    if(suggestion.item.combo_tier==null||price.cents==null||price.reference){setConfigured({item:suggestion.item,replace:source.id,choices:suggestion.choices});return;}
    if(!confirmed&&lostUpgradeChoices(suggestion).length){setUpgradeWarning(suggestion);return;}
    const choices=suggestion.choices??{};putLine(suggestion.item,String(price.cents/100),choices,source.note,'',source.asExtra,source.id,true);
    if(suggestion.item.combo_definition?.groups.some(group=>!group.options.some(option=>option.key===choices[group.key]))){setCategory('combos');setQuery('');setInlineComboId(source.id);}
  }
  function addItem(item:PosItem,extra=false){if(locked)return;
    if(!extra&&lines.some(l=>{const combo=items.find(i=>i.id===l.serviceId);return combo&&includesItem(combo,l.choices,item);})){setIncludedWarning(item);return;}
    const price=configuredPrice(item,barbers.find(b=>b.id===barberId));
    if(price==null||resolvedMode(item)!=='fixed'||item.combo_definition?.groups.length){setConfigured({item,extra});return;}
    putLine(item,String(price),{},'','',extra);
  }
  async function saveDraft(status:SaleDraft['status']){if(saving.current||!lines.length||pending)return;
    saving.current=true;setBusy(true);setError('');
    try{const id=activeDraft?.id??(draftIdentity.current??=crypto.randomUUID());await savePosDraft(id,activeDraft?.revision??null,status,snapshot());clearSale();setMessage(status==='pending'?'Venta pendiente guardada.':'Borrador guardado.');setAttempt(n=>n+1);}
    catch(e){setError(errorText(e,'No se pudo guardar la venta. El carrito se conserva.'));}finally{saving.current=false;setBusy(false);}
  }
  function restoreDraft(d:SaleDraft){if(pending)return;const apply=()=>{clearSale();const p=d.payload;setClient(p.client);setBarberId(p.barberId);setLines(p.lines);
    setPayment(p.payment);setChannel(p.channel);setTip(p.tip);setTipAllocations(p.tipAllocations??[]);setReference(p.reference);setNote(p.note);setActiveDraft(d);setDraftFilter(null);setMessage('Venta recuperada. Revisa los importes antes de cobrar.');};
    if(activeDraft?.id===d.id){setDraftFilter(null);return;}setDraftFilter(null);requestTransition(apply);
  }
  async function deleteDraft(d:SaleDraft){if(saving.current)return;saving.current=true;setBusy(true);setDraftError('');
    try{await removePosDraft(d.id,d.revision);if(activeDraft?.id===d.id)setActiveDraft(null);setAttempt(n=>n+1);}
    catch(e){setDraftError(errorText(e,'No se pudo eliminar el borrador.'));}finally{saving.current=false;setBusy(false);}
  }
  async function submit(){if(saving.current||!canCheckout)return;
    if(!pending&&lines.some(l=>l.promotionId&&!offers.some(o=>o.id===l.promotionId&&offerTime(o.ends)>Date.now()))){setError('Una promoción venció. Revisa el artículo antes de cobrar.');return;}
    saving.current=true;setBusy(true);setError('');
    const request=pending??{id:crypto.randomUUID(),snapshot:snapshot(),checkout:{client_id:client?.id??null,payment_method:payment,channel,gold_eligible:canMarkGold&&gold,
      tip:Number(tip||0),tip_allocations:Number(tip)>0?tipAllocations.map(row=>({barber_id:row.barberId,amount:Number(row.amount)})):[],received:payment==='cash'?Number(received):null,reference:payment==='cash'?'':reference,note,draft_id:activeDraft?.id??draftIdentity.current,draft_revision:activeDraft?.revision??(draftIdentity.current?1:null),
      lines:lines.flatMap(line=>Array.from({length:line.quantity},()=>({service_id:line.serviceId,barber_id:line.barberId||null,
        amount:Number(line.amount),promotion_id:line.promotionId||null,choices:line.choices,note:line.note,as_extra:line.asExtra})))}};
    if(!recovery.save({payload:request.snapshot,received,draft:activeDraft,gold,pending:request})){saving.current=false;setBusy(false);return;}
    setPending(request);try{sessionStorage.setItem(storageKey,JSON.stringify(request));}catch{/* Durable recovery already stored the request. */}
    try{const order=await recordPosSale(request.id,request.checkout);confirmSale(order);}
    catch(e){const definite=e&&typeof e==='object'&&'code'in e&&String(e.code).length>0;
      if(definite&&!pending)clearPending();setError(checkoutError(e,definite&&!pending?'No se pudo registrar la venta. El carrito se conserva; revisa los datos y vuelve a intentar.':'No llegó la confirmación. Reintenta el registro; se conservará el mismo identificador para evitar duplicados.'));
    }finally{saving.current=false;setBusy(false);}
  }
  function attemptCheckout(){if(saving.current||recovery.takenOver)return;if(canCheckout){void submit();return;}
    if(issues.length)resolveIssue(issues[0]);else if(!lines.length){setMessage('Agrega un servicio o producto antes de cobrar.');searchRef.current?.focus();}
    else focusCart('#quick-cart-title');
  }
  async function checkConfirmation(){if(!pending||saving.current)return;saving.current=true;setBusy(true);
    try{const order=await findPosOrder(pending.id);if(order){confirmSale(order);}
      else setError('Todavía no aparece una venta confirmada con este identificador. Puedes reintentar el registro.');}
    catch(e){setError(errorText(e,'No se pudo consultar la confirmación. El carrito se conserva.'));}finally{saving.current=false;setBusy(false);}
  }
  async function resolveAttempt(){if(!pending||saving.current||recovery.takenOver)return;saving.current=true;setBusy(true);setError('');
    try{const result=await cancelSaleAttempt(pending.id);
      if(result.state==='confirmed'&&result.record)confirmSale(result.record);
      else if(result.state==='cancelled'){clearPending();setMessage('Intento cancelado. Revisa los datos antes de volver a registrar.');setAttempt(n=>n+1);}
      setResolvingAttempt(false);
    }catch(e){setError(errorText(e,'No se pudo resolver el intento. Conserva el identificador y vuelve a consultar.'));}
    finally{saving.current=false;setBusy(false);}
  }
  useEffect(()=>{if(!active)return;const keydown=(e:KeyboardEvent)=>{if(document.querySelector('dialog[open]'))return;
    if(e.key==='F1'){e.preventDefault();if(!locked)startNewSale();}
    if(e.key==='F2'){e.preventDefault();chooseClient();}
    if(e.key==='F3'){e.preventDefault();document.querySelector<HTMLButtonElement>('.quick-barbers button')?.focus();}
    if(e.key==='F4'){e.preventDefault();searchRef.current?.focus();}
    if(e.key==='F8'){e.preventDefault();void saveDraft('draft');}
    if(e.key==='F7'&&receipt&&!receipt.voided_at){e.preventDefault();cartRef.current?.querySelector<HTMLButtonElement>('[data-print-receipt]')?.click();}
    if(e.key==='F9'){e.preventDefault();if(!receipt)attemptCheckout();}
  };window.addEventListener('keydown',keydown);return()=>window.removeEventListener('keydown',keydown);});

  const matches=(item:PosItem)=>normalizeSearch(item.name+' '+item.slug).includes(normalizeSearch(query));
  const comboItems=items.filter(item=>categoryOf(item)==='combos'&&(query?matches(item):category==='combos')).sort((a,b)=>(comboTier(a)||99)-(comboTier(b)||99)||a.name.localeCompare(b.name));
  const filtered=items.filter(item=>query?matches(item)&&!comboItems.some(combo=>combo.id===item.id):category==='frequent'?true:category==='combos'?categoryOf(item)!=='combos':categoryOf(item)===category);
  const visible=['combos','frequent'].includes(category)&&!query?[...filtered].sort((a,b)=>(b.frequency??0)-(a.frequency??0)||Number(!!b.pos_featured)-Number(!!a.pos_featured)||a.name.localeCompare(b.name)).slice(0,12):filtered;
  const availableCategories=Object.entries(posCategories).filter(([key])=>items.some(i=>categoryOf(i)===key));
  const suggestions=saleSuggestions(lines,items,barbers,barberId);
  const suggestionKey=JSON.stringify([barberId,lines,suggestions.map(s=>[s.id,s.cents,s.reference])]);
  const upgradeSource=configured?.replace?lines.find(l=>l.id===configured.replace):undefined;
  const pendingCount=draftTotals.pending??drafts.filter(d=>d.status==='pending').length;const draftCount=draftTotals.draft??drafts.filter(d=>d.status==='draft').length;
  return <div className="ops quick-pos"><div className="quick-toolbar"><div className="ops-actions">
    <button type="button" className="ops-button" disabled={locked} onClick={startNewSale}><Plus size={14}/>Nueva venta <kbd>F1</kbd></button>
    <button type="button" className="ops-button" disabled={busy||!!pending} onClick={()=>setDraftFilter('pending')}><History size={15}/>Pendientes{pendingCount>0&&` (${pendingCount})`}</button>
    <button type="button" className="ops-button" disabled={busy||!!pending} onClick={()=>setDraftFilter('draft')}><FilePenLine size={15}/>Borradores{draftCount>0&&` (${draftCount})`}</button>
    <button type="button" className="ops-button" onClick={()=>recentRef.current?.scrollIntoView({behavior:'smooth',block:'center'})}><History size={15}/>Historial de hoy</button></div>
    {lastReceipt&&!receipt&&!lines.length&&!pending&&<button type="button" className="ops-button quick-last-receipt" onClick={()=>{setReceipt(lastReceipt);setAutoReceipt(false);setCartOpen(true);}}>Último recibo · {formatMoney(lastReceipt.amount+(lastReceipt.tip??0))}</button>}
    <span className="quick-date"><CalendarDays size={15}/>{new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',dateStyle:'medium'}).format(new Date())}</span></div>
    {catalog&&!catalog.pos_ready&&<p className="ops-error" role="alert">Para habilitar el cobro de Caja rápida, ejecuta panel-caja-rapida.sql en Supabase. Tu catálogo actual se conserva.</p>}
    {message&&<p className="quick-status" role="status">{message}</p>}
    {recovery.error&&<p role="alert" className="ops-error">{recovery.error}</p>}
    {recovery.takenOver&&<p role="alert" className="ops-error">Esta venta se abrió en otra pestaña. Continúa allí para evitar sobrescribirla.</p>}
    {!pending&&recovery.otherSales.length>0&&<div className="ops-confirm"><strong>Hay ventas recuperables en este navegador</strong><div className="ops-actions">{recovery.otherSales.map(entry=><button key={entry.id} className="ops-button" type="button" disabled={locked} onClick={()=>recoverSale(entry)}>Recuperar {entry.payload.client?.name??'venta ocasional'} · {formatSaleDate(entry.updatedAt)}</button>)}</div></div>}
    <div className="quick-layout"><div className="quick-main">
    <div className="quick-assignment">
      <section className="quick-customer" ref={customerRef} aria-label="Cliente de la venta">
        <h2 className="quick-selector-label"><span className="quick-assignment-number" aria-hidden="true">1</span><span>Cliente</span><kbd>F2</kbd></h2>
        <div className="quick-customer-identity">
          {client?<div className="quick-selected-client">
            <span className="quick-client-avatar" aria-hidden="true"><UserRound size={19}/></span>
            <div className="quick-client-text"><strong>{client.name??'Cliente registrado'}</strong>
              <div className="quick-client-meta">{client.phone&&<span>{client.phone}</span>}{clientHistory&&<small>{clientHistory.visits} visitas{clientHistory.last_visit&&` · Última: ${formatSaleDate(clientHistory.last_visit,clientHistory.last_visit_time_recorded)}`}</small>}</div>
            </div>
          </div>:<ClientSearch key={customerSearchKey} revision={revision} queryOnly disabled={locked} placeholder="Buscar por nombre o celular…" onQueryChange={setCustomerQuery} onCreate={newCustomer} onSelect={c=>{setClient(c);setGold(false);resetCustomerSearch();}}/>}
        </div>
        <div className="ops-actions quick-customer-actions">
          {client&&<button type="button" className="ops-button" disabled={locked} onClick={chooseClient}><ArrowLeftRight size={15} aria-hidden="true"/>Cambiar cliente</button>}
          <button type="button" className="ops-button quick-customer-occasional" disabled={locked} aria-pressed={!client} onClick={()=>{setClient(null);setGold(false);resetCustomerSearch();}}><UserRound size={16} aria-hidden="true"/>Venta ocasional</button>
          {client&&<button type="button" className="ops-button" disabled={locked} onClick={()=>setCustomerDialog('edit')}><Pencil size={14} aria-hidden="true"/>Editar ficha</button>}
          <button type="button" className="ops-button quick-customer-new" disabled={locked} onClick={()=>newCustomer(client?'':customerQuery)}><Plus size={17} aria-hidden="true"/>Nuevo cliente</button>
        </div>
        {client&&<div className="quick-customer-extras" hidden={locked}>
          <ClientEnrichmentSuggestion key={client.id} client={client} revision={revision} onEdit={()=>setCustomerDialog('edit')}/>
          <details className="quick-customer-contact"><summary>Contacto manual autorizado</summary><ClientWelcome client={client}/></details>
        </div>}
      </section>
      <section className="quick-barbers" aria-label="Barbero responsable">
        <h2 className="quick-selector-label"><span className="quick-assignment-number" aria-hidden="true">2</span><span>Barbero</span><kbd>F3</kbd></h2>
        <div className="quick-barber-picker" role="group" aria-label="Barberos activos">
          {barbers.map(barber=><button type="button" key={barber.id} disabled={locked} aria-label={barber.name} aria-pressed={barberId===barber.id} className="quick-barber-card" onClick={()=>selectBarber(barber.id)}>
            <BarberMark key={barber.photo_url??barber.id} barber={barber}/><span className="quick-barber-name">{barber.name}</span>
            {barberId===barber.id&&<span className="quick-barber-check" aria-hidden="true"><Check size={13}/></span>}
          </button>)}
          <button type="button" className="quick-barber-card quick-barber-none" disabled={locked} aria-pressed={!barberId} onClick={()=>selectBarber('')}><UserRound size={19} aria-hidden="true"/><span>Sin barbero</span></button>
        </div>
        {!loading&&!barbers.length&&<p className="quick-muted quick-barber-message">Configura un barbero activo para registrar servicios.</p>}
        <div className="quick-barber-default"><span>Barbero para próximos artículos</span>{barberId&&lines.some(line=>line.barberId!==barberId)&&<button type="button" className="quick-edit-price" disabled={locked} onClick={()=>setReassigning(true)}>Aplicar al carrito existente</button>}</div>
      </section>
    </div>
    <QuickSaleGuide state={{hasItems:lines.length>0,issues,total:due/100,canCheckout,busy,pending:!!pending,confirmed:!!receipt,voided:!!receipt?.voided_at,loading,catalogUnavailable:!catalog?.pos_ready,
      catalogError,blockedReason:recovery.takenOver?'Esta venta está abierta en otra pestaña. Continúa allí.':recovery.error,error}}
      onAction={action=>{if(action.kind==='reload'){setAttempt(n=>n+1);return;}
        if(action.kind==='check'){void checkConfirmation();return;}
        if(action.kind==='receipt'){focusCart('#quick-receipt-title');return;}
        if(locked)return;
        if(action.kind==='browse'){searchRef.current?.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});searchRef.current?.focus({preventScroll:true});}
        else if(action.kind==='issue'&&action.issue)resolveIssue(action.issue);
        else focusCart(action.kind==='checkout'?'#quick-checkout':'#quick-cart-title');}}/>
    <section className="quick-surface quick-catalog" aria-label="Catálogo de servicios y productos"><h2 className="quick-sr-only">Catálogo</h2>
      <div className="quick-categories" role="group" aria-label="Categorías del catálogo">{availableCategories.filter(([key])=>key==='combos').map(([key,label])=><button key={key} type="button" aria-pressed={category===key&&!query} onClick={()=>{setCategory(key);setQuery('');}}><Sparkles size={12}/>{label}</button>)}
        <button type="button" aria-pressed={category==='frequent'&&!query} onClick={()=>{setCategory('frequent');setQuery('');}}><Star size={14}/>Frecuentes</button>
        {availableCategories.filter(([key])=>key!=='combos').map(([key,label])=>{const Icon=categoryIcons[key as keyof typeof categoryIcons];return <button type="button" key={key} aria-pressed={category===key&&!query} onClick={()=>{setCategory(key);setQuery('');}}><Icon size={12}/>{label}</button>;})}</div>
      <div className="quick-catalog-heading"><span className="quick-catalog-count">{query?`${visible.length} resultados`:category==='frequent'?'Tus accesos rápidos':posCategories[category as keyof typeof posCategories]}</span>
        <label className="quick-catalog-search"><Search size={14}/><input ref={searchRef} type="search" value={query} disabled={locked}
          onChange={e=>setQuery(e.target.value)} maxLength={100} placeholder="Buscar servicio o producto…" aria-label="Buscar servicio o producto"/><kbd>F4</kbd></label></div>
      <div role="group" aria-label="Catálogo de caja">
      {!loading&&!catalogError&&comboItems.length>0&&<ComboShowcase items={comboItems} barber={barbers.find(person=>person.id===barberId)} disabled={locked} editing={lines.find(line=>line.id===inlineComboId)}
        onConfigure={item=>addItem(item)} onAdd={(item,price,choices,editing)=>putLine(item,price,choices,editing?.note??'','',editing?.asExtra??false,editing?.id)}/>}
      {!query&&category==='combos'&&<h3 className="quick-selection-title">Selección rápida · Productos y extras</h3>}
      {catalogError?<div><p role="alert" className="ops-error">{catalogError}</p><button className="ops-button" type="button" onClick={()=>setAttempt(n=>n+1)}>Reintentar</button></div>:loading?<p className="quick-empty" role="status">Cargando catálogo…</p>:
        visible.length?<div className="quick-catalog-grid">{visible.map(item=>{const count=lines.filter(l=>l.serviceId===item.id).reduce((n,l)=>n+l.quantity,0);
          const price=configuredPrice(item,barbers.find(b=>b.id===barberId));const suggested=suggestedPrice(item,barbers.find(b=>b.id===barberId));
          const summary=item.combo_definition?[...item.combo_definition.included.map(p=>p.label),...item.combo_definition.groups.map(g=>g.options.map(o=>o.label).join(' / '))].join(' · '):'';
          return <button type="button" className="quick-tile" key={item.id} disabled={locked} data-selected={count>0?true:undefined} onClick={()=>addItem(item)} title={item.pos_note??item.name}>
            <strong>{item.name}</strong>{count>0&&<b className="quick-tile-count" aria-label={`${count} en el carrito`}>{count}</b>}
            {summary&&<small className="quick-tile-summary">{summary}</small>}
            <span className="quick-tile-footer"><span className="quick-tile-price">{price!=null?formatMoney(price):suggested.cents!=null?`${resolvedMode(item)==='from'?'Desde':'Ref.'} ${formatMoney(suggested.cents/100)}`:'Elegir precio'}</span>
              {resolvedMode(item)==='manual'&&<small className="quick-variable">Variable</small>}{categoryOf(item)==='combos'&&<small className="quick-combo">Combo</small>}</span>
          </button>;})}</div>:!comboItems.length&&<p className="quick-empty">{query?'Sin coincidencias. Prueba otro nombre.':'No hay artículos activos en esta categoría.'}</p>}</div>
      {suggestions.length>0&&dismissedSuggestions!==suggestionKey&&<div className="quick-suggestions" role="group" aria-label="Sugerencias para esta venta"><span><Lightbulb size={14}/>Asistente de venta</span>
        <div>{suggestions.map(suggestion=><button key={suggestion.id} type="button" disabled={locked} onClick={()=>suggestion.kind==='upgrade'?upgradeSale(suggestion):addItem(suggestion.item)}
          title={suggestion.reference?'Precio de referencia; confirma el importe antes de agregar.':undefined}>
          {suggestion.kind==='upgrade'?<ArrowUpCircle size={13}/>:<Plus size={13}/>}<span>{suggestion.kind==='upgrade'?'Mejorar a':'Agregar'} {suggestion.item.name}</span>
          <b>{suggestion.cents==null?'Elegir precio':`${suggestion.reference?'Ref. ':''}${suggestion.cents>0?'+':suggestion.cents<0?'Ahorras ':''}${suggestion.cents===0?'Sin aumento':formatMoney(Math.abs(suggestion.cents)/100)}`}</b></button>)}</div>
        <button className="quick-dismiss-suggestions" type="button" aria-label="Ocultar sugerencias de esta venta" onClick={()=>setDismissedSuggestions(suggestionKey)}><X size={14}/></button></div>}
    </section>
    <section className="quick-arrival"><label>Canal de llegada<select value={channel} disabled={locked} onChange={e=>{setChannel(e.target.value as Channel);setGold(false);}}><ChannelOptions/></select></label>
      {canMarkGold&&<label className="ops-check"><input type="checkbox" checked={gold} disabled={locked} onChange={e=>setGold(e.target.checked)}/><BadgeCheck size={16}/>Validar visita para Cliente de Oro</label>}
    </section>
    <section className="quick-surface quick-recent" ref={recentRef} tabIndex={-1}><div className="quick-section-head"><h2>Ventas recientes de hoy</h2><button type="button" className="ops-button" onClick={()=>setAttempt(n=>n+1)}>Actualizar</button></div>
      {recentError?<p className="quick-muted">{recentError}</p>:recent.length?<div className="quick-recent-table"><table><thead><tr><th>Hora</th><th>Cliente</th><th>Artículos</th><th>Total</th><th>Estado</th></tr></thead><tbody>{recent.map(order=><tr key={order.id}>
        <td>{formatSaleDate(order.created_at,order.time_recorded)}</td><td>{order.client_name??(order.client_id?'Cliente registrado':'Ocasional')}</td><td>{order.lines.map(l=>l.service_name).join(', ')}</td><td>{formatMoney(order.amount)}</td>
        <td><button type="button" className="quick-sale-detail" onClick={()=>setDetail(order)}>{order.voided_at?'Anulada':'Ver cobro'}</button></td></tr>)}</tbody></table></div>:<p className="quick-muted">{owner?'Todavía no hay ventas registradas hoy.':'Todavía no tienes ventas registradas hoy.'}</p>}
    </section></div>
    <aside className={`quick-cart quick-surface${cartOpen||receipt?' quick-cart-open':''}`} ref={cartRef} aria-label="Cobro de la venta">{receipt?<QuickSaleReceipt key={receipt.id} order={receipt} disabled={locked} autoClose={autoReceipt&&active&&!detail} onDismiss={()=>{setReceipt(null);setCartOpen(false);}} onNewSale={startNewSale} onDetail={()=>setDetail(receipt)}/>:<QuickSaleCart lines={lines} items={items} barbers={barbers} owner={owner}
      clientName={client?(client.name??client.phone??'Cliente registrado'):'Venta ocasional'} methods={methods} payment={payment} setPayment={p=>{setPayment(p);setReference('');}} tip={tip} setTip={setTip} received={received} setReceived={setReceived}
      reference={reference} setReference={setReference} note={note} setNote={setNote} busy={busy} locked={locked} retry={!!pending} canCheckout={canCheckout} canCancel={canCancel} onCancel={()=>{if(canCancel)setCancellingSale(true);}} error={error} conflicts={conflicts}
      issues={issues} highlightedIssue={highlightedIssue} onIssue={resolveIssue} onBarber={selectLineBarber}
      tipDistribution={tipsRequired?<TipDistribution tip={tip} barbers={barbers} value={tipAllocations} onChange={setTipAllocations} disabled={locked}/>:undefined}
      onCancelAttempt={catalog?.checkout_api&&!recovery.takenOver?()=>setResolvingAttempt(true):undefined}
      onEdit={line=>{const item=items.find(i=>i.id===line.serviceId);if(item&&!locked)setConfigured({item,line});}} onQuantity={(line,n)=>patchLine(line.id,{quantity:n})}
      onRemove={line=>{if(!locked)setLines(rows=>rows.filter(l=>l.id!==line.id));}} onMarkExtra={line=>patchLine(line.id,{asExtra:true})} onSubmit={attemptCheckout} onCheck={()=>void checkConfirmation()} onDraft={()=>void saveDraft('draft')} onPending={()=>void saveDraft('pending')}/>}
    </aside></div>
    <button type="button" className="quick-mobile-total" data-receipt={receipt?true:undefined} data-voided={receipt?.voided_at?true:undefined} onClick={()=>{setCartOpen(true);requestAnimationFrame(()=>cartRef.current?.scrollIntoView({behavior:'smooth',block:'start'}));}}>
      {receipt?(receipt.voided_at?<X size={20}/>:<CheckCircle2 size={20}/>):<ShoppingCart size={20}/>}<span>{receipt?(receipt.voided_at?'Ver venta anulada':'Ver recibo de la venta'):`Ver cobro · ${totals.units} artículos`}</span>
      <strong>{formatMoney(receipt?(moneyCents(receipt.amount)+moneyCents(receipt.tip??0))/100:due/100)}</strong></button>
    {customerDialog&&<QuickCustomerDialog client={customerDialog==='edit'?client??undefined:undefined} channel={channel} initialQuery={customerDialog==='new'?customerSeed:''} onClose={()=>setCustomerDialog(null)} onSkip={()=>{setClient(null);setGold(false);setCustomerDialog(null);resetCustomerSearch();}} onSaved={c=>{setClient(c);setGold(false);setCustomerDialog(null);resetCustomerSearch();onChanged();}}/>}
    {cancellingSale&&<PosDialog title="Cancelar venta" onClose={()=>setCancellingSale(false)}>
      <p>¿Estás seguro de cancelar esta venta? Se limpiarán los artículos, el cliente, la propina y los datos del cobro para empezar de nuevo.</p>
      {activeDraft&&<p>El borrador guardado seguirá disponible.</p>}
      <div className="ops-actions"><button type="button" className="ops-button" onClick={()=>setCancellingSale(false)}>Seguir editando</button><button type="button" className="ops-button ops-danger" disabled={!canCancel} onClick={cancelCurrentSale}>Sí, cancelar venta</button></div>
    </PosDialog>}
    {resolvingAttempt&&pending&&<PosDialog title="Resolver intento de cobro" onClose={()=>{if(!busy)setResolvingAttempt(false);}}>
      <p>Primero se comprobará si la venta ya quedó registrada. Si existe, verás su recibo. Si no existe, se cancelará ese intento y podrás revisar el carrito.</p>
      <p>Esta acción no devuelve dinero al cliente. Comprueba el efectivo o la transferencia antes de preparar otro cobro.</p>
      <div className="ops-actions"><button type="button" className="admin-primary" disabled={busy} onClick={()=>void resolveAttempt()}>Comprobar y resolver intento</button><button type="button" className="ops-button" disabled={busy} onClick={()=>setResolvingAttempt(false)}>Conservar intento</button></div>
    </PosDialog>}
    {choosingClient&&<PosDialog title="Elegir cliente" onClose={()=>setChoosingClient(false)}><ClientSearch revision={revision} onCreate={newCustomer} onSelect={next=>{setClient(next);setGold(false);setChoosingClient(false);resetCustomerSearch();}}/>
      <div className="ops-actions"><button type="button" className="ops-button" onClick={()=>setChoosingClient(false)}>Conservar cliente actual</button><button type="button" className="ops-button" onClick={()=>{setClient(null);setGold(false);setChoosingClient(false);}}>Usar venta ocasional</button></div></PosDialog>}
    {reassigning&&<PosDialog title="Reasignar artículos" onClose={()=>setReassigning(false)}><p>Todos los artículos pasarán a {barbers.find(b=>b.id===barberId)?.name}. Esto cambia el responsable y las comisiones de esta venta.</p><div className="ops-actions">
      <button type="button" className="admin-primary" onClick={()=>{setLines(rows=>rows.map(line=>({...line,barberId})));setReassigning(false);setError('');}}>Confirmar reasignación</button><button type="button" className="ops-button" onClick={()=>setReassigning(false)}>Conservar asignaciones</button></div></PosDialog>}
    {configured&&<ConfigureItemDialog key={configured.line?.id??configured.item.id} item={configured.item} existing={configured.line} barber={barbers.find(b=>b.id===(configured.line?.barberId??upgradeSource?.barberId??barberId))}
      upgrade={upgradeSource?{source:upgradeSource,sourceName:items.find(i=>i.id===upgradeSource.serviceId)?.name??'Corte',lines,items,choices:configured.choices}:undefined}
      owner={owner} offers={offers} onClose={()=>setConfigured(null)} onSave={(amount,choices,itemNote,promotion)=>putLine(configured.item,amount,choices,itemNote,promotion,configured.extra??configured.line?.asExtra??false,configured.line?.id??configured.replace,!!configured.replace)}/>}
    {includedWarning&&<PosDialog title="Artículo incluido en el combo" onClose={()=>setIncludedWarning(null)}><p>{includedWarning.name} ya está incluido en tu selección. Puedes agregar una unidad adicional de pago.</p>
      <div className="ops-actions"><button type="button" className="admin-primary" onClick={()=>{const item=includedWarning;setIncludedWarning(null);addItem(item,true);}}>Agregar unidad adicional de pago</button><button type="button" className="ops-button" onClick={()=>setIncludedWarning(null)}>Volver a la venta</button></div></PosDialog>}
    {upgradeWarning&&<PosDialog title="Revisar cambio de combo" onClose={()=>setUpgradeWarning(null)}><p>{upgradeWarning.item.name} no incluye estas elecciones del combo actual:</p><ul>{lostUpgradeChoices(upgradeWarning).map(label=><li key={label}>{label}</li>)}</ul><p>Se retirarán al sustituir el combo. Revisa las inclusiones de la tarjeta antes de confirmar.</p>
      <div className="ops-actions"><button type="button" className="ops-button" onClick={()=>setUpgradeWarning(null)}>Conservar combo actual</button><button type="button" className="admin-primary" onClick={()=>{const next=upgradeWarning;setUpgradeWarning(null);upgradeSale(next,true);}}>Confirmar cambio de combo</button></div></PosDialog>}
    {draftFilter&&<DraftsDialog drafts={drafts} filter={draftFilter} busy={busy} error={draftError} onRestore={restoreDraft} onDelete={d=>void deleteDraft(d)} onClose={()=>setDraftFilter(null)}/>}
    {transition&&<PosDialog title="Hay una venta sin guardar" onClose={()=>setTransition(null)}><p>El carrito actual tiene cambios. Puedes conservarlo o descartarlo para continuar.</p><div className="ops-actions">
      <button type="button" className="ops-button" onClick={()=>setTransition(null)}>Seguir editando</button><button type="button" className="ops-button ops-danger" onClick={()=>{const next=transition;setTransition(null);next();}}>Descartar y continuar</button></div></PosDialog>}
    {detail&&<SaleDetailDrawer key={detail.id} order={detail} canVoid={owner} onClose={()=>setDetail(null)} onChanged={onChanged}
      onUpdated={order=>{setDetail(order);setReceipt(current=>current?.id===order.id?order:current);setLastReceipt(current=>current?.id===order.id?order:current);}}/>}
  </div>;
}
