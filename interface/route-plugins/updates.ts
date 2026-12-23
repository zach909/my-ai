/** Plugin "updates-routes". Updates from the repository: check and apply. */

import type { ServerPlugin } from '../server-plugins.js';

export const updatesRoutes: ServerPlugin = {
  id: 'updates-routes',
  description: 'Updates from the repository: check and apply.',
  order: 140,
  routes: [
    // ── Auto-update ─────────────────────────────────────────────────────
    // Checking is safe and changes nothing, so it is open. Applying rewrites
    // the working tree and can move code out from under the running process,
    // so it is gated like every other destructive operation here.
    {
      match: (pathname, method) => pathname === '/api/updates' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { checkForUpdates } = await import('../../models && skills/core/auto-update.js');
          server.sendJson(res, await checkForUpdates());
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/updates/apply' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { code?: boolean; store?: boolean } | null;
          const { applyUpdates } = await import('../../models && skills/core/auto-update.js');
          server.sendJson(res, await applyUpdates(body ?? {}));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
