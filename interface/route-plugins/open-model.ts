/** Plugin "open-model-routes". The open model: its state, getting it ready, and its net skills. */
import { CATALOG as OPEN_MODEL_CATALOG, openBrain } from '../../models && skills/core/open-model/open-brain.js';
import { hardwareReport } from '../../models && skills/core/hardware-flags.js';
import type { ServerPlugin } from '../server-plugins.js';

export const openModelRoutes: ServerPlugin = {
  id: 'open-model-routes',
  description: 'The open model: its state, getting it ready, and its net skills.',
  order: 152,
  routes: [
    // GET /api/open-model: is the open model ready, downloading, converting, off?
    // POST /api/open-model/prepare: download (if needed) and load it now.
    {
      match: (pathname, method) => pathname === '/api/open-model' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { ...openBrain().getStatus(), catalog: OPEN_MODEL_CATALOG });
        return true;
      },
    },
    // GET /api/hardware: the hardware switches (core/hardware-flags.ts), what set each one, and this computer's CPU, GPUs, NPUs and TPUs.
    {
      match: (pathname, method) => pathname === '/api/hardware' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, hardwareReport());
        return true;
      },
    },
    // Net skills on the open model (core/open-model/net-skills.ts): added-on neurons the model makes from notes.
    // GET lists them; POST { name, notes: string[], about? } makes one (installed only if it helps);
    // POST /api/open-model/net-skills/switch { name, enabled } turns one on or off.
    {
      match: (pathname, method) => pathname === '/api/open-model/net-skills' && method === 'GET',
      handle: async ({ server, res }) => {
        try { server.sendJson(res, { skills: await openBrain().netSkills() }, 200); } catch (err) { server.sendJson(res, { error: (err as Error).message }, 500); }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/open-model/net-skills' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req, 256 * 1024).catch(() => null) as { name?: unknown; notes?: unknown; about?: unknown } | null;
        const notes = Array.isArray(body?.notes) ? body!.notes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 200) : [];
        if (typeof body?.name !== 'string' || !body.name.trim() || notes.length === 0) { server.sendJson(res, { error: 'give a name and some notes' }, 400); return true; }
        try { server.sendJson(res, await openBrain().makeNetSkill(body.name, notes, typeof body.about === 'string' ? body.about : ''), 200); } catch (err) { server.sendJson(res, { error: (err as Error).message }, 503); }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/open-model/net-skills/switch' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req, 256 * 1024).catch(() => null) as { name?: unknown; enabled?: unknown } | null;
        if (typeof body?.name !== 'string' || typeof body.enabled !== 'boolean') { server.sendJson(res, { error: 'give a name and enabled true or false' }, 400); return true; }
        try { server.sendJson(res, await openBrain().switchNetSkill(body.name, body.enabled), 200); } catch (err) { server.sendJson(res, { error: (err as Error).message }, 503); }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/open-model/prepare' && method === 'POST',
      handle: async ({ server, res }) => {
        void openBrain().prepare({ allowDownload: true, log: (line) => console.log(`[open model] ${line}`) });
        server.sendJson(res, openBrain().getStatus(), 202);
        return true;
      },
    },
  ],
  start: () => undefined,
};
