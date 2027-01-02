import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUpRight, CalendarDays, CreditCard, House, Menu, MessageCircle, ScanFace, Scissors, Sparkles, Tag, X } from 'lucide-react';
import { config } from './data';
import { httpsUrl } from './content';
import { resolveRoute, staticRoutes } from './routes';
import {
  AboutPage, ActionLink, area, BarbersPage, ContactLinks, ContactPage, GalleryPage,
  PageIntro, ServicePage, ServicesPage,
} from './BusinessPages';
import { BusinessProfile, useBusinessProfile } from './BusinessProfile';
import { PublicCombos, ComboVisitIntent } from './PublicCombos';
import { FromTheChair, Offers, useHighlights } from './Highlights';
import { useDigitalTracking } from './DigitalImpact';
import { GoldCampaignPublic } from './GoldCampaign';
import { LoyaltyPage } from './Loyalty';
import { Ritual } from './Ritual';
import { StyleFinder } from './StyleFinder';
import { Visit } from './Visit';

const navigation = [
  ['Servicios', staticRoutes.services], ['Barberos', staticRoutes.barbers], ['Galería', staticRoutes.gallery],
  ['Promociones', staticRoutes.promotions], ['Visítanos', staticRoutes.visit], ['Nosotros', staticRoutes.about],
  ['Contacto', staticRoutes.contact], ['Fidelidad', staticRoutes.loyalty],
  ['Mi estilo', `${staticRoutes.home}#estilos`],
] as const;

const primaryNavigation = [
  ['Inicio', staticRoutes.home],
  ['Cortes', staticRoutes.services],
  ['Mi estilo', `${staticRoutes.home}#estilos`],
  ['Barberos', staticRoutes.barbers],
  ['Fidelidad', staticRoutes.loyalty],
  ['Promociones', staticRoutes.promotions],
] as const;

function SiteHeader({ path }: { path: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const { whatsappUrl } = useBusinessProfile();
  const visitHref = whatsappUrl
    ? `${whatsappUrl}?text=${encodeURIComponent('Hola NATGOLD, quisiera consultar disponibilidad para mi próximo corte.')}`
    : staticRoutes.visit;
  const visitLabel = whatsappUrl ? 'Agendar por WhatsApp' : 'Planear visita';

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 28);
    const desktop = window.matchMedia('(min-width: 1120px)');
    const closeOnDesktop = () => { if (desktop.matches) setMenuOpen(false); };
    update();
    window.addEventListener('scroll', update, { passive: true });
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      window.removeEventListener('scroll', update);
      desktop.removeEventListener('change', closeOnDesktop);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [menuOpen]);

  return <header ref={header} className="site-header" data-scrolled={scrolled ? '' : undefined}
    data-menu-open={menuOpen ? '' : undefined} onKeyDown={event => {
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }}>
    <a href={path === staticRoutes.home ? '#inicio' : staticRoutes.home} className="brand" aria-label="NATGOLD, inicio" onClick={() => setMenuOpen(false)}>
      <img className="brand-horizontal" src="/brand/natgold-horizontal.svg" alt="" width={1580} height={384} decoding="async"/>
    </a>
    <nav className="site-desktop-nav" aria-label="Navegación principal">
      {primaryNavigation.map(([label, href]) => <a key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</a>)}
    </nav>
    <div className="site-header-actions">
      {whatsappUrl && <a className="site-whatsapp" href={whatsappUrl} aria-label="WhatsApp de NATGOLD"><MessageCircle size={19} aria-hidden="true"/></a>}
      <a className="site-visit-cta" href={visitHref}><CalendarDays size={16} aria-hidden="true"/><span>{visitLabel}</span></a>
    </div>
    <div className="site-phone-actions">
      <a className="site-phone-promos" href={staticRoutes.promotions}><Sparkles size={14} aria-hidden="true"/>Promos</a>
      <a className="site-phone-card" href={staticRoutes.loyalty}>Mi tarjeta</a>
    </div>
    <button ref={menuButton} className="icon site-menu-toggle" type="button" aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}
      aria-expanded={menuOpen} aria-controls="site-navigation" onClick={() => setMenuOpen(open => !open)}>
      {menuOpen ? <X aria-hidden="true"/> : <Menu aria-hidden="true"/>}
    </button>
    <nav id="site-navigation" className="site-nav site-mobile-nav" aria-label="Navegación móvil" hidden={!menuOpen}>
      {primaryNavigation.map(([label, href]) => <a key={href} href={href} aria-current={path === href ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
        {label}<ArrowUpRight size={16} aria-hidden="true"/>
      </a>)}
      <div className="site-menu-secondary">
        {navigation.filter(([,href]) => !primaryNavigation.some(([,primaryHref]) => primaryHref === href)).map(([label, href]) =>
          <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}<ArrowUpRight size={14} aria-hidden="true"/></a>)}
      </div>
      {whatsappUrl && <a href={whatsappUrl} onClick={() => setMenuOpen(false)}>WhatsApp <MessageCircle size={16} aria-hidden="true"/></a>}
    </nav>
  </header>;
}

const phoneNavigation = [
  { label: 'Inicio', href: staticRoutes.home, icon: House },
  { label: 'Cortes', href: staticRoutes.services, icon: Scissors },
  { label: 'Promos', href: staticRoutes.promotions, icon: Tag },
  { label: 'Club', href: staticRoutes.loyalty, icon: CreditCard },
  { label: 'Mi estilo', href: `${staticRoutes.home}#estilos`, icon: ScanFace },
] as const;

function SiteBottomNav({ path }: { path: string }) {
  const [hash, setHash] = useState('');
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const activeHref = path === staticRoutes.home
    ? ['#estilos','#asesor'].includes(hash) ? `${staticRoutes.home}#estilos`
      : ['#servicios','#combos'].includes(hash) ? staticRoutes.services
      : ['#ofertas','#promociones'].includes(hash) ? staticRoutes.promotions : staticRoutes.home
    : path.startsWith(`${staticRoutes.services}/`) ? staticRoutes.services : path;
  return <nav className="site-bottom-nav" aria-label="Navegación inferior">
    {phoneNavigation.map(({label,href,icon:Icon}) => <a key={href} href={href}
      aria-current={activeHref === href ? (href === path ? 'page' : 'location') : undefined}>
      <Icon size={21} strokeWidth={1.7} aria-hidden="true"/><span>{label}</span>
    </a>)}
  </nav>;
}

function SiteFooter({ path }: { path: string }) {
  const { address, hours } = useBusinessProfile();
  return <footer className="site-footer">
    <div>
      <a href={staticRoutes.home} className="brand" aria-label="NATGOLD, inicio"><img className="brand-full" src="/brand/natgold-logo.svg" alt="" width={996} height={651} loading="lazy" decoding="async"/></a>
      <address>{address && <>{address}<br/></>}{area}, {config.country}</address>
      {hours && <p>{hours}</p>}
      <ContactLinks includeReviews/>
    </div>
    <ul className="footer-links" aria-label="Explorar NATGOLD">
      {navigation.map(([label, href]) => <li key={href}>
        <a href={href} aria-current={path === href ? 'page' : undefined}>{label}</a>
      </li>)}
    </ul>
  </footer>;
}

function VisitSection({ heading, showMap = false }: { heading?: string; showMap?: boolean }) {
  const { address, hours, maps, mapsUrl, whatsappUrl } = useBusinessProfile();
  return <Visit heading={heading} city={config.city} country={config.country}
    address={address || undefined} hours={hours || undefined}
    sector={config.sector || undefined} mapsUrl={mapsUrl}
    mapsEmbedUrl={showMap && maps === config.maps ? config.mapsEmbed : undefined} whatsappUrl={whatsappUrl}/>;
}

function Gallery() {
  const highlights = useHighlights();
  return <GalleryPage><FromTheChair videos={highlights.videos} featured={highlights.featured}/></GalleryPage>;
}

function Promotions() {
  const { offers } = useHighlights();
  return <>
    <PageIntro title="Promociones y sorteos">
      <p>Consulta las promociones vigentes y las condiciones de participación en los sorteos de NATGOLD BARBERSHOP.</p>
    </PageIntro>
    <Offers offers={offers}/>
    <GoldCampaignPublic/>
  </>;
}

export function Site({ path }: { path: string }) {
  return <BusinessProfile><PublicSite path={path}/></BusinessProfile>;
}

function PublicSite({ path }: { path: string }) {
  const route = resolveRoute(path);
  const { name } = useBusinessProfile();
  useDigitalTracking(route.path);
  if (route.kind === 'home') return <Home/>;

  const page = (() => {
    switch (route.kind) {
      case 'services': return <ServicesPage/>;
      case 'service': return <ServicePage service={route.service}/>;
      case 'barbers': return <BarbersPage/>;
      case 'gallery': return <Gallery/>;
      case 'promotions': return <Promotions/>;
      case 'visit': return <>
        <PageIntro title={`Visítanos en ${config.city}`}><p>Planea tu visita a {name}.</p></PageIntro>
        <ComboVisitIntent/>
        <VisitSection heading="Cómo llegar" showMap/>
      </>;
      case 'about': return <AboutPage/>;
      case 'contact': return <ContactPage/>;
      case 'loyalty': return <LoyaltyPage/>;
      case 'notFound': return <PageIntro title="Página no encontrada">
        <p>Explora los servicios y la información de NATGOLD BARBERSHOP.</p>
        <ActionLink href={staticRoutes.home}>Volver al inicio</ActionLink>
      </PageIntro>;
    }
  })();

  return <div className="natgold-site inner-site">
    <SiteHeader path={path}/>
    <main>{page}</main>
    <SiteFooter path={path}/>
    <SiteBottomNav path={path}/>
  </div>;
}

const favoritesKey = 'natgold-favorite-styles';

function readFavorites(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]');
    return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function Home() {
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const shot = useRef<HTMLDivElement>(null);
  const [heroIntro, setHeroIntro] = useState(true);
  const heroVideo = useRef<HTMLVideoElement>(null);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [videoStarted, setVideoStarted] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [videoBlocked, setVideoBlocked] = useState(false);
  const videoRequested = !heroIntro && motionAllowed && !videoFailed;
  const [pastHero, setPastHero] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const highlights = useHighlights();
  const { name, whatsappUrl } = useBusinessProfile();
  const heroWhatsAppHref = whatsappUrl
    ? `${whatsappUrl}?text=${encodeURIComponent('Hola NATGOLD, quisiera información sobre sus cortes y disponibilidad.')}`
    : undefined;

  useEffect(() => {
    const { hash } = window.location;
    const skippingIntro = hash && hash !== '#inicio';
    const introRunning = shot.current?.getAnimations?.().some(animation => animation.playState !== 'finished');
    if (skippingIntro || window.scrollY > 1 || !introRunning) setHeroIntro(false);
    if (skippingIntro) {
      const target = document.getElementById(hash.slice(1));
      if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    }
    setFavorites(readFavorites());
  }, []);

  useEffect(() => {
    if (!hero.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      setPastHero(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(hero.current);
    return () => observer.disconnect();
  }, []);

  // Keep the prerendered sculpture as the initial visual; only load motion after hydration.
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: no-preference)');
    const sync = () => {
      setMotionAllowed(preference.matches);
      if (!preference.matches) setVideoStarted(false);
    };
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const video = heroVideo.current;
    if (!video || !videoRequested || videoPaused) return;
    let current = true;
    const resume = () => {
      if (!current || !video.paused) return;
      video.muted = true;
      void video.play().catch(() => {
        if (current && video.paused) setVideoBlocked(true);
      });
    };
    resume();
    // Never pause on scroll or tab changes. Retry on return only if the browser
    // suspended playback itself, and only while the user has not requested pause.
    const onVisibility = () => { if (!document.hidden) resume(); };
    document.addEventListener('visibilitychange', onVisibility);
    const observer = typeof IntersectionObserver !== 'undefined' && hero.current
      ? new IntersectionObserver(([entry]) => { if (entry.isIntersecting) resume(); })
      : null;
    if (observer && hero.current) observer.observe(hero.current);
    return () => {
      current = false;
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [videoRequested, videoPaused]);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | undefined;
    void import('./homeMotion').then(({ mountHomeMotion }) => {
      if (active && root.current) dispose = mountHomeMotion(root.current);
    });
    return () => { active = false; dispose?.(); };
  }, []);

  function toggleFavorite(name: string) {
    const next = favorites.includes(name) ? favorites.filter(item => item !== name) : [...favorites, name];
    setFavorites(next);
    try {
      localStorage.setItem(favoritesKey, JSON.stringify(next));
    } catch {
      // Favorites remain available until this page is closed.
    }
  }

  return <div ref={root} className="natgold-site home-site" data-hero-intro={heroIntro ? '' : undefined}
    onFocusCapture={heroIntro ? () => setHeroIntro(false) : undefined}>
    <SiteHeader path={staticRoutes.home}/>
    <main>
      <section id="inicio" className="hero" ref={hero}>
        <div className="hero-art" data-video-active={videoStarted && !videoPaused && motionAllowed && !videoFailed ? '' : undefined} aria-hidden="true">
          <div className="hero-shot" ref={shot} onAnimationEnd={event => { if (event.target === event.currentTarget) setHeroIntro(false); }}>
            <img src="/sculpture.png" alt="" width={735} height={491} fetchPriority="high"
              onError={() => setHeroIntro(false)}/>
          </div>
          {videoRequested && motionAllowed && !videoFailed && <div className="hero-video-frame">
            <video ref={heroVideo} className="hero-video" src="/natgold-hero.mp4"
              autoPlay={!videoPaused} muted playsInline loop preload="metadata" tabIndex={-1}
              onPlaying={() => { setVideoStarted(true); setVideoBlocked(false); }}
              onError={() => { setVideoFailed(true); setVideoStarted(false); }}/>
          </div>}
        </div>
        <div className="hero-copy">
          <div className="eyebrow">{name} / {area}</div>
          <h1>EL ESTILO<br/>SE <em>ESCULPE.</em></h1>
          <p>Cortes de precisión, cuidado de la barba y asesoramiento para encontrar tu propio estilo en {area}.</p>
          <div className="hero-actions">
            <a className="gold" href="#combos">Ver combos y precios <ArrowUpRight size={19} aria-hidden="true"/></a>
            <a className="outline hero-whatsapp-cta" href={heroWhatsAppHref || staticRoutes.contact}
              target={heroWhatsAppHref ? '_blank' : undefined} rel={heroWhatsAppHref ? 'noopener noreferrer' : undefined}
              aria-label={heroWhatsAppHref ? 'Escríbenos por WhatsApp' : 'WhatsApp pendiente de configurar; ver información de contacto'}>
              <svg className="hero-whatsapp-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.149-.67.149-.198.297-.767.967-.94 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.447-.52.149-.174.198-.298.297-.496.099-.198.05-.372-.025-.521-.074-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.009-.372-.011-.57-.011-.198 0-.52.074-.793.372-.272.297-1.04 1.016-1.04 2.479 0 1.463 1.065 2.877 1.213 3.075.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.693.626.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414-.074-.124-.272-.198-.57-.347M11.99 21.79h-.004a9.86 9.86 0 0 1-5.031-1.377l-.361-.214-3.742.982.999-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.242c.002-5.45 4.437-9.884 9.888-9.884a9.82 9.82 0 0 1 6.988 2.899 9.83 9.83 0 0 1 2.894 6.99c-.002 5.45-4.437 9.884-9.886 9.884M20.413 3.48A11.815 11.815 0 0 0 11.99 0C5.42 0 .073 5.346.071 11.916c-.001 2.1.547 4.15 1.588 5.963L0 24l6.283-1.648a11.9 11.9 0 0 0 5.701 1.451h.005c6.57 0 11.916-5.346 11.919-11.916A11.84 11.84 0 0 0 20.413 3.48"/>
              </svg>
              <span className="hero-whatsapp-label">{heroWhatsAppHref ? 'Escríbenos por WhatsApp' : <>WhatsApp<small>Número por confirmar</small></>}</span>
            </a>
          </div>
          <a className="hero-advice" href="#asesor">¿No sabes qué corte elegir? <span>Asesoramiento previo</span> <ArrowDown size={15} aria-hidden="true"/></a>
        </div>
        <span className="vertical">THE ART OF THE CUT / 01</span>
        {videoRequested && (videoStarted || videoPaused || videoBlocked) && <button
          type="button" className="hero-video-toggle" onClick={() => {
            const video = heroVideo.current;
            if (videoPaused || videoBlocked) {
              setVideoPaused(false);
              setVideoBlocked(false);
              // Play directly within the user gesture for browsers that restrict autoplay.
              if (video) { video.muted = true; void video.play().catch(() => { if (video.paused) setVideoBlocked(true); }); }
            } else {
              setVideoPaused(true);
              setVideoStarted(false);
              video?.pause();
            }
          }} aria-label={videoPaused || videoBlocked ? 'Reproducir video de NATGOLD' : 'Pausar video de NATGOLD'}>
          {videoPaused || videoBlocked ? 'Reproducir video' : 'Pausar video'}
        </button>}
      </section>
      <PublicCombos/>
      <section className="home-club-entry" id="club" aria-labelledby="home-club-title">
        <div className="home-club-icon"><CreditCard size={30} strokeWidth={1.5} aria-hidden="true"/></div>
        <div><div className="eyebrow">NATGOLD / TU ESPACIO</div><h2 id="home-club-title">TU ESTILO. <em>TU TARJETA.</em></h2>
          <p>Consulta tus visitas y los beneficios de fidelidad que estén disponibles para ti.</p></div>
        <ActionLink href={staticRoutes.loyalty} secondary>Ver mi tarjeta</ActionLink>
      </section>
      <StyleFinder favorites={favorites} onToggle={toggleFavorite}/>
      <section id="ambiente" className="home-team-entry" aria-labelledby="home-team-title">
        <div className="home-team-copy"><div className="eyebrow">NATGOLD / EL OFICIO</div>
          <h2 id="home-team-title">DETRÁS <em>DEL CORTE.</em></h2>
          <p>Conoce nuestra barbería y el trabajo del equipo. Comparte tus ideas con tu barbero antes de empezar.</p>
          <div className="home-inline-actions"><ActionLink href={staticRoutes.barbers}>Conoce a los barberos</ActionLink><ActionLink href={staticRoutes.gallery} secondary>Ver galería</ActionLink></div>
        </div>
        <img src="/services/corte.jpg" alt="" loading="lazy" decoding="async" width={480} height={360}/>
        <small className="home-team-reference">Imagen de referencia</small>
      </section>
      {highlights.videos.some(video=>httpsUrl(video.url))&&<FromTheChair videos={highlights.videos} featured={highlights.featured} linkToGallery/>}
      <div className="home-promotions-group">
        {highlights.offers.length>0?<Offers offers={highlights.offers} linkToPage/>:<section id="ofertas" className="home-promotions-entry">
          <div><div className="eyebrow">NATGOLD / BENEFICIOS</div><h2>PROMOCIONES <em>Y SORTEOS.</em></h2><p>Consulta las campañas y condiciones de participación.</p></div>
          <ActionLink href={staticRoutes.promotions} secondary>Ver promociones</ActionLink>
        </section>}
        <GoldCampaignPublic/>
      </div>
      <Ritual visitHref={staticRoutes.visit}/>
      <div id="reserva"><VisitSection showMap/></div>
    </main>
    <SiteFooter path={staticRoutes.home}/>
    <SiteBottomNav path={staticRoutes.home}/>
    <a hidden={!pastHero} className="floating" href={staticRoutes.visit}>
      <Scissors size={17} aria-hidden="true"/> VISÍTANOS <ArrowUpRight size={16} aria-hidden="true"/>
    </a>
  </div>;
}
