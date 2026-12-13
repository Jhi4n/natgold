import { config, services } from './data';

export const staticRoutes = {
  home: '/',
  services: '/servicios',
  barbers: '/barberos',
  gallery: '/galeria',
  promotions: '/promociones',
  visit: '/visitanos',
  about: '/nosotros',
  contact: '/contacto',
  loyalty: '/fidelidad',
} as const;

type StaticRouteKind = keyof typeof staticRoutes;
type Service = (typeof services)[number];

const staticKinds = Object.keys(staticRoutes) as StaticRouteKind[];

export function servicePath(slug: string) {
  return `${staticRoutes.services}/${encodeURIComponent(slug)}`;
}

export const publicPaths = [...Object.values(staticRoutes), ...services.map(service => servicePath(service.slug))];

export function normalizePath(pathname: string) {
  return pathname.replace(/\/+$/, '') || '/';
}

export type Route =
  | { kind: StaticRouteKind; path: string }
  | { kind: 'service'; path: string; service: Service }
  | { kind: 'notFound'; path: string };

export function resolveRoute(pathname: string): Route {
  const path = normalizePath(pathname);
  const kind = staticKinds.find(candidate => staticRoutes[candidate] === path);
  if (kind) return { kind, path };

  const service = services.find(item => servicePath(item.slug) === path);
  return service ? { kind: 'service', path, service } : { kind: 'notFound', path };
}

const area = [config.sector, config.city].filter(Boolean).join(', ');
const brand = config.name;
const sculpture = '/sculpture.png';

const routeCopy = {
  home: {
    title: `Barbería en ${area} | ${brand}`,
    description: `Conoce ${brand} en ${area}. Explora cortes de cabello, fades, taper y servicios de barba.`,
  },
  services: {
    title: `Servicios de barbería en ${area} | ${brand}`,
    description: `Explora los servicios de ${brand} en ${area}: cortes, fades, taper, arreglo de barba y afeitado clásico.`,
  },
  barbers: {
    title: `Barberos en ${area} | ${brand}`,
    description: `Conoce el equipo y el oficio de barbería de ${brand} en ${area}.`,
  },
  gallery: {
    title: `Galería de barbería en ${area} | ${brand}`,
    description: `Explora la galería de ${brand} y descubre el estilo de nuestra barbería en ${area}.`,
  },
  promotions: {
    title: `Promociones de barbería en ${area} | ${brand}`,
    description: `Consulta las promociones vigentes de ${brand} en ${area} y los detalles de cada oferta publicada.`,
  },
  visit: {
    title: `Visítanos en ${area} | ${brand}`,
    description: `Encuentra la información para visitar ${brand} en ${area}.`,
  },
  about: {
    title: `Sobre ${brand} | Barbería en ${area}`,
    description: `Conoce la identidad de ${brand}, nuestra barbería en ${area} y lo que entendemos por el arte del corte.`,
  },
  contact: {
    title: `Contacto en ${area} | ${brand}`,
    description: `Encuentra los canales de contacto de ${brand}, barbería en ${area}.`,
  },
  loyalty: {
    title: `Fidelidad | ${brand}`,
    description: `Gracias por visitar ${brand}. Consulta promociones, Cliente de Oro e información para tu próxima visita.`,
  },
} satisfies Record<StaticRouteKind, { title: string; description: string }>;

export function getRouteMeta(pathname: string) {
  const route = resolveRoute(pathname);

  if (route.kind === 'notFound') {
    return {
      path: route.path, title: `Página no encontrada | ${brand}`,
      description: `La página que buscas no está disponible en ${brand}.`,
      image: sculpture, indexable: false,
    };
  }

  if (route.kind === 'service') {
    const { service } = route;
    return {
      path: route.path, title: `${service.name} en ${area} | ${brand}`,
      description: `${service.desc} Conoce este servicio de ${brand} en ${area}.`,
      image: `/services/${service.image}.jpg`, indexable: true,
    };
  }

  return { path: route.path, ...routeCopy[route.kind], image: sculpture, indexable: route.kind !== 'loyalty' };
}
