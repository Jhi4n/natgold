import { config } from './data';
import { getRouteMeta, publicPaths } from './routes';

type HeadTag = {
  element: 'meta' | 'link' | 'script';
  attributes: Record<string, string>;
  text?: string;
};

const environment = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env;
const attribute = 'data-natgold-seo';

export function getSiteOrigin(value: string | undefined) {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password) {
      return url.origin;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function salonSchema(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'HairSalon',
    name: config.name,
    url: new URL('/', origin).href,
    address: {
      '@type': 'PostalAddress',
      streetAddress: config.address,
      addressLocality: config.city,
      addressCountry: 'EC',
    },
    areaServed: config.city,
    telephone: config.phone || undefined,
    sameAs: config.instagram ? [config.instagram] : undefined,
    hasMap: config.maps || undefined,
  };
}

function routeHead(pathname: string, origin: string | undefined, panel: boolean) {
  if (panel) {
    return {
      title: `Panel de contenido | ${config.name}`,
      tags: [{ element: 'meta', attributes: { name: 'robots', content: 'noindex, nofollow' } }] satisfies HeadTag[],
    };
  }

  const meta = getRouteMeta(pathname);
  const tags: HeadTag[] = [{ element: 'meta', attributes: { name: 'description', content: meta.description } }];

  if (!meta.indexable) {
    tags.push({ element: 'meta', attributes: { name: 'robots', content: 'noindex' } });
    return { title: meta.title, tags };
  }

  tags.push(
    { element: 'meta', attributes: { property: 'og:title', content: meta.title } },
    { element: 'meta', attributes: { property: 'og:description', content: meta.description } },
    { element: 'meta', attributes: { property: 'og:type', content: 'website' } },
    { element: 'meta', attributes: { property: 'og:locale', content: 'es_EC' } },
    { element: 'meta', attributes: { property: 'og:site_name', content: config.name } },
  );

  if (origin) {
    const canonical = new URL(meta.path, origin).href;
    tags.push(
      { element: 'link', attributes: { rel: 'canonical', href: canonical } },
      { element: 'meta', attributes: { property: 'og:url', content: canonical } },
      { element: 'meta', attributes: { property: 'og:image', content: new URL(meta.image, origin).href } },
    );

    if (meta.path === '/' && config.address.trim()) {
      tags.push({
        element: 'script', attributes: { type: 'application/ld+json' },
        text: JSON.stringify(salonSchema(origin)).replace(/</g, '\\u003c'),
      });
    }
  }

  return { title: meta.title, tags };
}

function escapeMarkup(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderRouteHead(pathname: string, origin: string | undefined) {
  const { title, tags } = routeHead(pathname, origin, false);
  return [
    `<title>${escapeMarkup(title)}</title>`,
    ...tags.map(({ element, attributes, text }) => {
      const serialized = Object.entries(attributes).map(([name, value]) => `${name}="${escapeMarkup(value)}"`).join(' ');
      const openingTag = `<${element} ${attribute} ${serialized}>`;
      return element === 'script' ? `${openingTag}${text}</script>` : openingTag;
    }),
  ].join('\n  ');
}

export function applyRouteMeta(pathname: string, isPanel = false) {
  const { title, tags } = routeHead(pathname, getSiteOrigin(environment.VITE_SITE_URL), isPanel);
  document.title = title;
  document.head.querySelectorAll(`[${attribute}], meta[name="description"]`).forEach(node => node.remove());

  for (const { element, attributes, text } of tags) {
    const node = document.createElement(element);
    node.setAttribute(attribute, '');
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    document.head.appendChild(node);
  }
}

export function renderSitemap(origin: string) {
  const entries = publicPaths.filter(path => getRouteMeta(path).indexable)
    .map(path => `  <url><loc>${escapeMarkup(new URL(path, origin).href)}</loc></url>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries, '</urlset>', ''].join('\n');
}
