/** Plugin "source-viewer-routes". The source viewer: a source link in a reply opens on the passage or picture that backs it. */
import { BrowserPlugin } from '../../plugins/browser.js';
import { IMAGE_SOURCE_CSP, extractPageText, looksLikeImage, parseSourceQuery, sourceErrorPage, sourceImagePage, sourceTextPage } from '../sources.js';
import { injectAmbient } from '../ambient.js';
import type { ServerPlugin } from '../server-plugins.js';

export const sourceViewerRoutes: ServerPlugin = {
  id: 'source-viewer-routes',
  description: 'The source viewer: a source link in a reply opens on the passage or picture that backs it.',
  order: 110,
  routes: [
    // ── Source viewer: a source link from a reply opens here, on the passage that backs the claim (or the part of
    // the picture that matters). Behind the same login as everything else, and the page is fetched with the browser
    // plugin's private-address block, so it cannot be pointed at this machine or its network. See interface/sources.ts.
    {
      match: (pathname, method) => pathname === '/source' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, req, res }) => {
        const q = parseSourceQuery(new URL(req.url ?? '/', 'http://localhost').searchParams);
        if (!q) { server.sendHtml(res, sourceErrorPage(null, 'That is not a web address this viewer can open. Only http and https addresses work.')); return true; }
        if (q.box || looksLikeImage(q.url)) {
          server.setSecurityHeaders(res);
          res.setHeader('Content-Security-Policy', IMAGE_SOURCE_CSP);
          res.setHeader('Referrer-Policy', 'no-referrer');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(injectAmbient(sourceImagePage(q)));
          return true;
        }
        try {
          server.sourceBrowser ??= new BrowserPlugin({ id: 'source-viewer', name: 'Source viewer', type: 'api-connection', capabilities: ['browser'] });
          const html = await server.sourceBrowser.fetchUrl(q.url);
          server.sendHtml(res, sourceTextPage(q, extractPageText(html)));
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          server.sendHtml(res, sourceErrorPage(q, /^Security Error/.test(why) ? 'That address is on this computer or its network, so it is not opened here.' : `The page could not be read (${why}). Use "Open the original" to try it in your browser.`));
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
