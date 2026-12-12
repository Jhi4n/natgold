import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build, createServer, loadEnv } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  mode: { type: 'string', default: 'production' },
  outDir: { type: 'string', default: 'dist' },
} });
const { mode } = values;
const outDir = resolve(root, values.outDir);
const { VITE_SITE_URL: siteUrl } = loadEnv(mode, root, 'VITE_');

await build({ root, mode, build: { outDir } });

const template = (await readFile(join(outDir, 'index.html'), 'utf8'))
  .replace(/^[ \t]*<(?:title>[^<]*<\/title|meta name="description"[^>]*)>\r?\n/gm, '');
const rootElement = /<div id="root">\s*<\/div>/;

if (!rootElement.test(template) || !template.includes('</head>')) {
  throw new Error('La plantilla de Vite debe incluir el contenedor #root vacío y la etiqueta </head>.');
}

// Load the same React components on the server without starting a development listener.
const ssr = await createServer({
  root,
  mode,
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  ssr: { noExternal: ['gsap'] },
});

try {
  const { publicPaths, getSiteOrigin, renderRoute, renderRouteHead, renderSitemap } = await ssr.ssrLoadModule('/src/entry-server.tsx');
  const origin = getSiteOrigin(siteUrl);
  if (siteUrl?.trim() && !origin) {
    throw new Error('VITE_SITE_URL debe ser la URL HTTPS del dominio de producción, sin ruta, consulta ni fragmento.');
  }

  for (const path of [...publicPaths, '/404']) {
    const pageTemplate = path === '/' ? template : template.replace(/^[ \t]*<link rel="preload" href="\/sculpture\.png"[^>]*>\r?\n/gm, '');
    const html = pageTemplate
      .replace('</head>', () => `  ${renderRouteHead(path, origin)}\n</head>`)
      .replace(rootElement, () => `<div id="root" data-prerendered="${path}">${renderRoute(path)}</div>`);
    const filename = path === '/404' ? join(outDir, '404.html') : join(outDir, path.slice(1), 'index.html');

    await mkdir(dirname(filename), { recursive: true });
    await writeFile(filename, html);
  }

  const sitemapPath = join(outDir, 'sitemap.xml');
  if (origin) {
    await writeFile(sitemapPath, renderSitemap(origin));
  } else {
    await rm(sitemapPath, { force: true });
  }

  const robots = 'User-agent: *\nAllow: /\n';
  await writeFile(join(outDir, 'robots.txt'), origin ? `${robots}Sitemap: ${origin}/sitemap.xml\n` : robots);
  console.log(`${publicPaths.length} páginas públicas prerenderizadas y 404.html generada.`);
} finally {
  await ssr.close();
}
