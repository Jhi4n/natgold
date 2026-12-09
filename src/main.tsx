import React,{useState,useEffect,useRef} from 'react';import{createRoot}from'react-dom/client';import{ArrowDown,ArrowUpRight,Menu,X,Scissors,Check,ArrowLeft,CalendarDays,Clock}from'lucide-react';import{motion}from'framer-motion';import gsap from'gsap';import{ScrollTrigger}from'gsap/ScrollTrigger';import{config,services,slots}from'./data';import './style.css';import{FromTheChair,Offers,OfferNotice,useHighlights}from './Highlights';import{ContentPanel}from './ContentPanel';import{Ritual}from './Ritual';import{StyleFinder}from './StyleFinder';
gsap.registerPlugin(ScrollTrigger);
const localDate = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const demoBarbers = ['Barbero 1', 'Barbero 2', 'Barbero 3'];
const automatic = 'Asignación automática';
const bookingSteps = ['Servicio', 'Horario', 'Tus datos', 'Confirmar'];

function readDemoBookings(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem('natgold-demo') ?? '[]');
    return Array.isArray(saved) ? saved.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}
const bookingTitles = ['Elige tu servicio', 'Elige fecha y hora', 'Ingresa tus datos', 'Confirma tus datos'];
function App(){const root=useRef<HTMLDivElement>(null);const[menu,setMenu]=useState(false),[fav,setFav]=useState<string[]>([]),[service,setService]=useState(0),[date,setDate]=useState(localDate),[hour,setHour]=useState(''),[name,setName]=useState(''),[phone,setPhone]=useState(''),[step,setStep]=useState(0),[message,setMessage]=useState('');const [booked, setBooked] = useState(readDemoBookings);
const [barber, setBarber] = useState(automatic);
const [confirmedBarber, setConfirmedBarber] = useState('');
const [pastHero, setPastHero] = useState(false);
const [heroIntro, setHeroIntro] = useState(() => (
  window.matchMedia('(prefers-reduced-motion: no-preference)').matches &&
  window.scrollY <= 1 && (!window.location.hash || window.location.hash === '#inicio')
));
const highlights = useHighlights();
const [offerId, setOfferId] = useState<string | null>(null);
const bookingOffer = highlights.offers.find(offer => offer.id === offerId && offer.service === service);
const selectedService = services.find(item => item.id === service) ?? services[0];
const bookingHeading = useRef<HTMLHeadingElement>(null);
const changeBookingStep = (next: number) => {
  setStep(next);
  setMessage('');
  requestAnimationFrame(() => bookingHeading.current?.focus());
};
useEffect(() => {
  const hero = root.current?.querySelector('.hero');
  if (!hero) return;

  const observer = new IntersectionObserver(([entry]) => {
    setPastHero(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
  });
  observer.observe(hero);
  return () => observer.disconnect();
}, []);
useEffect(() => {
  const mm = gsap.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    gsap.to('.hero-art', {
      yPercent: 18,
      scale: 1.09,
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
    });
    gsap.utils.toArray<HTMLElement>('.reveal').forEach(el => gsap.from(el, {
      opacity: 0,
      y: 26,
      duration: .75,
      scrollTrigger: { trigger: el, start: 'top 92%', once: true },
    }));
  });
  return () => mm.revert();
}, []);
const go=(id:string)=>{setMenu(false);document.getElementById(id)?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})};const reserve=(id:number, offer:string|null=null)=>{setOfferId(offer);setService(id);setStep(0);setMessage('');go('reserva')};const toggle=(s:string)=>setFav(f=>f.includes(s)?f.filter(x=>x!==s):[...f,s]);function availableBarber(time: string, reservations: string[]) {
  const key = date + ' ' + time;
  if (!slots.includes(time) || !(new Date(date + 'T' + time) > new Date()) || reservations.includes(key)) return undefined;
  const candidates = barber === automatic ? demoBarbers : [barber];
  return candidates.find(candidate => !reservations.includes(key + '|' + candidate));
}
const available = slots.filter(time => availableBarber(time, booked));
function confirm() {
  const current = readDemoBookings();
  const assigned = availableBarber(hour, current);
  if (!assigned) {
    setBooked(current);
    setStep(1);
    setHour('');
    setMessage('Horario no disponible. Elige otro.');
    return;
  }
  const updated = [...current, date + ' ' + hour + '|' + assigned];
  try {
    localStorage.setItem('natgold-demo', JSON.stringify(updated));
  } catch {
    setMessage('El navegador no pudo guardar la reserva de demostración.');
    return;
  }
  setBooked(updated);
  setConfirmedBarber(assigned);
  setMessage('');
  setStep(bookingSteps.length);
}
return <div ref={root} data-hero-intro={heroIntro ? '' : undefined}
  onFocusCapture={heroIntro ? () => setHeroIntro(false) : undefined}>
  <header>
    <a href="#inicio" className="brand">NAT<span>GOLD</span><small>BARBERSHOP / EC</small></a>
    <button className="icon" aria-label={menu?'Cerrar menú':'Abrir menú'} aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
    {menu && <nav>{[['servicios','Servicios'],['videos','Desde la silla'],['estilos','Encuentra tu estilo'],['ambiente','El ambiente'],['ofertas','Ofertas activas'],['reserva','Reservas']].map(([id,label])=><button key={id} onClick={()=>go(id)}>{label}<ArrowUpRight size={16}/></button>)}</nav>}
  </header>
  <main>
    <section id="inicio" className="hero">
      <div className="hero-art" aria-hidden="true">
        <div className="hero-shot" onAnimationEnd={() => setHeroIntro(false)}>
          <img src="/sculpture.png" alt="" width={735} height={491} fetchPriority="high"
            onError={() => setHeroIntro(false)}/>
        </div>
      </div>
      <div className="hero-copy">
        <div className="eyebrow">EST. NATGOLD / CULTURA DE CORTE</div>
        <h1>EL ESTILO<br/>SE <em>ESCULPE.</em></h1>
        <p>Más que una barbería. Es tu estilo.<br/>Cortes que hablan por ti.</p>
        <button className="gold" onClick={()=>go('reserva')}>RESERVA TU CITA <ArrowUpRight/></button>
        <button className="discover" onClick={()=>go('servicios')}><ArrowDown size={16}/> DESCUBRE NATGOLD</button>
      </div>
      <span className="vertical">THE ART OF THE CUT / 01</span>
    </section>
<section id="servicios"><div className="reveal"><div className="eyebrow">01 / EL OFICIO</div><h2>PRECISIÓN.<br/><em>ACTITUD.</em></h2><p>Elige cómo quieres llevar tu estilo.</p></div><div className="rail">{services.map(s=><motion.article whileTap={{scale:.98}} className="service" key={s.id}><div className="service-media"><img src={`/services/${s.image}.jpg`} alt="" loading="lazy" decoding="async"/><span className="index">0{s.id+1}</span></div><div className="service-copy"><h3>{s.name}</h3><p>{s.desc}</p><small>{s.duration} min estimados · {s.price===null?'Precio por confirmar':`$${s.price}`}</small><button className="outline" onClick={()=>reserve(s.id)}>Elegir servicio <ArrowUpRight size={16}/></button></div></motion.article>)}</div></section>
<FromTheChair videos={highlights.videos} featured={highlights.featured} onReserve={reserve}/>
<StyleFinder favorites={fav} onToggle={toggle}/>
<section id="ambiente" className="ambiente"><div className="reveal"><div className="eyebrow">03 / LA CULTURA</div><h2>UN ESPACIO.<br/>UNA ACTITUD.<br/><em>TU ESTILO.</em></h2><p>Arte, oficio y personalidad.</p><small>Imagen conceptual. Fotografías del local pendientes.</small></div></section>
<Ritual onReserve={()=>go('reserva')}/><section><div className="eyebrow">05 / LA COMUNIDAD</div><h2>LA VOZ<br/><em>DEL BARRIO.</em></h2><div className="rail">{[1,2].map(i=><article className="review" key={i}><small>ESPACIO DE DEMOSTRACIÓN</small><p>Las reseñas verificadas de clientes aparecerán aquí.</p></article>)}</div></section>
<Offers offers={highlights.offers} onReserve={offer=>reserve(offer.service,offer.id)}/>
<section id="reserva" className="booking" aria-labelledby="booking-title">
  <div className="booking-layout">
    <div className="booking-intro">
      <div className="eyebrow">06 / TU TURNO</div>
      <h2 id="booking-title">HAZLO<br/><em>TUYO.</em></h2>
      <p>Elige tu servicio y encuentra un horario.</p>
      <p className="booking-demo">Reserva de demostración · No genera una cita real.</p>
    </div>
    <div className="booking-card">
      {step < bookingSteps.length && (
        <ol className="booking-steps" aria-label="Pasos de la reserva">
          {bookingSteps.map((label, index) => (
            <li key={label} aria-current={step === index ? 'step' : undefined} data-done={step > index}>
              <span aria-hidden="true">{step > index ? <Check size={14}/> : index + 1}</span>{label}
            </li>
          ))}
        </ol>
      )}
      <h3 ref={bookingHeading} className="booking-step-title" tabIndex={-1}>
        {bookingTitles[step] ?? 'Demostración completada'}
      </h3>
      {bookingOffer && step < bookingSteps.length && <OfferNotice offer={bookingOffer}/>}
      {message && <p className="booking-error" role="alert">{message}</p>}
      {step === 0 && (
        <>
          <label>Servicio<select value={service} onChange={e => { setService(+e.target.value); setOfferId(null); }}>
            {services.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <div className="booking-selection">
            <img src={`/services/${selectedService.image}.jpg`} alt="" loading="lazy"/>
            <div>
              <strong>{selectedService.name}</strong>
              <p>{selectedService.desc}</p>
              <small><Clock size={14} aria-hidden="true"/> {selectedService.duration} min estimados</small>
            </div>
          </div>
          <label>Barbero<select value={barber} onChange={e => { setBarber(e.target.value); setHour(''); }}>
            {[automatic, ...demoBarbers].map(option => <option key={option}>{option}</option>)}
          </select></label>
          <button className="gold booking-primary" type="button" onClick={() => changeBookingStep(1)}>
            Elegir horario <ArrowUpRight size={19}/>
          </button>
        </>
      )}
      {step === 1 && (
        <>
          <label>Fecha<input type="date" min={localDate()} value={date} onChange={e => { setDate(e.target.value); setHour(''); }}/></label>
          <fieldset className="booking-slots">
            <legend>Horarios disponibles</legend>
            {available.map(slot => (
              <button type="button" key={slot} aria-pressed={hour === slot} onClick={() => setHour(slot)}>{slot}</button>
            ))}
          </fieldset>
          {!available.length && <p role="status">No hay horarios de demostración para esta fecha.</p>}
          <button className="gold booking-primary" type="button" disabled={!hour || !available.includes(hour)} onClick={() => changeBookingStep(2)}>
            Continuar con mis datos <ArrowUpRight size={19}/>
          </button>
        </>
      )}
      {step === 2 && (
        <form onSubmit={e => { e.preventDefault(); changeBookingStep(3); }}>
          <div className="booking-contact">
            <label>Nombre<input required pattern={'.*\\S.*'} autoComplete="name" value={name} onChange={e => setName(e.target.value)}/></label>
            <label>Teléfono<input type="tel" required autoComplete="tel" pattern={'[+0-9 \\(\\)\\-]{7,20}'} value={phone} onChange={e => setPhone(e.target.value)}/></label>
          </div>
          <button className="gold booking-primary" type="submit">Revisar mis datos <ArrowUpRight size={19}/></button>
        </form>
      )}
      {step === 3 && (
        <>
          <div className="summary booking-summary">
            <strong>{selectedService.name}</strong>
            <p><CalendarDays size={16} aria-hidden="true"/> <time dateTime={date}>{date}</time> · {hour} · {selectedService.duration} min</p>
            <p>{barber}{!bookingOffer && ' · Precio por confirmar'}</p>
            {fav.length > 0 && <p>Estilos guardados: {fav.join(', ')}</p>}
          </div>
          <dl className="booking-review">
            <div><dt>Nombre</dt><dd>{name.trim()}</dd></div>
            <div><dt>Teléfono</dt><dd>{phone.trim()}</dd></div>
          </dl>
          <button className="gold booking-primary" type="button"
            onClick={() => { confirm(); requestAnimationFrame(() => bookingHeading.current?.focus()); }}>
            Confirmar datos <Check size={19}/>
          </button>
        </>
      )}
      {step === bookingSteps.length && (
        <div className="booking-success">
          <span><Check size={26} aria-hidden="true"/></span>
          <p><strong>{confirmedBarber}</strong></p>
          <p>El horario quedó registrado en este navegador. No se envió ninguna cita ni dato personal.</p>
          <button className="gold booking-primary" type="button" onClick={() => { setHour(''); setOfferId(null); changeBookingStep(0); }}>
            Nueva reserva <ArrowUpRight size={19}/>
          </button>
        </div>
      )}
      {step > 0 && step < bookingSteps.length && (
        <button className="back booking-back" type="button" onClick={() => changeBookingStep(step - 1)}>
          <ArrowLeft size={16}/> {step === 3 ? 'Editar mis datos' : 'Volver'}
        </button>
      )}
    </div>
  </div>
</section></main><footer><div className="brand">NAT<span>GOLD</span></div><p>{config.address}<br/>{config.hours}</p>{config.whatsapp&&<a href={`https://wa.me/${config.whatsapp}`}>WhatsApp</a>}{config.instagram&&<a href={config.instagram}>Instagram</a>}{config.maps&&<a href={config.maps}>Ubicación</a>}<p>Contacto y redes pendientes de configuración.</p><button className="outline" onClick={()=>go('reserva')}>Reservar</button></footer><button hidden={!pastHero} className="floating" onClick={()=>go('reserva')}><Scissors size={17}/> RESERVAR <ArrowUpRight size={16}/></button></div>}
createRoot(document.getElementById('root')!).render(new URLSearchParams(window.location.search).get('panel') === '1' ? <ContentPanel/> : <App/>);
