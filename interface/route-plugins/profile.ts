/** Plugin "profile-routes". About you and Goals, kept in long-term memory. */
import { profileWithMemory } from '../server-kit.js';
import { type ProfileList } from '../../models && skills/core/user-profile-store.js';
import type { ServerPlugin } from '../server-plugins.js';

export const profileRoutes: ServerPlugin = {
  id: 'profile-routes',
  description: 'About you and Goals, kept in long-term memory.',
  order: 142,
  routes: [
    // ── Memory files: what the agent remembers ──────────────────────────
    // Reading is open (it is this instance's own knowledge, and the wiki and
    // store are readable too). Forgetting is NOT -- it is destruction, and it
    // is gated for the same reason wiki and store deletion are.

    // ── About you / Goals: what the user tells it directly ──────────────
    // GET /api/profile, POST /api/profile/{about|goals} {text},
    // PATCH /api/profile/{about|goals}/:id {text?, done?},
    // DELETE /api/profile/{about|goals}/:id
    {
      match: (pathname, method) => pathname === '/api/profile' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { store } = await profileWithMemory();
          server.sendJson(res, store.get());
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    {
      match: (pathname) => /^\/api\/profile\/(about|goals)(?:\/([A-Za-z0-9-]+))?$/.test(pathname),
      passes: true,
      handle: async ({ server, req, res, pathname, method }) => {
        const profileMatch = pathname.match(/^\/api\/profile\/(about|goals)(?:\/([A-Za-z0-9-]+))?$/);
        const list = profileMatch[1] as ProfileList;
        const id = profileMatch[2];
        try {
          const { store, memory } = await profileWithMemory();
          if (!id && method === 'POST') {
            const body = await server.parseBody(req) as { text?: unknown } | null;
            if (typeof body?.text !== 'string' || !body.text.trim()) {
              server.sendJson(res, { error: 'Missing text field' }, 400);
              return true;
            }
            server.sendJson(res, store.add(list, body.text, memory), 201);
            return true;
          }
          if (id && method === 'PATCH') {
            const body = await server.parseBody(req) as { text?: unknown; done?: unknown } | null;
            const updated = store.update(list, id, {
              text: typeof body?.text === 'string' ? body.text : undefined,
              done: typeof body?.done === 'boolean' ? body.done : undefined,
            }, memory);
            server.sendJson(res, updated ?? { error: 'Not found' }, updated ? 200 : 404);
            return true;
          }
          if (id && method === 'DELETE') {
            const removed = store.remove(list, id, memory);
            server.sendJson(res, { removed }, removed ? 200 : 404);
            return true;
          }
        } catch (err) {
          server.sendError(res, err);
          return true;
        }
        return false;
      },
    },
  ],
  start: () => undefined,
};
