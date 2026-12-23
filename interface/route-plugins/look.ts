/** Plugin "look-routes". The look every page shares: the ambient stylesheet and the ring behind each page. */
import { AMBIENT_CSS, AMBIENT_JS, isAmbientRoute } from '../ambient.js';
import { contentEtag, sendBody } from '../http-compress.js';
import type { ServerPlugin } from '../server-plugins.js';

/** ETags of the two fixed assets, computed on the first request. */
let ambientCssEtag: string | undefined;
let ambientJsEtag: string | undefined;

export const lookRoutes: ServerPlugin = {
  id: 'look-routes',
  description: 'The look every page shares: the ambient stylesheet and the ring behind each page.',
  order: 116,
  routes: [
    // The ring behind every page (ambient.ts). Plain text, no secrets.
    {
      match: (pathname, method) => isAmbientRoute(pathname, method),
      isPublic: (pathname, method) => isAmbientRoute(pathname, method),
      handle: async ({ server, res, pathname }) => {
        server.setSecurityHeaders(res);
        const css = pathname === '/ambient.css';
        // Fixed content: one ETag per asset for the life of the process, and its gzipped copy kept (bounded).
        sendBody(res, 200, css ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', css ? AMBIENT_CSS : AMBIENT_JS, {
          headers: { 'Cache-Control': 'no-cache' },
          etag: css ? (ambientCssEtag ??= contentEtag(AMBIENT_CSS)) : (ambientJsEtag ??= contentEtag(AMBIENT_JS)),
          cacheCompressed: true,
        });
        return true;
      },
    },
  ],
  start: () => undefined,
};
