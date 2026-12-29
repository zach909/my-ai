/** Plugin "chat-context-routes". What @ (things to read) and + (tools) in the message box offer. */
import { contextItems, toolItems } from '../chat-context.js';
import { agentToolsOn, toolsFor } from '../workbench/agent-executor.js';
import { openBrain } from '../../models && skills/core/open-model/open-brain.js';
import { sharedWorkbenchService } from '../workbench/service.js';
import type { ServerPlugin } from '../server-plugins.js';

export const chatContextRoutes: ServerPlugin = {
  id: 'chat-context-routes',
  description: 'Typing @ in the message box lists files, wiki pages, earlier chats and messages to send along; + lists the tools.',
  order: 162,
  routes: [
    // GET /api/chat/context?q=&chat=<the chat on screen> -> { items: [{ kind, id, label, hint }] }
    {
      match: (pathname, method) => pathname === '/api/chat/context' && method === 'GET',
      handle: async ({ server, res, url }) => {
        try {
          server.sendJson(res, { items: contextItems(url.searchParams.get('q') ?? '', { chats: server.chatHistory }, url.searchParams.get('chat') ?? '') });
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
    // GET /api/chat/tools?q= -> { items: [{ id, label, hint }] }. The AI's own tools are in it only while it has them.
    {
      match: (pathname, method) => pathname === '/api/chat/tools' && method === 'GET',
      handle: async ({ server, res, url }) => {
        try {
          const wb = agentToolsOn() && openBrain().ready ? sharedWorkbenchService().get() : null;
          const build = wb?.agents().find(a => a.name === 'build');
          const own = wb && build ? await toolsFor(build, wb, null) : [];
          server.sendJson(res, { items: toolItems(url.searchParams.get('q') ?? '', server.runner.getPluginRegistry(), own) });
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
