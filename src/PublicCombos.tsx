import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Clock, Crown, Scissors } from 'lucide-react';
import { useBusinessProfile } from './BusinessProfile';
import { supabase } from './content';
import { staticRoutes } from './routes';

type Choice = { label: string; options: string[] };
type PublicCombo = { slug: string; name: string; tier: 1 | 2 | 3; price: number; duration_minutes: number | null; benefits: string[]; choices: Choice[] };
const money = new Intl.NumberFormat('es-EC', {style:'currency',currency:'USD'});
const presentation = {
  1: { image:'/services/corte.jpg', kicker:'ESENCIAL', description:'Precisión y cuidado para tu día a día.' },
  2: { image:'/services/fade.jpg', kicker:'EXPERIENCIA PREMIUM', description:'Un corte con cuidados adicionales.' },
  3: { image:'/services/taper.jpg', kicker:'EXPERIENCIA VIP', description:'Nuestro ritual de cuidado más completo.' },
} as const;

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}
function isCombo(value: unknown): value is PublicCombo {
  if (!value || typeof value !== 'object') return false;
  const c = value as Partial<PublicCombo>;
  return typeof c.slug === 'string' && typeof c.name === 'string' &&
    (c.tier === 1 || c.tier === 2 || c.tier === 3) &&
    typeof c.price === 'number' && Number.isFinite(c.price) && c.price > 0 &&
    (c.duration_minutes === null || typeof c.duration_minutes === 'number') &&
    strings(c.benefits) && Array.isArray(c.choices) &&
    c.choices.every(g => g && typeof g.label === 'string' && strings(g.options));
}

function inquiry(whatsappUrl: string | undefined, combo: string) {
  if (!whatsappUrl) return `${staticRoutes.visit}?combo=${encodeURIComponent(combo)}`;
  return `${whatsappUrl}?text=${encodeURIComponent(`Hola NATGOLD, me interesa ${combo}. ¿Podrían confirmarme disponibilidad para mi próxima visita?`)}`;
}

export function PublicCombos() {
  const { whatsappUrl } = useBusinessProfile();
  const [combos, setCombos] = useState<PublicCombo[]>([]);
  const [status, setStatus] = useState<'loading'|'ready'|'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let request = 0;
    const load = async () => {
      const id = ++request;
      try {
        if (!supabase) throw new Error('Catálogo no disponible');
        const {data,error} = await supabase.rpc('get_public_natgold_combos');
        if (error || !Array.isArray(data) || !data.every(isCombo)) throw new Error('Catálogo no disponible');
        if (active && id === request) {
          setCombos([...data].sort((a,b)=>a.tier-b.tier));
          setStatus('ready');
        }
      } catch {
        if (active && id === request) { setCombos([]); setStatus('error'); }
      }
    };
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return () => { active=false; window.removeEventListener('focus',refresh); document.removeEventListener('visibilitychange',refresh); };
  }, [attempt]);
  return <section id="combos" className="public-combos" aria-labelledby="public-combos-title">
    <div className="public-combos-heading">
      <div className="eyebrow">NATGOLD / ELIGE TU EXPERIENCIA</div>
      <h2 id="public-combos-title">MUCHO MÁS QUE <em>UN CORTE.</em></h2>
      <p>Tres niveles de cuidado. Elige lo que va contigo y conoce el precio antes de visitarnos.</p>
    </div>
    {status==='loading' && <p className="public-combos-status" role="status">Consultando precios y beneficios…</p>}
    {status==='error' && <div className="public-combos-status" role="status"><p>No pudimos consultar los precios actualizados. Inténtalo nuevamente o consulta directamente con NATGOLD.</p><button type="button" className="outline" onClick={()=>{setStatus('loading');setAttempt(n=>n+1);}}>Reintentar</button></div>}
    {status==='ready' && !combos.length && <p className="public-combos-status">Los paquetes disponibles se publicarán próximamente.</p>}
    {status==='ready' && combos.length>0 && <div className="public-combos-grid">
      {combos.map(combo=>{
        const style=presentation[combo.tier];
        return <article key={combo.slug} className="public-combo" data-tier={combo.tier} aria-label={combo.name}>
          <div className="public-combo-media">
            <img src={style.image} alt="" width={480} height={360} loading="lazy" decoding="async"/>
            <span className="public-combo-kicker">{combo.tier===3?<Crown size={15} aria-hidden="true"/>:<Scissors size={14} aria-hidden="true"/>}{style.kicker}</span>
            <small>Imagen de referencia</small>
          </div>
          <div className="public-combo-copy">
            <div className="public-combo-title"><h3>{combo.name}</h3><strong>{money.format(combo.price)}</strong></div>
            <p>{style.description}</p>
            <div className="public-combo-meta"><span>Precio del paquete</span>{!!combo.duration_minutes&&<span><Clock size={15} aria-hidden="true"/>{combo.duration_minutes} min aprox.</span>}</div>
            <div className="public-combo-divider"/>
            <h4>¿Qué incluye?</h4>
            <ul className="public-combo-benefits">
              {combo.benefits.map((label,i)=><li key={`b-${i}`}><Check size={16} aria-hidden="true"/><span>{label}</span></li>)}
              {combo.choices.map((choice,i)=><li key={`c-${i}`}><Check size={16} aria-hidden="true"/><span>{choice.label}{choice.options.length>0&&<> <small>{choice.options.join(' · ')}</small></>}</span></li>)}
            </ul>
            <a className={combo.tier===2?'gold public-combo-cta':'outline public-combo-cta'} href={inquiry(whatsappUrl,combo.name)}>Elegir {combo.name.replace(/^Corte\s+/i,'')} <ArrowUpRight size={18} aria-hidden="true"/></a>
            <small className="public-combo-note">{whatsappUrl?'Consulta disponibilidad por WhatsApp.':'Consulta disponibilidad antes de tu visita.'}</small>
          </div>
        </article>;
      })}
    </div>}
    <p className="public-combos-footnote">Los tiempos son estimados. Las alternativas de un mismo beneficio se eligen durante la atención.</p>
  </section>;
}

export function ComboVisitIntent() {
  const [combo,setCombo]=useState('');
  const {whatsappUrl}=useBusinessProfile();
  useEffect(()=>{
    const value=new URLSearchParams(window.location.search).get('combo');
    if(value && value.length<=100) setCombo(value);
  },[]);
  if(!combo) return null;
  return <section className="page-section public-combo-intent" aria-label="Combo elegido">
    <div><div className="eyebrow">TU PRÓXIMA EXPERIENCIA</div><h3>{combo}</h3>
      <p>Has elegido este paquete. Consulta disponibilidad con el equipo de NATGOLD; todavía no es una reserva confirmada.</p></div>
    {whatsappUrl&&<a className="gold business-action" href={inquiry(whatsappUrl,combo)}>Consultar por WhatsApp <ArrowUpRight size={18} aria-hidden="true"/></a>}
    <a className="outline business-action" href={`${staticRoutes.services}#combos`}>Cambiar combo</a>
  </section>;
}
