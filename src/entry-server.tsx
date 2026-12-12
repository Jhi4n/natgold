import React from 'react';
import { renderToString } from 'react-dom/server';
import { Site } from './Site';

export { publicPaths } from './routes';
export { getSiteOrigin, renderRouteHead, renderSitemap } from './seo';

export function renderRoute(path: string) {
  return renderToString(<Site path={path}/>);
}
