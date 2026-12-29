/** Plugin "updates-routes". Updates from the repository: check and apply. */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { dataRoot } from '../platform/app-paths.js';
import type { ServerPlugin } from '../server-plugins.js';

export const updatesRoutes: ServerPlugin = {
  id: 'updates-routes',
  description: 'Updates from the repository: check and apply.',
  order: 140,
  routes: [
    // What the app's own updating last did (scripts/self-update.mjs writes it; nothing is checked or changed here).
    {
      match: (pathname, method) => pathname === '/api/updates/self' && method === 'GET',
      handle: async ({ server, res }) => {
        let status: { state?: string; message?: string; checkedAt?: string; updatedAt?: string } = {};
        try { status = JSON.parse(readFileSync(path.join(dataRoot(), 'self-update.json'), 'utf8')); } catch { /* no check yet */ }
        server.sendJson(res, { state: status.state ?? 'none', message: status.message ?? 'No check was made yet. The first one is a minute after NeuroClaw opens.', checkedAt: status.checkedAt ?? null, updatedAt: status.updatedAt ?? null });
        return true;
      },
    },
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
