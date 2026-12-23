/** Plugin "ai-extensions-routes". Tools, skins, icons and pictures the AI made for itself. */
import { approveExtension, sharedExtensions, type ExtKind } from '../workbench/extensions.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { sendBody } from '../http-compress.js';
import { sharedAutonomy } from '../workbench/autonomy.js';
import { sharedWorkbenchService } from '../workbench/service.js';
import type { ServerPlugin } from '../server-plugins.js';

export const aiExtensionsRoutes: ServerPlugin = {
  id: 'ai-extensions-routes',
  description: 'Tools, skins, icons and pictures the AI made for itself.',
  order: 170,
  routes: [
    // /api/extensions — what the AI made (extensions.ts): tools, skins, pictures, connectors. Owner or admin to change.
    //   GET                                          { items, skin }
    //   POST { action: "approve"|"on"|"off"|"remove", kind, name }    POST { action: "use-skin", name|null }
    // GET /api/extensions/pictures/<name>.svg       a picture it drew (plain shapes only; served with no scripts allowed)
    {
      match: (pathname, method) => pathname.startsWith('/api/extensions/pictures/') && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const m = /^\/api\/extensions\/pictures\/([a-z][a-z0-9_]{1,31})\.svg$/.exec(pathname);
        const svg = m ? sharedExtensions().picture(m[1]) : null;
        if (!svg) { server.sendJson(res, { error: 'No such picture.' }, 404); return true; }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
        sendBody(res, 200, 'image/svg+xml', svg, { etag: true });
        return true;
      },
    },
    {
      match: (pathname) => pathname === '/api/extensions',
      handle: async ({ server, req, res, method }) => {
        try {
          const ext = sharedExtensions();
          if (method === 'GET') { server.sendJson(res, { items: ext.list(), skin: ext.activeSkinName() }); return true; }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can change what the AI made.' }, 403); return true; }
          const body = (await server.parseBody(req, 16 * 1024) ?? {}) as { action?: unknown; kind?: unknown; name?: unknown };
          const kind = String(body.kind ?? '') as ExtKind, name = typeof body.name === 'string' ? body.name : '';
          const log = (t: string) => { try { sharedAutonomy().log.add('answered', t, { from: 'owner' }); } catch { /* best effort */ } };
          switch (body.action) {
            case 'approve': {
              const r = approveExtension(kind, name, { addConnector: (c) => { const wb = sharedWorkbenchService().get(); return wb ? wb.mcp.add('user', c.name, c.transport === 'http' ? { transport: 'http', url: c.url } : { transport: 'stdio', command: c.command }) : { ok: false, reason: 'The workbench is not running.' }; } });
              if (r.ok) log(`accepted ${kind} ${name}`);
              server.sendJson(res, r, r.ok ? 200 : 400); return true;
            }
            case 'on': case 'off': { const e = ext.set(kind, name, body.action); if (e) log(`turned ${body.action} ${kind} ${name}`); server.sendJson(res, e ? { item: e } : { error: 'Nothing by that name.' }, e ? 200 : 404); return true; }
            case 'remove': { const ok = ext.remove(kind, name); if (ok) log(`removed ${kind} ${name}`); server.sendJson(res, { removed: ok }); return true; }
            case 'use-skin': { try { ext.useSkin(name && name !== 'house' ? name : null); server.sendJson(res, { skin: ext.activeSkinName() }); } catch (e) { server.sendJson(res, { error: (e as Error).message }, 400); } return true; }
            default: server.sendJson(res, { error: 'action must be approve, on, off, remove or use-skin.' }, 400); return true;
          }
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
