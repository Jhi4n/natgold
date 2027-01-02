import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Clock, Crown, Minus, Scissors } from 'lucide-react';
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

type Benefit = { label: string; options: string[] };
function allBenefits(combo: PublicCombo): Benefit[] {
  return [...combo.benefits.map(label=>({label,options:[]})),...combo.choices];
}
function benefitKey(label: string) { return label.trim().normalize('NFC').toLocaleLowerCase('es'); }
function summaryBenefits(combo: PublicCombo): Benefit[] {
  const all=allBenefits(combo);
  // Highlight the actual differentiators; fall back to the live catalog for any renamed item.
  const priority: Record<PublicCombo['tier'],string[]> = {
    1:['tipo de corte','asesoría','mascarilla negra','bebida'],
    2:['tipo de corte','lavado capilar','hidratación','complemento'],
    3:['tipo de corte','limpieza facial','masaje 5 min','hidratación'],
  };
  const ordered=[...priority[combo.tier].flatMap(key=>all.filter(b=>benefitKey(b.label)===key)),...all];
  return ordered.filter((b,i)=>ordered.findIndex(x=>benefitKey(x.label)===benefitKey(b.label))===i).slice(0,4);
}
function benefitText(benefit: Benefit) {
  if (benefitKey(benefit.label)==='tipo de corte' && benefit.options.length) return 'Corte a elegir';
  return benefit.options.length ? `${benefit.label}: ${benefit.options.join(' o ')}` : benefit.label;
}
function ComboComparison({combos}:{combos:PublicCombo[]}) {
  const labels=[...new Map(combos.flatMap(c=>allBenefits(c)).map(b=>[benefitKey(b.label),b.label])).entries()];
  return <details className="public-combo-comparison" id="comparar-combos">
    <summary><span>Comparar todos los beneficios <small>Precios, duración y opciones incluidas</small></span><ChevronDown size={20} aria-hidden="true"/></summary>
    <div className="public-combo-table-scroll" tabIndex={0} role="region" aria-label="Tabla comparativa de combos">
      <table><caption>Beneficios de los paquetes NATGOLD</caption><thead><tr><th scope="col">Beneficio</th>{combos.map(c=><th scope="col" key={c.slug}>{c.name}<small>{money.format(c.price)}</small></th>)}</tr></thead>
      <tbody><tr><th scope="row">Duración estimada</th>{combos.map(c=><td key={c.slug}>{c.duration_minutes ? `${c.duration_minutes} min` : 'Consultar'}</td>)}</tr>
      {labels.map(([key,label])=><tr key={key}><th scope="row">{label}</th>{combos.map(c=>{
        const benefit=allBenefits(c).find(b=>benefitKey(b.label)===key);
        return <td key={c.slug}>{benefit ? <><Check size={16} aria-label="Incluido"/>{benefit.options.length>0&&<small>{benefit.options.join(' o ')}</small>}</>:<Minus size={16} aria-label="No incluido"/>}</td>;
      })}</tr>)}</tbody></table>
    </div>
  </details>;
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
      <h2 id="public-combos-title">ELIGE TU <em>NIVEL.</em></h2>
      <p>Tres experiencias, un mismo compromiso con tu estilo. Compara y elige la tuya.</p>
    </div>
    {status==='loading' && <p className="public-combos-status" role="status">Consultando precios y beneficios…</p>}
    {status==='error' && <div className="public-combos-status" role="status"><p>No pudimos consultar los precios actualizados. Inténtalo nuevamente o consulta directamente con NATGOLD.</p><button type="button" className="outline" onClick={()=>{setStatus('loading');setAttempt(n=>n+1);}}>Reintentar</button></div>}
    {status==='ready' && !combos.length && <p className="public-combos-status">Los paquetes disponibles se publicarán próximamente.</p>}
    {status==='ready' && combos.length>0 && <><div className="public-combos-grid">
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
            <a className={combo.tier===2?'gold public-combo-cta':'outline public-combo-cta'} href={inquiry(whatsappUrl,combo.name)}>Elegir {combo.name.replace(/^Corte\s+/i,'')} <ArrowUpRight size={18} aria-hidden="true"/></a>
            <div className="public-combo-divider"/>
            <h4>Beneficios destacados</h4>
            <ul className="public-combo-benefits">
              {summaryBenefits(combo).map((benefit,i)=><li key={i}><Check size={16} aria-hidden="true"/><span>{benefitText(benefit)}</span></li>)}
            </ul>
          </div>
        </article>;
      })}
    </div>
    <ComboComparison combos={combos}/>
    <p className="public-combos-footnote">Los tiempos son estimados. Las opciones se eligen durante la atención. {whatsappUrl?'Consulta disponibilidad por WhatsApp.':'Consulta disponibilidad antes de tu visita.'}</p></>}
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
