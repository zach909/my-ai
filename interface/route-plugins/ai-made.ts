/** Plugin "ai-made-routes". The pages (/x/<name>) and addresses (/api/x/<name>) the AI made as plugins of its own. */
import { APP_PAGE_CSP, serveAppPlugin } from '../workbench/app-plugins.js';
import type { ServerPlugin } from '../server-plugins.js';

const ADDRESS = /^\/(api\/)?x\/([a-z][a-z0-9_]{1,31})$/;

export const aiMadeRoutes: ServerPlugin = {
  id: 'ai-made-routes',
  description: 'Pages and addresses the AI made as plugins of its own, run in the sandbox.',
  order: 218,
  routes: [
    {
      match: (pathname, method) => ADDRESS.test(pathname) && (method === 'GET' || (method === 'POST' && pathname.startsWith('/api/'))),
      handle: async ({ server, req, res, pathname, method, url }) => {
        try {
          const [, api, name] = ADDRESS.exec(pathname)!;
          const body = method === 'POST' ? await server.parseBody(req, 256 * 1024) : undefined;
          const r = await serveAppPlugin(api ? 'api' : 'page', name, { method, path: pathname, query: Object.fromEntries(url.searchParams), ...(body !== undefined ? { body } : {}) });
          server.setSecurityHeaders(res);
          if (r.type.startsWith('text/html')) res.setHeader('Content-Security-Policy', APP_PAGE_CSP);
          res.writeHead(r.status, { 'Content-Type': r.type, 'Cache-Control': 'no-store' });
          res.end(r.body);
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
