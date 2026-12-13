import { useEffect, useState } from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import { emptyContent, httpsUrl, offerTime, readContent, videoPlayer } from './content';
import type { Offer, Video } from './content';
import { services } from './data';
import { ActionLink } from './BusinessPages';
import { useBusinessProfile } from './BusinessProfile';
import { servicePath, staticRoutes } from './routes';

const usd = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const expiry = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil',
});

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

function VideoCard({ video, featured, playing, onPlay }: {
  video: Video; featured?: boolean; playing: boolean; onPlay: () => void;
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
          {service && <a href={servicePath(service.slug)}>Ver {service.name.toLowerCase()}</a>}
        </div>
      </div>
    </article>
  );
}

export function FromTheChair({ videos, featured, linkToGallery = false }: {
  videos: Video[]; featured: string | null; linkToGallery?: boolean;
}) {
  const [playing, setPlaying] = useState<string | null>(null);
  const published = videos.filter(video => httpsUrl(video.url));
  const spotlight = published.find(video => video.id === featured);
  const others = published.filter(video => video.id !== spotlight?.id);
  const card = (video: Video, isFeatured = false) => (
    <VideoCard key={video.id} video={video} featured={isFeatured} playing={playing === video.id}
      onPlay={() => setPlaying(video.id)}/>
  );

  if (!published.length && !linkToGallery) return null;

  return (
    <section id="videos" className="highlights" aria-labelledby="videos-title">
      <h2 id="videos-title">DESDE <em>LA SILLA.</em></h2>
      <p>Cortes, detalles y consejos del barbero.</p>
      {spotlight && <div className="video-spotlight">{card(spotlight, true)}</div>}
      {others.length > 0 && <div className="video-grid">{others.map(video => card(video))}</div>}
      {linkToGallery && <ActionLink href={staticRoutes.gallery} secondary>Ver galería de cortes</ActionLink>}
    </section>
  );
}

export function Offers({ offers, linkToPage = false }: { offers: Offer[]; linkToPage?: boolean }) {
  const { whatsappUrl } = useBusinessProfile();
  return (
    <section id="ofertas" className="light highlights" aria-labelledby="offers-title">
      <h2 id="offers-title">{linkToPage ? <>PROMOCIONES Y <em>SORTEOS.</em></> : 'Vigentes'}</h2>
      {offers.length === 0 && <p>Las promociones y sorteos vigentes aparecerán aquí.</p>}
      {offers.length > 0 && <div className="offer-grid">
        {offers.map(offer => {
          const service = services.find(item => item.id === offer.service);
          const raffle = offer.kind === 'raffle';
          const raffleUrl = raffle && offer.url ? httpsUrl(offer.url)?.href : undefined;
          const inquiry = whatsappUrl && !raffle
            ? `${whatsappUrl}?text=${encodeURIComponent(`Hola, vengo desde la web de NATGOLD. Quisiera consultar la promoción «${offer.title}».`)}`
            : staticRoutes.visit;
          return (
            <article className="promo-poster" key={offer.id}>
              <img src={service ? `/services/${service.image}.jpg` : '/sculpture.png'} alt="" loading="lazy"/>
              <div className="promo-copy">
                <p className="promo-caption">{raffle ? 'Sorteo' : service?.name ?? 'Promoción'}</p>
                <h3>{offer.title}</h3>
                <p>{offer.terms}</p>
                <p className="promo-caption">Hasta el {expiry.format(offerTime(offer.ends))} (Ecuador)</p>
              </div>
              <a className="promo-ticket" data-digital-event="promotion" href={raffleUrl ?? inquiry}>
                <span>{raffleUrl ? 'Ver bases del sorteo' : raffle ? 'Consultar en el local' : 'Consultar promoción'}
                  <ArrowUpRight size={17} aria-hidden="true"/>
                </span>
                {!raffle && offer.price !== null && <strong>{usd.format(offer.price)}</strong>}
              </a>
            </article>
          );
        })}
      </div>}
      {linkToPage && <ActionLink href={staticRoutes.promotions} secondary>Ver promociones y sorteos</ActionLink>}
    </section>
  );
}
