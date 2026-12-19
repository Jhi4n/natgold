import {useCallback,useEffect,useRef,useState} from 'react';
export function useWorkspaceRefresh(){
  const [revision,setRevision]=useState(0);const last=useRef(0);
  const refresh=useCallback(()=>{const now=Date.now();if(now-last.current<1000)return;last.current=now;setRevision(n=>n+1);},[]);
  const changed=useCallback(()=>{setRevision(n=>n+1);try{localStorage.setItem('natgold-data-changed',`${Date.now()}:${crypto.randomUUID()}`);}catch{/* Local refresh remains available. */}},[]);
  useEffect(()=>{const visible=()=>{if(document.visibilityState==='visible')refresh();};const storage=(event:StorageEvent)=>{if(event.key==='natgold-data-changed')refresh();};
    window.addEventListener('focus',visible);window.addEventListener('online',visible);document.addEventListener('visibilitychange',visible);window.addEventListener('storage',storage);
    const timer=window.setInterval(visible,60000);return()=>{clearInterval(timer);window.removeEventListener('focus',visible);window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible);window.removeEventListener('storage',storage);};
  },[refresh]);
  return {revision,onChanged:changed};
}
