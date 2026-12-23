/** Plugin "os-buttons-routes". Prompt buttons in the app menu or on the desktop, and the page a button opens. */
import { OsButtonError, isUnavailable as osButtonUnavailable } from '../../models && skills/core/os-buttons.js';
import { askPage } from '../prompt-buttons.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

export const osButtonsRoutes: ServerPlugin = {
  id: 'os-buttons-routes',
  description: 'Prompt buttons in the app menu or on the desktop, and the page a button opens.',
  order: 114,
  routes: [
    // ── OS buttons: a prompt button the AI proposed with [[put: Label | prompt | desktop]], put on this computer's
    // app menu or desktop only after the owner has seen the exact file and approved it (see
    // models && skills/core/os-buttons.ts). Nothing here is reachable from a chat turn. The page a launcher opens
    // sends the stored prompt itself, and sends it on arrival only when the browser says the person navigated here.
    {
      match: (pathname, method) => /^\/ask\/([a-z0-9-]{1,48})$/.test(pathname) && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, req, res, pathname }) => {
        const askPageMatch = pathname.match(/^\/ask\/([a-z0-9-]{1,48})$/);
        const button = server.osButtons.get(askPageMatch[1]);
        if (!button) { server.sendJson(res, { error: 'No such button.' }, 404); return true; }
        server.sendHtml(res, askPage(button, String(req.headers['sec-fetch-site'] ?? '') === 'none'));
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/os-buttons' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { buttons: server.osButtons.list().map(b => ({ id: b.id, label: b.label, prompt: b.prompt, createdAt: b.createdAt, launcher: b.launcher ?? null })) });
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/os-buttons(?:\/([a-z0-9-]{1,48})(?:\/(preview|place))?)?$/.test(pathname) && (method === 'POST' || method === 'DELETE'),
      handle: async ({ server, req, res, pathname, method }) => {
        const osButtonMatch = pathname.match(/^\/api\/os-buttons(?:\/([a-z0-9-]{1,48})(?:\/(preview|place))?)?$/);
        if (!isOwnerOrAdmin()) {
          server.sendJson(res, { error: 'Only the owner or an admin may add buttons to this computer.' }, 403);
          return true;
        }
        const [, id, action] = osButtonMatch;
        // A launcher is a file on the computer this server runs on: only written or removed when the request comes from it.
        const needsThisMachine = !!action || (method === 'DELETE' && !!id && !!server.osButtons.get(id)?.launcher);
        if (needsThisMachine && !server.isFromThisMachine(req)) {
          server.sendJson(res, { error: 'Putting a button on a computer has to be done from that computer. Open this page there.' }, 403);
          return true;
        }
        const host = server.embedded ? `127.0.0.1:${await server.ensureListening()}` : String(req.headers.host ?? '');
        const baseUrl = `http://${/^[A-Za-z0-9.:\[\]-]{1,100}$/.test(host) ? host : `127.0.0.1:${server.port}`}`;
        try {
          if (!id && method === 'POST') {
            const body = await server.parseBody(req, 16 * 1024) as { label?: unknown; prompt?: unknown } | null;
            const b = server.osButtons.save(body?.label, body?.prompt);
            server.sendJson(res, { button: { id: b.id, label: b.label, prompt: b.prompt, createdAt: b.createdAt } }, 201);
          } else if (id && action === 'preview' && method === 'POST') {
            const body = await server.parseBody(req) as { where?: unknown } | null;
            const shown = server.osButtons.preview(id, body?.where, baseUrl);
            server.sendJson(res, osButtonUnavailable(shown) ? { unavailable: shown.unavailable } : shown);
          } else if (id && action === 'place' && method === 'POST') {
            const body = await server.parseBody(req) as { where?: unknown; approval?: unknown } | null;
            const b = server.osButtons.place(id, body?.where, body?.approval, baseUrl);
            server.sendJson(res, { button: { id: b.id, label: b.label, launcher: b.launcher ?? null } });
          } else if (id && !action && method === 'DELETE') {
            server.sendJson(res, server.osButtons.remove(id));
          } else {
            server.sendJson(res, { error: 'Not found' }, 404);
          }
        } catch (err) {
          if (err instanceof OsButtonError) server.sendJson(res, { error: err.message }, 400);
          else server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
