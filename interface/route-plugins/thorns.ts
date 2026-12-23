/** Plugin "thorns-routes". THORNS: read the intent of a message. */

import type { ServerPlugin } from '../server-plugins.js';

export const thornsRoutes: ServerPlugin = {
  id: 'thorns-routes',
  description: 'THORNS: read the intent of a message.',
  order: 182,
  routes: [
    {
      match: (pathname, method) => pathname === '/api/thorns' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { message?: string } | null;
          const message = body?.message ?? '';
          const thornsOut = await server.runner.getLLM().thinkAbout(message);
          server.sendJson(res, {
            response: thornsOut.response,
            intent: thornsOut.intent,
            crossCheck: thornsOut.crossCheck,
            simulation: thornsOut.simulation,
            noveltyScore: thornsOut.noveltyScore,
            timestamp: Date.now(),
          });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
