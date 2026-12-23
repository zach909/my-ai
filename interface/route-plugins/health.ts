/** Plugin "health-routes". Health: the self-healer and the log of caught errors. */
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

export const healthRoutes: ServerPlugin = {
  id: 'health-routes',
  description: 'Health: the self-healer and the log of caught errors.',
  order: 162,
  routes: [
    // Section 24 self-healing: detect unhealthy registered components and
    // attempt repair or revert-to-known-good. Runs on a timer (see the
    // constructor), and from here on demand. Read-only status is open to any
    // session; triggering a heal cycle or reading the repair log is
    // owner/admin only, since a heal attempt can itself change state.
    {
      match: (pathname, method) => pathname === '/api/health' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          server.sendJson(res, await (await getNeuroclawSystem()).healthReport());
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/health/heal' && method === 'POST',
      handle: async ({ server, res }) => {
        if (!isOwnerOrAdmin()) {
          server.sendJson(res, { error: 'Only the owner or an admin may trigger a heal cycle.' }, 403);
          return true;
        }
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          server.sendJson(res, await (await getNeuroclawSystem()).selfHeal());
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/health/log' && method === 'GET',
      handle: async ({ server, res }) => {
        if (!isOwnerOrAdmin()) {
          server.sendJson(res, { error: 'Only the owner or an admin may read the repair log.' }, 403);
          return true;
        }
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          server.sendJson(res, { log: (await getNeuroclawSystem()).healLog() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
