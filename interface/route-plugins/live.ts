/** Plugin "live-routes". Things being made right now that are already in use, and things made before they are asked for. */

import type { ServerPlugin } from '../server-plugins.js';

export const liveRoutes: ServerPlugin = {
  id: 'live-routes',
  description: 'Things being made right now that are already in use, and things made before they are asked for.',
  order: 130,
  routes: [
    // ── Live content: played while the mesh is still making it ───────────
    // The source is the mesh's own output on a doorway. Playing may begin as
    // soon as it can never catch up with what is made (startDelaySeconds 0).
    {
      match: (pathname, method) => pathname === '/api/live/start' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = (await server.parseBody(req)) as
            { doorway?: unknown; bytesPerSecond?: unknown; totalSeconds?: unknown; chunkBytes?: unknown } | null;
          if (typeof body?.doorway !== 'string' || typeof body?.bytesPerSecond !== 'number' || !(body.bytesPerSecond > 0)) {
            server.sendJson(res, { error: 'Expected { doorway: string, bytesPerSecond: number > 0, totalSeconds?: number, chunkBytes?: number }.' }, 400);
            return true;
          }
          const name = body.doorway;
          const chunk = typeof body.chunkBytes === 'number' && body.chunkBytes > 0 ? Math.min(Math.floor(body.chunkBytes), 65536) : 256;
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const stream = system.live.open(
            { pull: async () => { const out = await system.doorways.receive(name, chunk); return out.length > 0 ? out : null; } },
            { bytesPerSecond: body.bytesPerSecond, totalSeconds: typeof body.totalSeconds === 'number' ? body.totalSeconds : undefined },
          );
          server.sendJson(res, stream.status());
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/live\/([^/]+)$/.test(pathname) && (method === 'GET' || method === 'DELETE'),
      handle: async ({ server, req, res, pathname, method }) => {
        const liveMatch = pathname.match(/^\/api\/live\/([^/]+)$/);
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const id = decodeURIComponent(liveMatch[1]);
          if (method === 'DELETE') {
            server.sendJson(res, { stopped: system.live.stop(id) });
            return true;
          }
          const stream = system.live.get(id);
          if (!stream) { server.sendJson(res, { error: 'No such live stream.' }, 404); return true; }
          const q = new URL(req.url ?? '/', 'http://x').searchParams;
          const from = Math.max(0, Number(q.get('from')) || 0);
          const limit = Math.min(1 << 20, Math.max(0, Number(q.get('limit')) || 65536));
          const data = stream.read(from, limit);
          server.sendJson(res, { ...stream.status(), from, bytes: data.length, data: Buffer.from(data).toString('base64') });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/preneed' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, { preNeed: system.preNeed.stats(), live: system.live.list() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
