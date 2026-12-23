/** Plugin "wake-hooks-routes". Wake hooks: what wakes the AI, and each hook's own web address. */
import { WAKE_KINDS, sharedWakeHub, type WakeHook, wakeHooksOn } from '../workbench/wake-hooks.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

export const wakeHooksRoutes: ServerPlugin = {
  id: 'wake-hooks-routes',
  description: 'Wake hooks: what wakes the AI, and each hook\'s own web address.',
  order: 168,
  routes: [
    // POST /api/wake/<id>   a webhook wake hook: send its token as X-Wake-Token, Authorization: Bearer, or ?token=.
    //                       The body (any text or JSON, up to 8 KB) goes to the AI as quoted data. No login needed:
    //                       the token is the key, so a script, cron job, phone shortcut or CI run can call it.
    {
      match: (pathname, method) => method === 'POST' && /^\/api\/wake\/[a-z0-9-]{1,40}$/.test(pathname),
      isPublic: (pathname, method) => method === 'POST' && /^\/api\/wake\/[a-z0-9-]{1,40}$/.test(pathname),
      handle: async ({ server, req, res, pathname, method, url: parsedUrl }) => {
        const wm = method === 'POST' ? /^\/api\/wake\/([a-z0-9-]{1,40})$/.exec(pathname) : null;
        if (wm) {
          try {
            const hub = sharedWakeHub();
            if (!hub) { server.sendJson(res, { error: 'Wake hooks are not running (NEUROCLAW_WAKE_HOOKS=0, or the app is still starting).' }, 503); return true; }
            const auth = String(req.headers.authorization ?? '');
            const token = String(req.headers['x-wake-token'] ?? '') || (auth.startsWith('Bearer ') ? auth.slice(7) : '') || (parsedUrl.searchParams.get('token') ?? '');
            const body = await new Promise<string>((resolve) => {
              const chunks: Buffer[] = []; let size = 0;
              req.on('data', (c: Buffer) => { size += c.length; if (size <= 8 * 1024) chunks.push(c); });
              req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
              req.on('error', () => resolve(''));
            });
            const r = hub.webhook(wm[1], token, body);
            const status = r.why === 'no such webhook' || r.why === 'wrong token' ? 404 : r.fired ? 202 : 429;
            server.sendJson(res, status === 404 ? { error: 'No such wake hook, or the wrong token.' } : { fired: r.fired, why: r.why, task: r.task?.id ?? null }, status);
          } catch (err) { server.sendError(res, err); }
          return true;
        }
        return false;
      },
    },
    // /api/wake-hooks — the hooks that wake the AI (interface/workbench/wake-hooks.ts). Owner or admin only.
    //   GET                                            { on, running, kinds, hooks }
    //   POST { action: "add", kind, prompt, ... }      a new hook (a webhook's token comes back once, here)
    //   POST { action: "on" | "off" | "approve" | "remove" | "fire" | "token", id }
    //   POST { action: "edit", id, prompt?, cooldown_s?, per_day? }
    {
      match: (pathname) => pathname === '/api/wake-hooks',
      handle: async ({ server, req, res, method }) => {
        try {
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can manage wake hooks.' }, 403); return true; }
          const hub = sharedWakeHub();
          if (method === 'GET') {
            server.sendJson(res, { on: wakeHooksOn(), running: !!hub?.running, kinds: WAKE_KINDS, hooks: (hub?.list() ?? []).map(h => hub!.view(h)) });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          if (!hub) { server.sendJson(res, { error: 'Wake hooks are not running (NEUROCLAW_WAKE_HOOKS=0, or the app is still starting).' }, 503); return true; }
          const body = (await server.parseBody(req, 16 * 1024) ?? {}) as Record<string, unknown>;
          const id = typeof body.id === 'string' ? body.id : '';
          const one = (h: WakeHook | null) => { if (h) server.sendJson(res, { hook: hub.view(h) }); else server.sendJson(res, { error: 'No wake hook with that id.' }, 404); };
          switch (body.action) {
            case 'add': {
              try { const h = hub.add(body, 'owner'); server.sendJson(res, { hook: hub.view(h), ...(h.token ? { token: h.token, url: `/api/wake/${h.id}` } : {}) }); } catch (e) { server.sendJson(res, { error: (e as Error).message }, 400); }
              return true;
            }
            case 'on': case 'off': one(hub.set(id, { on: body.action === 'on' })); return true;
            case 'approve': one(hub.set(id, { approved: true, on: true })); return true;
            case 'edit': one(hub.set(id, { prompt: typeof body.prompt === 'string' ? body.prompt : undefined, cooldown_s: body.cooldown_s as number, per_day: body.per_day as number })); return true;
            case 'remove': server.sendJson(res, { removed: hub.remove(id, 'owner') }); return true;
            case 'token': { const h = hub.get(id); server.sendJson(res, h?.token ? { token: h.token, url: `/api/wake/${h.id}` } : { error: 'Not a webhook hook.' }, h?.token ? 200 : 404); return true; }
            case 'fire': { const r = hub.fire(id, 'the owner pressed Test'); server.sendJson(res, { fired: r.fired, why: r.why, task: r.task?.id ?? null }, r.fired ? 200 : 409); return true; }
            default: server.sendJson(res, { error: 'action must be add, on, off, approve, edit, remove, token or fire.' }, 400); return true;
          }
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
