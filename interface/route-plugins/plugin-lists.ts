/** Plugin "plugin-lists-routes". The plugins that answer a message, and the tool plugins. */
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { saveLoopOff } from '../runner-plugins.js';
import type { ServerPlugin } from '../server-plugins.js';

export const pluginListsRoutes: ServerPlugin = {
  id: 'plugin-lists-routes',
  description: 'The plugins that answer a message, and the tool plugins.',
  guarded: true,
  order: 188,
  routes: [
    // /api/loop-plugins — the AI runner as a series of plugins (plugin_manager/loop.ts, interface/runner-plugins.ts).
    //   GET                       { runner: [...], brain: [...], lastTrace, lastBrainTrace }: every step, in order, on or off
    //   POST { id, on }           switch one step on or off (owner or admin); saved to config/loop-plugins.json
    {
      match: (pathname) => pathname === '/api/loop-plugins',
      handle: async ({ server, req, res, method }) => {
        const runnerChain = server.runner.plugins;
        const brainChain = server.runner.getLLM().brainPlugins;
        const view = () => ({
          runner: runnerChain.describe(),
          brain: brainChain.describe(),
          lastTrace: server.runner.lastTrace,
          lastBrainTrace: server.runner.getLLM().lastBrainTrace ?? [],
        });
        try {
          if (method === 'GET') { server.sendJson(res, view()); return true; }
          if (method === 'POST') {
            if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can switch the runner\'s plugins.' }, 403); return true; }
            const body = await server.parseBody(req, 16 * 1024) as { id?: unknown; on?: unknown } | null;
            const id = typeof body?.id === 'string' ? body.id : '';
            if (typeof body?.on !== 'boolean') { server.sendJson(res, { error: 'Send { id, on: true|false }.' }, 400); return true; }
            const chain = id.startsWith('brain.') ? brainChain : runnerChain;
            if (!chain.setEnabled(id, body.on)) {
              server.sendJson(res, { error: chain.describe().some(p => p.id === id) ? `"${id}" writes the reply and cannot be turned off.` : `No runner plugin called "${id}".` }, 400);
              return true;
            }
            const saveError = saveLoopOff([...runnerChain.offIds(), ...brainChain.offIds()]);
            server.sendJson(res, { ...view(), saved: saveError === null, ...(saveError ? { saveError } : {}) });
            return true;
          }
          server.sendJson(res, { error: 'GET or POST' }, 405);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/plugins' && method === 'GET',
      handle: async ({ server, res }) => {
        const registry = server.runner.getPluginRegistry();
        const plugins = registry.listPlugins();
        const active = new Set(registry.listActivePlugins().map(p => p.id));
        server.sendJson(res, {
          plugins: plugins.map(p => ({ ...p, active: active.has(p.id) })),
          total: plugins.length,
          activeCount: active.size,
          skillCount: registry.getSkillCount(),
        });
        return true;
      },
    },
  ],
  start: () => undefined,
};
