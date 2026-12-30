/** Plugin "ports-routes". Port skills: several Zip Loops at once, each on its own lane. */
import { ALL_PORTS } from '../../models && skills/core/ports.js';
import { ONLY_BUN_LOOP_NOTE, onlyBunLoop } from '../../models && skills/core/runtime.js';
import type { ServerPlugin } from '../server-plugins.js';

export const portsRoutes: ServerPlugin = {
  id: 'ports-routes',
  description: 'Port skills: several Zip Loops at once, each on its own lane.',
  order: 126,
  routes: [
    // ── Ports: the numbered neurons and inputs (core/ports.ts) ──────────
    {
      match: (pathname, method) => pathname === '/api/ports' && method === 'GET',
      handle: async ({ server, res }) => {
        // Ports 1-9 are always there; each installed port skill adds a lane of six more (10 and up).
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, { ports: ALL_PORTS, lanes: system.ports.list(), pump: system.ports.stats() });
        } catch {
          server.sendJson(res, { ports: ALL_PORTS, lanes: [] });
        }
        return true;
      },
    },
    // ── Port skills: install one, get six more ports (core/port-skill.ts, core/port-lanes.ts) ──
    // Every lane is its own Zip Loop on its own place in the zip (`ports/<name>/`), and all of them work at once.
    // Bytes are base64 on the wire; nothing here makes tokens out of anything.
    {
      match: (pathname, method) => pathname === '/api/ports/install' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = (await server.parseBody(req)) as { name?: unknown; confirm?: unknown } | null;
          if (typeof body?.name !== 'string') {
            server.sendJson(res, { error: 'Expected { name: string, confirm: true }.' }, 400);
            return true;
          }
          // Grafting changes the live AI, so it needs a yes, like /api/nets does for a skill.
          if (body.confirm !== true) {
            server.sendJson(res, { error: 'Installing a port skill adds six neurons to the live AI. Send "confirm": true to do it.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const engine = system.pipeline.ensureBrain();
          if (!engine) { server.sendJson(res, { error: 'The mesh has not been built yet.' }, 503); return true; }
          const { installPortSkill } = await import('../../models && skills/core/port-skill.js');
          const result = installPortSkill(engine, system.ports, body.name);
          server.sendJson(res, result, result.ok ? 200 : 400);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/ports/send' && method === 'POST',
      handle: async ({ server, req, res }) => {
        if (onlyBunLoop()) { server.sendJson(res, { error: ONLY_BUN_LOOP_NOTE }, 409); return true; }
        try {
          const body = (await server.parseBody(req)) as { lane?: unknown; data?: unknown } | null;
          if (typeof body?.lane !== 'string' || typeof body?.data !== 'string') {
            server.sendJson(res, { error: 'Expected { lane: string, data: base64 string }.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, await system.ports.send(body.lane, new Uint8Array(Buffer.from(body.data, 'base64'))));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/ports/receive' && method === 'POST',
      handle: async ({ server, req, res }) => {
        if (onlyBunLoop()) { server.sendJson(res, { error: ONLY_BUN_LOOP_NOTE }, 409); return true; }
        try {
          const body = (await server.parseBody(req)) as { lane?: unknown; bytes?: unknown } | null;
          if (typeof body?.lane !== 'string' || typeof body?.bytes !== 'number') {
            server.sendJson(res, { error: 'Expected { lane: string, bytes: number }.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const out = await system.ports.receive(body.lane, body.bytes);
          server.sendJson(res, { bytes: out.length, data: Buffer.from(out).toString('base64') });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // Several lanes at once: [{ lane, data?: base64, receive?: number }]. Each comes back when its own lane is done.
    {
      match: (pathname, method) => pathname === '/api/ports/run' && method === 'POST',
      handle: async ({ server, req, res }) => {
        if (onlyBunLoop()) { server.sendJson(res, { error: ONLY_BUN_LOOP_NOTE }, 409); return true; }
        try {
          const body = (await server.parseBody(req)) as { work?: unknown } | null;
          const work = Array.isArray(body?.work) ? body.work as Array<{ lane?: unknown; data?: unknown; receive?: unknown }> : null;
          if (!work || work.some(w => typeof w?.lane !== 'string' || (w.data !== undefined && typeof w.data !== 'string') || (w.receive !== undefined && typeof w.receive !== 'number'))) {
            server.sendJson(res, { error: 'Expected { work: [{ lane: string, data?: base64 string, receive?: number }] }.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const results = await system.ports.run(work.map(w => ({
            lane: w.lane as string,
            send: w.data === undefined ? undefined : new Uint8Array(Buffer.from(w.data as string, 'base64')),
            receive: w.receive as number | undefined,
          })));
          server.sendJson(res, { results: results.map(r => ({ lane: r.lane, sent: r.sent, error: r.error, ...(r.received ? { bytes: r.received.length, data: Buffer.from(r.received).toString('base64') } : {}) })), pump: system.ports.stats() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
