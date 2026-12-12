export const config = {
  name: 'NATGOLD BARBERSHOP',
  city: 'Guayaquil',
  country: 'Ecuador',
  sector: '',
  address: '',
  hours: '',
  phone: '',
  whatsapp: '',
  instagram: '',
  maps: 'https://maps.app.goo.gl/PLEYcXFnQ9wxSECZA',
  mapsEmbed: 'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d335.24851113125646!2d-79.93574654280597!3d-2.2197720736767894!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x902d7140f9783057%3A0x62f865e9451a102c!2sNATGOLD%20Barbershop!5e1!3m2!1ses!2sec!4v1797049855548!5m2!1ses!2sec',
  reviewUrl: '',
};

export type Barber = {
  id: string;
  name: string;
  bio: string;
  photo?: string;
};

export type GalleryPhoto = {
  image: string;
  alt: string;
  caption?: string;
  barberId?: string;
  serviceSlug?: string;
};

export const barbers: Barber[] = [];
export const gallery: GalleryPhoto[] = [];

const serviceCatalog = [
  ['corte', 'Corte de cabello', 'Corte clásico o contemporáneo adaptado a la textura de tu cabello y a cómo lo peinas.', 35],
  ['fade', 'Fade especializado', 'Degradado progresivo en laterales y nuca. Elige con tu barbero dónde empieza la transición.', 45],
  ['taper', 'Taper', 'Degradado en patillas y nuca que conserva más longitud en el resto de los laterales.', 35],
  ['barba', 'Arreglo de barba', 'Perfilado de mejillas y cuello y ajuste del largo para definir la forma de la barba.', 25],
  ['corte-y-barba', 'Corte + barba', 'Corte de cabello y arreglo de barba en una visita para coordinar la forma y el acabado.', 60],
  ['afeitado', 'Afeitado clásico', 'Afeitado al ras. Conversa con tu barbero sobre el acabado y el cuidado de tu piel.', 30],
] as const;

export const services = serviceCatalog.map(([slug, name, desc, duration], id) => ({
  id, slug, name, desc, duration, image: slug, price: null as number | null,
}));
export const styles=[['Low fade','Fade','Corto','Moderno','Bajo'],['Mid fade','Fade','Corto','Moderno','Medio'],['High fade','Fade','Corto','Atrevido','Medio'],['Taper clásico','Taper','Corto','Clásico','Bajo'],['Taper moderno','Taper','Medio','Moderno','Medio'],['Crop','Texturizados','Corto','Natural','Bajo'],['Fringe','Texturizados','Medio','Atrevido','Medio'],['Messy','Texturizados','Medio','Natural','Bajo'],['Pompadour','Clásicos','Medio','Clásico','Medio'],['Slick back','Clásicos','Medio','Clásico','Medio'],['Side part','Clásicos','Medio','Clásico','Bajo'],['Flow','Largo','Largo','Natural','Bajo'],['Bro flow','Largo','Largo','Natural','Medio']].map(([name,category,length,vibe,care])=>({name,category,length,vibe,care,hair:'Según textura y densidad; consultar al barbero'}));
