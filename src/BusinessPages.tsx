import type { ReactNode } from 'react';
import { ArrowUpRight, Clock, Instagram, MapPin, MessageCircle, Phone, Star } from 'lucide-react';
import { barbers, config, gallery, services } from './data';
import { httpsUrl } from './content';
import { useBusinessProfile } from './BusinessProfile';
import { PublicCombos } from './PublicCombos';
import { servicePath, staticRoutes } from './routes';

export type Service = typeof services[number];

export const area = [config.sector, config.city].filter(Boolean).join(', ');
export const reviewUrl = httpsUrl(config.reviewUrl)?.href;
const dollars = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

function serviceInquiry(service: Service, whatsappUrl?: string) {
  if (!whatsappUrl) return staticRoutes.visit;
  const message = `Hola, vengo desde la web de NATGOLD. Quisiera consultar por ${service.name.toLowerCase()}.`;
  return `${whatsappUrl}?text=${encodeURIComponent(message)}`;
}

export function ActionLink({ href, children, secondary = false }: { href: string; children: ReactNode; secondary?: boolean }) {
  return <a className={`${secondary ? 'outline' : 'gold'} business-action`} href={href}>
    {children} <ArrowUpRight size={18} aria-hidden="true"/>
  </a>;
}

export function PageIntro({ title, children }: { title: string; children?: ReactNode }) {
  const { name } = useBusinessProfile();
  return <section className="page-intro">
    <p className="eyebrow">{name} / {area}</p>
    <h1>{title}</h1>
    {children && <div className="page-lead">{children}</div>}
  </section>;
}

export function ContactLinks({ includeReviews = false }: { includeReviews?: boolean }) {
  const { mapsUrl, whatsappUrl, phoneUrl, instagramUrl, phone } = useBusinessProfile();
  return <div className="local-links">
    {mapsUrl && <a href={mapsUrl}><MapPin size={18} aria-hidden="true"/> Cómo llegar en Google Maps</a>}
    {whatsappUrl && <a href={whatsappUrl}><MessageCircle size={18} aria-hidden="true"/> WhatsApp</a>}
    {phoneUrl && <a href={phoneUrl}><Phone size={18} aria-hidden="true"/> {phone}</a>}
    {instagramUrl && <a href={instagramUrl}><Instagram size={18} aria-hidden="true"/> Instagram</a>}
    {includeReviews && reviewUrl && <a href={reviewUrl} data-digital-event="ignore"><Star size={18} aria-hidden="true"/> Dejar una reseña en Google</a>}
  </div>;
}

export function ServiceCards({ compact = false }: { compact?: boolean }) {
  return <div className={compact ? 'rail' : 'business-grid'}>
    {services.map(service => {
      const photo = gallery.find(entry => entry.serviceSlug === service.slug);
      return <article className="service" key={service.id}>
        <div className="service-media">
          <img src={photo?.image ?? `/services/${service.image}.jpg`} alt={photo?.alt ?? ''} loading="lazy" decoding="async"/>
          {!photo && <span className="service-reference">Imagen de referencia</span>}
        </div>
        <div className="service-copy">
          <h3>{service.name}</h3>
          <p>{service.desc}</p>
          {service.price !== null && <small>{dollars.format(service.price)}</small>}
          <ActionLink href={servicePath(service.slug)} secondary>Ver {service.name.toLowerCase()}</ActionLink>
        </div>
      </article>;
    })}
  </div>;
}

export function ServicesPage() {
  return <>
    <PageIntro title="Servicios de barbería">
      <p>Elige una experiencia NATGOLD o descubre los estilos de corte, degradados y arreglo de barba en {area}.</p>
    </PageIntro>
    <PublicCombos/>
    <section className="page-section" aria-label="Catálogo de servicios"><h2>Explora los estilos.</h2><ServiceCards/></section>
  </>;
}

export function ServicePage({ service }: { service: Service }) {
  const { whatsappUrl } = useBusinessProfile();
  const photos = gallery.filter(photo => photo.serviceSlug === service.slug);
  return <>
    <PageIntro title={service.name}>
      <p>{service.desc}</p>
      <p className="service-duration"><Clock size={18} aria-hidden="true"/> {service.duration} minutos estimados
        {service.price !== null && <> · {dollars.format(service.price)}</>}
      </p>
      <ActionLink href={serviceInquiry(service, whatsappUrl)}>{whatsappUrl ? 'Consultar por WhatsApp' : 'Planear mi visita'}</ActionLink>
    </PageIntro>
    <section className="page-section service-detail">
      {photos.length > 0 ? <GalleryGrid photos={photos}/> : <figure className="service-photo">
        <img src={`/services/${service.image}.jpg`} alt="" width={480} height={360}/>
        <figcaption>Imagen de referencia</figcaption>
      </figure>}
      <div>
        <h2>Antes del corte</h2>
        <p>Lleva una referencia o cuéntale a tu barbero cómo lo peinas y cuánto mantenimiento buscas. Así podrán elegir el acabado juntos.</p>
        <ActionLink href={staticRoutes.services} secondary>Explorar otros servicios</ActionLink>
      </div>
    </section>
  </>;
}

export function BarbersPage() {
  return <>
    <PageIntro title="Nuestros barberos">
      <p>Conversa con el equipo de NATGOLD sobre tu próximo corte, tu barba y el acabado que quieres conseguir.</p>
      <ActionLink href={staticRoutes.visit}>Visítanos en {config.city}</ActionLink>
    </PageIntro>
    {barbers.length > 0 && <section className="page-section" aria-label="Equipo de NATGOLD">
      <div className="business-grid">
        {barbers.map(barber => <article key={barber.id} className="business-card">
          {barber.photo && <img src={barber.photo} alt={barber.name} loading="lazy" decoding="async"/>}
          <div><h2>{barber.name}</h2><p>{barber.bio}</p></div>
        </article>)}
      </div>
    </section>}
  </>;
}

function GalleryGrid({ photos }: { photos: typeof gallery }) {
  return <div className="business-grid">
    {photos.map(photo => {
      const barber = barbers.find(item => item.id === photo.barberId);
      const service = services.find(item => item.slug === photo.serviceSlug);
      return <figure className="business-card" key={photo.image}>
        <img src={photo.image} alt={photo.alt} loading="lazy" decoding="async"/>
        {(photo.caption || service || barber) && <figcaption>
          {photo.caption && <p>{photo.caption}</p>}
          {service && <a href={servicePath(service.slug)}>{service.name}</a>}
          {barber && <p>Por {barber.name}</p>}
        </figcaption>}
      </figure>;
    })}
  </div>;
}

export function GalleryPage({ children }: { children: ReactNode }) {
  return <>
    <PageIntro title="Galería de cortes">
      <p>Busca una referencia para tu próximo corte, degradado o arreglo de barba.</p>
    </PageIntro>
    <section className="page-section page-gallery" aria-label={gallery.length ? 'Cortes de NATGOLD' : 'Referencias de cortes'}>
      {gallery.length > 0 ? <GalleryGrid photos={gallery}/> : <GalleryGrid photos={services.map(service => ({
        image: `/services/${service.image}.jpg`, alt: `Referencia de ${service.name.toLowerCase()}`,
        caption: 'Imagen de referencia', serviceSlug: service.slug,
      }))}/>}
    </section>
    {children}
  </>;
}

export function AboutPage() {
  const { name } = useBusinessProfile();
  return <>
    <PageIntro title="El estilo se esculpe">
      <p>{name} es una barbería en {area}. Aquí puedes hablar con tu barbero de lo que buscas y elegir el corte o el arreglo de barba que se adapte a tu estilo.</p>
      <ActionLink href={staticRoutes.barbers}>Conoce al equipo</ActionLink>
    </PageIntro>
    <section className="page-section about-visit">
      <h2>Ven a NATGOLD</h2>
      <p>Explora el catálogo, guarda un estilo que te guste o trae tu propia referencia al local.</p>
      <ActionLink href={staticRoutes.visit} secondary>Planear mi visita</ActionLink>
    </section>
  </>;
}

export function ContactPage() {
  const details = useBusinessProfile();
  return <>
    <PageIntro title="Contacto">
      <p>Habla con NATGOLD BARBERSHOP para consultar por un servicio o preparar tu visita en {area}.</p>
    </PageIntro>
    <section className="page-section contact-details" aria-label="Datos de contacto">
      <h2>{details.name}</h2>
      <address>{details.address && <>{details.address}<br/></>}{area}, {config.country}</address>
      {details.hours && <p>{details.hours}</p>}
      <ContactLinks includeReviews/>
      {!details.mapsUrl && !details.whatsappUrl && !details.phoneUrl && !details.instagramUrl && <p>Los canales de contacto se publicarán cuando estén confirmados.</p>}
      <ActionLink href={staticRoutes.visit} secondary>Ver información de la visita</ActionLink>
    </section>
  </>;
}
