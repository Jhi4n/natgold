import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { defineConfig } from 'vite';
import { publicPaths } from './src/routes';

export default defineConfig(({ isPreview }) => ({
  appType: isPreview ? 'mpa' : 'spa',
  plugins: [{
    name: 'natgold-preview-routes',
    configurePreviewServer(server) {
      const paths = new Set(publicPaths);
      const notFound = resolve(server.config.root, server.config.build.outDir, '404.html');

      server.middlewares.use((request, _response, next) => {
        const url = request.url ?? '/';
        const queryIndex = url.indexOf('?');
        const pathname = queryIndex < 0 ? url : url.slice(0, queryIndex);
        const query = queryIndex < 0 ? '' : url.slice(queryIndex);

        if (pathname !== '/' && paths.has(pathname)) request.url = `${pathname}/${query}`;
        next();
      });

      return () => server.middlewares.use(async (request, response, next) => {
        const accept = request.headers.accept ?? '*/*';
        const pathname = (request.url ?? '').split('?')[0];
        const htmlRequest = accept.includes('text/html') || accept.includes('*/*');
        if (!htmlRequest || extname(pathname) || (request.method !== 'GET' && request.method !== 'HEAD')) return next();

        try {
          const page = await readFile(notFound);
          response.statusCode = 404;
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.setHeader('Content-Length', page.byteLength);
          response.end(request.method === 'HEAD' ? undefined : page);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return next();
          next(error);
        }
      });
    },
  }],
}));
