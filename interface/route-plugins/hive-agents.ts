/** Plugin "hive-agents-routes". The hive agents drawn behind every page. */
import { hiveAgentsOverview } from '../../models && skills/core/project-hive.js';
import type { ServerPlugin } from '../server-plugins.js';

export const hiveAgentsRoutes: ServerPlugin = {
  id: 'hive-agents-routes',
  description: 'The hive agents drawn behind every page.',
  order: 158,
  routes: [
    // GET /api/hive-agents — one entry per agent on a hive team, for the background:
    // each gets its own sphere and shoggoth. Names and whether the hive is working, nothing more.
    {
      match: (pathname, method) => pathname === '/api/hive-agents' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { agents: hiveAgentsOverview() });
        return true;
      },
    },
  ],
  start: () => undefined,
};
