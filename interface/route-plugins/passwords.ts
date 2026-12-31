/** Plugin "passwords-routes". The password keeper. */
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { keepTyped, makePassword, sharedKeeper } from '../workbench/passwords.js';
import type { ServerPlugin } from '../server-plugins.js';

export const passwordsRoutes: ServerPlugin = {
  id: 'passwords-routes',
  description: 'The password keeper.',
  guarded: true,
  order: 174,
  routes: [
    // /api/passwords — the password keeper (passwords.ts). Owner only. No answer ever carries a password except
    // "copy", which the owner asks for to paste it themselves.
    //   GET                                          { exists, unlocked, logins: [{id, site, username, updated}] }
    //   POST { action: "unlock", passphrase } | { action: "lock" } | { action: "keep", text } | { action: "add", site, username, password? }
    //        | { action: "remove", id } | { action: "copy", site, username? } | { action: "generate", length? }
    {
      match: (pathname) => pathname === '/api/passwords',
      handle: async ({ server, req, res, method }) => {
        try {
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner can open the password keeper.' }, 403); return true; }
          const k = sharedKeeper();
          if (method === 'GET') {
            let logins: unknown[] = [];
            try { if (k.unlocked) logins = k.list(); } catch { /* locked */ }
            server.sendJson(res, { exists: k.exists(), unlocked: k.unlocked, logins });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          const body = (await server.parseBody(req, 256 * 1024) ?? {}) as Record<string, unknown>;
          try {
            switch (body.action) {
              case 'unlock': k.unlock(String(body.passphrase ?? '')); server.sendJson(res, { unlocked: true, logins: k.list() }); return true;
              // What the owner typed in the chat box: its passwords are kept, and the names they got come back, never a password.
              case 'keep': server.sendJson(res, keepTyped(String(body.text ?? ''), k)); return true;
              case 'lock': k.lock(); server.sendJson(res, { unlocked: false }); return true;
              case 'add': { const password = typeof body.password === 'string' && body.password ? body.password : makePassword(Number(body.length) || 20); server.sendJson(res, { saved: k.add({ site: body.site, username: body.username, password, notes: body.notes }), generated: !body.password }); return true; }
              case 'remove': server.sendJson(res, { removed: k.remove(String(body.id ?? '')) }); return true;
              case 'copy': { const l = k.secretFor(String(body.site ?? ''), typeof body.username === 'string' ? body.username : undefined); server.sendJson(res, l ? { password: l.password } : { error: 'No login for that site.' }, l ? 200 : 404); return true; }
              case 'generate': server.sendJson(res, { password: makePassword(Number(body.length) || 20, body.symbols !== false) }); return true;
              default: server.sendJson(res, { error: 'action must be unlock, lock, keep, add, remove, copy or generate.' }, 400); return true;
            }
          } catch (e) { server.sendJson(res, { error: (e as Error).message }, (e as { status?: number }).status === 423 ? 423 : 400); }
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
