/** Plugin "doorways-routes". Doorways: other ways into and out of the mesh, declared by extensions. */

import type { ServerPlugin } from '../server-plugins.js';
import { ONLY_BUN_LOOP_NOTE, onlyBunLoop } from '../../models && skills/core/runtime.js';

export const doorwaysRoutes: ServerPlugin = {
  id: 'doorways-routes',
  description: 'Doorways: other ways into and out of the mesh, declared by extensions.',
  order: 128,
  routes: [
    // ── Doorways besides the Zip Loop ───────────────────────────────────
    // Extensions declare them (their "io" block). Data goes in and out as raw
    // bytes, base64 on the wire; nothing here makes tokens out of anything.
    {
      match: (pathname, method) => pathname === '/api/doorways' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, { doorways: system.doorways.list() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/doorways/send' && method === 'POST',
      handle: async ({ server, req, res }) => {
        if (onlyBunLoop()) { server.sendJson(res, { error: ONLY_BUN_LOOP_NOTE }, 409); return true; }
        try {
          const body = (await server.parseBody(req)) as { name?: unknown; data?: unknown } | null;
          if (typeof body?.name !== 'string' || typeof body?.data !== 'string') {
            server.sendJson(res, { error: 'Expected { name: string, data: base64 string }.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, await system.doorways.send(body.name, new Uint8Array(Buffer.from(body.data, 'base64'))));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/doorways/receive' && method === 'POST',
      handle: async ({ server, req, res }) => {
        if (onlyBunLoop()) { server.sendJson(res, { error: ONLY_BUN_LOOP_NOTE }, 409); return true; }
        try {
          const body = (await server.parseBody(req)) as { name?: unknown; bytes?: unknown } | null;
          if (typeof body?.name !== 'string' || typeof body?.bytes !== 'number') {
            server.sendJson(res, { error: 'Expected { name: string, bytes: number }.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const out = await system.doorways.receive(body.name, body.bytes);
          server.sendJson(res, { bytes: out.length, data: Buffer.from(out).toString('base64') });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
