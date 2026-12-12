import { createRoot, hydrateRoot } from 'react-dom/client';
import { Site } from './Site';
import { normalizePath, resolveRoute } from './routes';
import { applyRouteMeta } from './seo';
import './style.css';

const root = document.getElementById('root')!;
const path = normalizePath(window.location.pathname);
const isPanel = new URLSearchParams(window.location.search).get('panel') === '1';
applyRouteMeta(path, isPanel);

if (isPanel) {
  root.replaceChildren();
  void import('./ContentPanel').then(({ ContentPanel }) => createRoot(root).render(<ContentPanel/>));
} else {
  const site = <Site path={path}/>;
  const hasMatchingHtml = root.dataset.prerendered === path
    || (root.dataset.prerendered === '/404' && resolveRoute(path).kind === 'notFound');
  if (hasMatchingHtml) hydrateRoot(root, site);
  else createRoot(root).render(site);
}
