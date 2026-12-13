import { useState } from 'react';
import { ArrowUpRight, QrCode, Share2 } from 'lucide-react';
import { useBusinessProfile } from './BusinessProfile';
import { config } from './data';
import { GoldCampaignPublic } from './GoldCampaign';
import { Offers, useHighlights } from './Highlights';
import type { LoyaltyProgram } from './LoyaltyApi';
import { httpsUrl } from './content';
import { staticRoutes } from './routes';

export function MirrorVisit({ program }: { program: LoyaltyProgram | null }) {
  const profile = useBusinessProfile();
  const { offers } = useHighlights();
  const [message, setMessage] = useState('');
  const reviewUrl = httpsUrl(program?.review_url || config.reviewUrl)?.href;
  async function share() {
    const url = new URL(staticRoutes.home, window.location.origin).href;
    try {
      if (navigator.share) await navigator.share({ title: 'NATGOLD BARBERSHOP', url });
      else { await navigator.clipboard.writeText(url); setMessage('Enlace copiado para compartir con tus amigos.'); }
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'AbortError') setMessage('Puedes compartir la dirección de nuestra página principal.');
    }
  }
  return <div className="ops ops-loyalty ops-stack">
    <header className="ops-loyalty-intro"><QrCode size={32} aria-hidden="true"/><h1>Gracias por visitar NATGOLD</h1>
      <p>Esperamos que disfrutes tu nuevo estilo. Aquí tienes información para tu próxima visita.</p></header>
    <Offers offers={offers}/>
    <GoldCampaignPublic/>
    <section className="ops-card ops-stack"><h2>Comparte la experiencia</h2>
      <p>Invita a tus amigos a conocer la barbería.</p><div><button className="ops-button" type="button" onClick={() => void share()}><Share2 size={18} aria-hidden="true"/>Compartir NATGOLD</button></div>
      {reviewUrl && <><p>Si quieres, deja una reseña honesta en Google. Es voluntaria y no condiciona tu participación en la campaña.</p>
        <div><a className="ops-button" href={reviewUrl} target="_blank" rel="noopener noreferrer">Dejar una reseña<ArrowUpRight size={16} aria-hidden="true"/></a></div></>}
      {message && <p role="status">{message}</p>}
    </section>
    <section className="ops-card ops-stack"><h2>Nos vemos en tu próxima visita</h2>
      {profile.address && <p>{profile.address}</p>}{profile.hours && <p>{profile.hours}</p>}
      <div className="ops-actions"><a className="ops-button" href={staticRoutes.services}>Ver servicios</a>
        {profile.whatsappUrl && <a className="ops-button" href={profile.whatsappUrl} data-digital-event="whatsapp" target="_blank" rel="noopener noreferrer">Consultar por WhatsApp</a>}</div>
      <p>La participación en Cliente de Oro la confirma recepción después de una visita válida. Abrir este QR no registra una visita ni una participación.</p>
    </section>
  </div>;
}
