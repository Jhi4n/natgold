import { useEffect, useState } from 'react';
import { ArrowUpRight, Pause, Play } from 'lucide-react';
import { emptyContent, httpsUrl, offerTime, readContent, videoPlayer } from './content';
import type { Offer, Video } from './content';
import { services } from './data';

const usd = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const expiry = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil',
});

const featuredInstagram: Video = {
  id: 'instagram-DfKi-FwtcXc',
  title: 'NATGOLD en Instagram',
  url: 'https://www.instagram.com/p/DfKi-FwtcXc/',
  cover: '',
  service: null,
};

export function activeOffer(offer: Offer, now = Date.now()) {
  return offerTime(offer.starts) <= now && now < offerTime(offer.ends);
}

export function useHighlights() {
  const [content, setContent] = useState(emptyContent);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let active = true;
    readContent().then(({ data }) => {
      if (active) {
        setNow(Date.now());
        setContent(data);
      }
    }).catch(console.error);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const boundaries = content.offers.flatMap(offer => [offerTime(offer.starts), offerTime(offer.ends)]);
    const next = Math.min(...boundaries.filter(time => time > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, next - Date.now())));
    return () => window.clearTimeout(timer);
  }, [content.offers, now]);

  return { ...content, now, offers: content.offers.filter(offer => activeOffer(offer, now)) };
}

function VideoCard({ video, featured, playing, onPlay, onReserve }: {
  video: Video; featured?: boolean; playing: boolean; onPlay: () => void; onReserve: (id: number) => void;
}) {
  const player = videoPlayer(video.url);
  const original = httpsUrl(video.url)?.href;
  const service = services.find(item => item.id === video.service);
  const cover = httpsUrl(video.cover)?.href ?? (service ? `/services/${service.image}.jpg` : '/sculpture.png');
  if (!original) return null;

  return (
    <article className="video-card">
      <div className="video-media">
        {playing && player?.kind === 'embed' ? (
          <iframe src={player.url} title={video.title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen/>
        ) : playing && player?.kind === 'file' ? (
          <video src={player.url} controls autoPlay playsInline aria-label={video.title}/>
        ) : player ? (
          <button type="button" onClick={onPlay} aria-label={`Reproducir ${video.title}`}>
            <img src={cover} alt="" loading="lazy"/><Play aria-hidden="true"/>
          </button>
        ) : (
          <a href={original} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${video.title}`}>
            <img src={cover} alt="" loading="lazy"/><ArrowUpRight aria-hidden="true"/>
          </a>
        )}
      </div>
      <div className="highlight-copy">
        {featured && <small className="highlight-tag">Video destacado</small>}
        <h3>{video.title}</h3>
        <div className="highlight-links">
          <a href={original} target="_blank" rel="noopener noreferrer">Ver publicación <ArrowUpRight size={15}/></a>
          {service && <button type="button" onClick={() => onReserve(service.id)}>Reservar {service.name.toLowerCase()}</button>}
        </div>
      </div>
    </article>
  );
}

export function FromTheChair({ videos, featured, onReserve }: {
  videos: Video[]; featured: string | null; onReserve: (id: number) => void;
}) {
  const [playing, setPlaying] = useState<string | null>(null);
  const published = videos.filter(video => httpsUrl(video.url));
  const spotlight = published.find(video => video.id === featured)
    ?? (published.length ? undefined : featuredInstagram);
  const others = published.filter(video => video.id !== spotlight?.id);
  const card = (video: Video, isFeatured = false) => (
    <VideoCard key={video.id} video={video} featured={isFeatured} playing={playing === video.id}
      onPlay={() => setPlaying(video.id)} onReserve={onReserve}/>
  );

  return (
    <section id="videos" className="highlights" aria-labelledby="videos-title">
      <h2 id="videos-title">DESDE <em>LA SILLA.</em></h2>
      <p>Cortes, detalles y consejos del barbero.</p>
      {spotlight && <div className="video-spotlight">{card(spotlight, true)}</div>}
      {others.length > 0 && <div className="video-grid">{others.map(video => card(video))}</div>}
    </section>
  );
}

export function Offers({ offers, onReserve }: { offers: Offer[]; onReserve: (offer: Offer) => void }) {
  return (
    <section id="ofertas" className="light highlights" aria-labelledby="offers-title">
      <h2 id="offers-title">OFERTAS <em>ACTIVAS.</em></h2>
      {offers.length === 0 && <OfferExamples/>}
      {offers.length > 0 && <div className="offer-grid">
        {offers.map(offer => {
          const service = services.find(item => item.id === offer.service);
          return (
            <article className="promo-poster" key={offer.id}>
              <img src={service ? `/services/${service.image}.jpg` : '/sculpture.png'} alt="" loading="lazy"/>
              <div className="promo-copy">
                <p className="promo-caption">{service?.name}</p>
                <h3>{offer.title}</h3>
                <p>{offer.terms}</p>
                <p className="promo-caption">Hasta el {expiry.format(offerTime(offer.ends))} (Ecuador)</p>
              </div>
              <button className="promo-ticket" type="button" onClick={() => onReserve(offer)}>
                <span>Reservar esta oferta <ArrowUpRight size={17}/></span><strong>{usd.format(offer.price)}</strong>
              </button>
            </article>
          );
        })}
      </div>}
    </section>
  );
}

const offerExamples = [
  { title: 'Corte + barba', subtitle: 'Un combo para renovar tu estilo', image: '/services/corte-y-barba.jpg' },
  { title: 'Semana de fade', subtitle: 'Una promo de temporada para tu degradado', image: '/services/fade.jpg' },
  { title: 'Afeitado clásico', subtitle: 'Un ritual para el fin de semana', image: '/services/afeitado.jpg' },
];

function OfferExamples() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (paused || hovered) return;
    const timer = window.setTimeout(() => {
      setIndex(current => (current + 1) % offerExamples.length);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [index, paused, hovered]);

  const example = offerExamples[index];
  return (
    <div className="offer-examples" role="region" aria-label="Ejemplos de promociones"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={event => {
        if (event.target.matches(':focus-visible') && !event.currentTarget.contains(event.relatedTarget)) setPaused(true);
      }}>
      <div aria-live={paused ? 'polite' : 'off'} aria-atomic="true">
        <div className="promo-poster promo-preview" key={example.title}>
          <img src={example.image} alt="" loading="lazy" decoding="async"/>
          <div className="promo-copy">
            <p className="promo-caption">Ejemplo de promoción</p>
            <h3>{example.title}</h3>
            <p>{example.subtitle}</p>
          </div>
        </div>
      </div>
      <div className="offer-example-controls">
        <div className="promo-pagination" role="group" aria-label="Elegir promoción de ejemplo">
          {offerExamples.map((item, position) => (
            <button type="button" key={item.title} aria-label={item.title} aria-current={position === index ? 'true' : undefined}
              onClick={() => { setPaused(true); setIndex(position); }}><span/></button>
          ))}
        </div>
        <button className="promo-playback" type="button" aria-label={paused ? 'Reanudar carrusel' : 'Pausar carrusel'}
          onClick={() => setPaused(current => !current)}>{paused ? <Play size={15}/> : <Pause size={15}/>}</button>
      </div>
    </div>
  );
}

export function OfferNotice({ offer }: { offer: Offer }) {
  return <p className="offer-notice">{offer.title} · {usd.format(offer.price)}<br/><small>{offer.terms}</small></p>;
}
