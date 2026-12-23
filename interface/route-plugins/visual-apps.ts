/** Plugin "visual-apps-routes". Visual apps: a visual from a reply kept as an app, and put on this computer after a preview is approved. */
import { OS_REQUEST_MAX, OS_TOOLS, VisualAppError, isUnavailable } from '../../models && skills/core/visual-apps.js';
import { activityEnd, activityStart, clip } from '../server-kit.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { visualAppPage } from '../visuals.js';
import type { ServerPlugin } from '../server-plugins.js';

export const visualAppsRoutes: ServerPlugin = {
  id: 'visual-apps-routes',
  description: 'Visual apps: a visual from a reply kept as an app, and put on this computer after a preview is approved.',
  order: 112,
  routes: [
    // ── Visual apps: a visual kept as an app, and put on this computer only after the owner has seen what
    // would be written and approved it (see models && skills/core/visual-apps.ts). The AI proposes (an app is a
    // visual in a reply); nothing here is reachable from a chat turn.
    {
      match: (pathname, method) => /^\/visual-apps\/([a-z0-9-]{1,48})$/.test(pathname) && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res, pathname }) => {
        const visualAppPageMatch = pathname.match(/^\/visual-apps\/([a-z0-9-]{1,48})$/);
        const app = server.visualApps.get(visualAppPageMatch[1]);
        if (!app) { server.sendJson(res, { error: 'No such app.' }, 404); return true; }
        server.sendHtml(res, visualAppPage(app));
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/visual-apps' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { apps: server.visualApps.list().map(a => ({ id: a.id, name: a.name, createdAt: a.createdAt, launcher: a.launcher ?? null })) });
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/visual-apps/os-tools' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { tools: OS_TOOLS });
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/visual-apps(?:\/([a-z0-9-]{1,48})(?:\/(preview|install|os-preview|os-grant|os-revoke|os))?)?$/.test(pathname) && (method === 'POST' || method === 'DELETE'),
      handle: async ({ server, req, res, pathname, method }) => {
        const visualAppMatch = pathname.match(/^\/api\/visual-apps(?:\/([a-z0-9-]{1,48})(?:\/(preview|install|os-preview|os-grant|os-revoke|os))?)?$/);
        if (!isOwnerOrAdmin()) {
          server.sendJson(res, { error: 'Only the owner or an admin may make or install apps.' }, 403);
          return true;
        }
        const [, id, action] = visualAppMatch;
        // A launcher is a file on the computer this server runs on, so it is only written, or removed, when the
        // request comes from that computer. From anywhere else the app is still saved and opens at its page.
        const needsThisMachine = !!action || (method === 'DELETE' && !!id && !!server.visualApps.get(id)?.launcher);
        if (needsThisMachine && !server.isFromThisMachine(req)) {
          server.sendJson(res, { error: 'Putting an app on a computer has to be done from that computer. Open this page there.' }, 403);
          return true;
        }
        const host = server.embedded ? `127.0.0.1:${await server.ensureListening()}` : String(req.headers.host ?? '');
        const baseUrl = `http://${/^[A-Za-z0-9.:\[\]-]{1,100}$/.test(host) ? host : `127.0.0.1:${server.port}`}`;
        try {
          if (!id && method === 'POST') {
            const body = await server.parseBody(req, 256 * 1024) as { name?: unknown; code?: unknown } | null;
            const app = server.visualApps.save(body?.name, body?.code);
            server.sendJson(res, { app: { id: app.id, name: app.name, createdAt: app.createdAt } }, 201);
          } else if (id && action === 'preview' && method === 'POST') {
            await server.parseBody(req).catch(() => null);
            const shown = server.visualApps.preview(id, baseUrl);
            server.sendJson(res, isUnavailable(shown) ? { unavailable: shown.unavailable } : shown);
          } else if (id && action === 'install' && method === 'POST') {
            const body = await server.parseBody(req) as { approval?: unknown } | null;
            const app = server.visualApps.install(id, body?.approval, baseUrl);
            server.sendJson(res, { app: { id: app.id, name: app.name, launcher: app.launcher ?? null } });
          } else if (id && action === 'os-preview' && method === 'POST') {
            const body = await server.parseBody(req) as { tools?: unknown } | null;
            server.sendJson(res, server.visualApps.previewOs(id, body?.tools));
          } else if (id && action === 'os-grant' && method === 'POST') {
            const body = await server.parseBody(req) as { tools?: unknown; approval?: unknown } | null;
            const app = server.visualApps.grantOs(id, body?.tools, body?.approval);
            server.sendJson(res, { app: { id: app.id, name: app.name, os: app.os ?? null } });
          } else if (id && action === 'os-revoke' && method === 'POST') {
            await server.parseBody(req).catch(() => null);
            const app = server.visualApps.revokeOs(id);
            server.sendJson(res, { app: { id: app.id, name: app.name, os: null } });
          } else if (id && action === 'os' && method === 'POST') {
            // An installed app asks this computer to do something. Three things must all hold: the owner let THIS
            // app ask for THIS tool (above), the request goes through the same tool gate chat uses (risky tools
            // wait for the owner, call by call), and the access settings and danger protocol still apply to it.
            const body = await server.parseBody(req, 16 * 1024) as { tool?: unknown; request?: unknown } | null;
            const tool = typeof body?.tool === 'string' ? body.tool : '';
            const request = typeof body?.request === 'string' ? body.request.trim() : '';
            if (!request || request.length > OS_REQUEST_MAX) {
              server.sendJson(res, { error: `The request must be 1 to ${OS_REQUEST_MAX} characters.` }, 400);
            } else if (!server.visualApps.osAllows(id, tool)) {
              server.sendJson(res, { error: `This app has not been allowed to use ${tool.slice(0, 40) || 'that'}.` }, 403);
            } else {
              const { getNeuroclawSystem } = await import('../../src/index.js');
              const activity = activityStart(`App ${id}: ${tool}`, clip(request));
              try {
                const out = await (await getNeuroclawSystem()).pluginRegistry.runTool(tool, request);
                activityEnd(activity, out.status === 'ran', clip(out.text));
                server.sendJson(res, out);
              } catch (err) {
                activityEnd(activity, false, err instanceof Error ? err.message : String(err));
                throw err;
              }
            }
          } else if (id && !action && method === 'DELETE') {
            server.sendJson(res, server.visualApps.remove(id));
          } else {
            server.sendJson(res, { error: 'Not found' }, 404);
          }
        } catch (err) {
          if (err instanceof VisualAppError) server.sendJson(res, { error: err.message }, 400);
          else server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
