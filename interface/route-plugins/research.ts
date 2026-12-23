/** Plugin "research-routes". The researcher: investigations and their reports. */

import type { ServerPlugin } from '../server-plugins.js';

export const researchRoutes: ServerPlugin = {
  id: 'research-routes',
  description: 'The researcher: investigations and their reports.',
  order: 202,
  routes: [
    // The researcher (models && skills/core/researcher.ts): investigates a question like a scientist.
    //   GET  /api/research          -- its notebook (recent investigations) and how well calibrated its predictions are
    //   GET  /api/research?id=...   -- one investigation, with its write-up
    //   POST /api/research          -- { question, learn?, web? } investigate now; or { action: 'curiosity' } to take the
    //                                  strongest open question curiosity is holding. One at a time (409 while busy).
    {
      match: (pathname) => pathname === '/api/research',
      handle: async ({ server, req, res, method }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          if (method === 'GET') {
            const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id');
            if (id) {
              const inv = system.researcher.get(id);
              if (!inv) { server.sendJson(res, { error: 'no investigation with that id' }, 404); return true; }
              server.sendJson(res, inv);
              return true;
            }
            server.sendJson(res, { ...system.researcher.status(), notebook: system.researcher.list(20).map(i => ({ id: i.id, question: i.question, askedBy: i.askedBy, answer: i.answer, conclusion: i.conclusion, finishedAt: i.finishedAt })) });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'GET or POST required' }, 405); return true; }
          const body = await server.parseBody(req) as { question?: string; action?: string; learn?: boolean; web?: boolean } | null;
          const run = body?.action === 'curiosity'
            ? await system.investigateCuriosity()
            : await system.investigate(String(body?.question ?? ''), { learn: body?.learn === true, web: body?.web !== false });
          if (!run) {
            server.sendJson(res, { error: body?.action === 'curiosity' ? 'busy, or curiosity has no open question' : 'busy: one investigation at a time' }, 409);
            return true;
          }
          if (run.investigation.skipped) { server.sendJson(res, { error: run.investigation.conclusion, investigation: run.investigation }, 400); return true; }
          server.sendJson(res, { ...run.investigation, file: run.file });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
