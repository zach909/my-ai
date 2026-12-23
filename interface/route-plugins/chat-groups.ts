/** Plugin "chat-groups-routes". Chat groups of AI agents, behind their own optional password. */

import type { ServerPlugin } from '../server-plugins.js';

export const chatGroupsRoutes: ServerPlugin = {
  id: 'chat-groups-routes',
  description: 'Chat groups of AI agents, behind their own optional password.',
  order: 122,
  routes: [
    // Unauthenticated on purpose (a boolean, nothing sensitive) -- the
    // chat-groups page needs to know whether to show its login form
    // *before* it has a password to send.
    {
      match: (pathname, method) => pathname === '/api/chat-groups/lock-status' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { locked: server.chatGroupsLock.required });
        return true;
      },
    },
    {
      match: (pathname) => pathname.startsWith('/api/chat-groups/'),
      passes: true,
      handle: async ({ server, req, res }) => {
        if (await server.isChatGroupsAuthorized(req)) return false;
        server.requireChatGroupsAuth(res);
        return true;
      },
    },
    // GET /api/chat-groups/agents — hive agents available to the default
    // chat group, for the /app/chat-groups page's roster panel.
    {
      match: (pathname, method) => pathname === '/api/chat-groups/agents' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getBot } = await import('../../src/server/bot-service.js');
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const bot = await getBot(await getNeuroclawSystem());
          const system = bot.getSystem();
          if (!system) {
            server.sendJson(res, { error: 'Hive mind unavailable in fallback mode' }, 503);
            return true;
          }
          server.sendJson(res, { agents: system.hive.list().map(a => a.snapshot()) });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat-groups/collaborate — runs NeuroclawSystem.collaborate(),
    // which has the hive's chat group discuss a task and vote on a decision.
    // Powers the /app/chat-groups page.
    {
      match: (pathname, method) => pathname === '/api/chat-groups/collaborate' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { task?: string } | null;
          const task = body?.task;
          if (!task || typeof task !== 'string') {
            server.sendJson(res, { error: 'Missing task field' }, 400);
            return true;
          }
          const { getBot } = await import('../../src/server/bot-service.js');
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const bot = await getBot(await getNeuroclawSystem());
          const system = bot.getSystem();
          if (!system) {
            server.sendJson(res, { error: 'Hive mind unavailable in fallback mode' }, 503);
            return true;
          }
          const result = await system.collaborate(task);
          server.sendJson(res, {
            discussion: result.discussion,
            decision: result.decision,
            complete: result.complete,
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
