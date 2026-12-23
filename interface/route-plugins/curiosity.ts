/** Plugin "curiosity-routes". Curiosity: what the AI wonders about. */

import type { ServerPlugin } from '../server-plugins.js';

export const curiosityRoutes: ServerPlugin = {
  id: 'curiosity-routes',
  description: 'Curiosity: what the AI wonders about.',
  order: 200,
  routes: [
    // Curiosity (models && skills/core/curiosity.ts): the drive to find out what
    // it does not know.
    //   GET  /api/curiosity  -- mood, what it is wondering about, what it just explored
    //   POST /api/curiosity  -- { action: 'pause' | 'resume' | 'step' | 'wonder', topic? }
    // 'wonder' hands it a question; 'step' explores the most interesting one now
    // instead of waiting for the next beat (still bounded by the hourly budget).
    {
      match: (pathname) => pathname === '/api/curiosity',
      handle: async ({ server, req, res, method }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          if (method === 'GET') { server.sendJson(res, system.curiosity.status()); return true; }
          if (method !== 'POST') { server.sendJson(res, { error: 'GET or POST required' }, 405); return true; }
          const body = await server.parseBody(req) as { action?: string; topic?: string } | null;
          const action = String(body?.action ?? '');
          if (action === 'pause' || action === 'resume') {
            system.curiosity.setPaused(action === 'pause');
            system.saveCuriosity();
          } else if (action === 'wonder') {
            const interest = system.curiosity.wonder(String(body?.topic ?? ''), 'asked', 0.9);
            if (!interest) { server.sendJson(res, { error: 'not something it can look into (empty, too long, already known, or it looks private)' }, 400); return true; }
            system.saveCuriosity();
          } else if (action === 'step') {
            const exploration = await system.curiosityTick();
            server.sendJson(res, { exploration, status: system.curiosity.status() });
            return true;
          } else {
            server.sendJson(res, { error: "action must be 'pause', 'resume', 'step' or 'wonder'" }, 400);
            return true;
          }
          server.sendJson(res, system.curiosity.status());
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
