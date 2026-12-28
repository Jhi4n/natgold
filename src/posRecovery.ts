import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import type {PosCheckout,SaleDraft,SaleDraftPayload} from './quickSaleApi';
export type PendingSale={id:string;checkout:PosCheckout;snapshot:SaleDraftPayload};
export type RecoveredSale={version:1;id:string;user:string;owner:string;updatedAt:string;payload:SaleDraftPayload;received:string;draft:SaleDraft|null;gold:boolean;pending:PendingSale|null};
const prefix=(user:string)=>`natgold-workspace:${user}:`;
const pointer=(user:string)=>`natgold-workspace-current:${user}`;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function parse(raw:string|null,user:string):RecoveredSale|null{
  try{const value=JSON.parse(raw??'null');const p=value?.payload;
    if(value?.version!==1||value.user!==user||!uuid.test(value.id)||!Array.isArray(p?.lines)||p.lines.length>20
      ||!['barberId','payment','channel','tip','reference','note'].every(key=>typeof p[key]==='string')
      ||!p.lines.every((line:Record<string,unknown>)=>typeof line.id==='string'&&Number.isInteger(line.serviceId)&&typeof line.amount==='string'
        &&typeof line.barberId==='string'&&Number.isInteger(line.quantity)&&Number(line.quantity)>0&&Number(line.quantity)<=20&&line.choices&&typeof line.choices==='object')
      ||typeof value.received!=='string'||typeof value.owner!=='string'
      ||value.pending&&(!uuid.test(value.pending.id)||!Array.isArray(value.pending.checkout?.lines)||value.pending.checkout.lines.length>20))return null;
    return value;
  }catch{return null;}
}
export function listRecovery(user:string){
  const rows:RecoveredSale[]=[];
  for(let index=0;index<localStorage.length;index++){const key=localStorage.key(index);if(key?.startsWith(prefix(user))){const entry=parse(localStorage.getItem(key),user);if(entry)rows.push(entry);}}
  return rows.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
export function usePosRecovery(user:string){
  const token=useRef(crypto.randomUUID());
  const [id,setId]=useState(()=>{try{const saved=sessionStorage.getItem(pointer(user));return saved&&uuid.test(saved)?saved:crypto.randomUUID();}catch{return crypto.randomUUID();}});
  const [initial]=useState(()=>{try{return parse(localStorage.getItem(prefix(user)+id),user);}catch{return null;}});
  const [otherSales,setOtherSales]=useState<RecoveredSale[]>([]);const [error,setError]=useState('');const [takenOver,setTakenOver]=useState(false);
  const key=prefix(user)+id;
  const refresh=useCallback(()=>{try{setOtherSales(listRecovery(user).filter(entry=>entry.id!==id));}catch{setError('No se puede guardar la recuperación. Habilita el almacenamiento del navegador antes de cobrar.');}},[user,id]);
  useLayoutEffect(()=>{setTakenOver(false);try{
    sessionStorage.setItem(pointer(user),id);const saved=parse(localStorage.getItem(key),user);
    if(saved)localStorage.setItem(key,JSON.stringify({...saved,owner:token.current}));
  }catch{setError('No se puede guardar la recuperación. Habilita el almacenamiento del navegador antes de cobrar.');}
    refresh();
    const changed=(event:StorageEvent)=>{if(event.key===key){const entry=parse(event.newValue,user);if(!entry||entry.owner!==token.current)setTakenOver(true);}if(event.key?.startsWith(prefix(user)))refresh();};
    window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
  },[key,id,user,refresh]);
  const save=useCallback((sale:Omit<RecoveredSale,'version'|'id'|'user'|'owner'|'updatedAt'>)=>{
    try{const prior=parse(localStorage.getItem(key),user);if(prior&&prior.owner!==token.current){setTakenOver(true);return false;}
      if(!sale.payload.lines.length&&!sale.payload.client&&!sale.payload.barberId&&!sale.payload.tip&&!sale.payload.note&&!sale.payload.reference
        &&!sale.received&&!sale.gold&&!sale.payload.tipAllocations?.length&&sale.payload.payment==='cash'&&sale.payload.channel==='unknown'&&!sale.pending){if(prior)localStorage.removeItem(key);return true;}
      localStorage.setItem(key,JSON.stringify({...sale,version:1,id,user,owner:token.current,updatedAt:new Date().toISOString()}));setError('');return true;
    }catch{setError('No se pudo conservar la venta en este navegador. El cobro está bloqueado hasta recuperar el almacenamiento.');return false;}
  },[key,id,user]);
  const clear=useCallback(()=>{try{const prior=parse(localStorage.getItem(key),user);if(!prior||prior.owner===token.current)localStorage.removeItem(key);}catch{/* Keep the visible storage failure. */}
    setId(crypto.randomUUID());setTakenOver(false);refresh();
  },[key,user,refresh]);
  const recover=useCallback((entry:RecoveredSale)=>{setId(entry.id);},[]);
  return {id,initial,otherSales,error,takenOver,save,clear,recover,refresh};
}
