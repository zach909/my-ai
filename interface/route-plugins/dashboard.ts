/** Plugin "dashboard-routes". The built dashboard's files, and the old /app address. Last, because it is asked about every path nothing else took. */
import { serveDashboard } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const dashboardRoutes: ServerPlugin = {
  id: 'dashboard-routes',
  description: 'The built dashboard\'s files, and the old /app address.',
  order: 1000,
  routes: [
    {
      match: () => true,
      passes: true,
      handle: ({ req, res, pathname }) => serveDashboard(req, res, pathname),
    },
    // The React dashboard that used to live at /app was removed with React; its
    // /app home already only forwarded to the chat. Keep that, so the phone's web
    // view and old bookmarks open the app instead of a "Not Found".
    {
      match: (pathname, method) => (pathname === '/app' || pathname === '/app/') && (method === 'GET' || method === 'HEAD'),
      handle: async ({ res }) => {
        res.writeHead(302, { Location: '/' });
        res.end();
        return true;
      },
    },
  ],
  start: () => undefined,
};
