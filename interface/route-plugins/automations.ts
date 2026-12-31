/** Plugin "automations-routes". TypeScript automations: write, turn on, run, remove. */
import { STARTERS, automationsOn, nameFrom, sharedAutomations } from '../workbench/automations.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { readInstalled, uninstallItem } from '../../models && skills/core/store-install.js';
import type { ServerPlugin } from '../server-plugins.js';

export const automationsRoutes: ServerPlugin = {
  id: 'automations-routes',
  description: 'TypeScript automations: write, turn on, run, remove.',
  order: 169,
  routes: [
    // /api/automations (interface/workbench/automations.ts). Owner or admin only: an automation is a program that runs.
    //   GET                                                  { on, folder, starters, automations }
    //   POST { action: "save", name, code }                  { name, problem }: saved and off; problem when it does not parse
    //   POST { action: "read" | "on" | "off" | "run" | "remove", name }
    {
      match: (pathname) => pathname === '/api/automations',
      handle: async ({ server, req, res, method }) => {
        try {
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can manage automations.' }, 403); return true; }
          const autos = sharedAutomations();
          if (method === 'GET') {
            server.sendJson(res, { on: automationsOn() && !!autos, folder: autos?.dir ?? null, starters: STARTERS, automations: autos?.list() ?? [] });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          if (!autos) { server.sendJson(res, { error: 'Automations are not running (NEUROCLAW_AUTOMATIONS=0, or the app is still starting).' }, 503); return true; }
          const body = (await server.parseBody(req, 600 * 1024) ?? {}) as Record<string, unknown>;
          const name = body.action === 'save' ? nameFrom(body.name) : String(body.name ?? '');
          try {
            switch (body.action) {
              case 'save': server.sendJson(res, autos.save(name, String(body.code ?? ''))); return true;
              case 'read': { const code = autos.read(name); server.sendJson(res, code === null ? { error: 'No automation with that name.' } : { name, code }, code === null ? 404 : 200); return true; }
              case 'on': server.sendJson(res, { automation: await autos.turnOn(name) }); return true;
              case 'off': server.sendJson(res, { off: autos.turnOff(name) }); return true;
              case 'run': server.sendJson(res, { run: await autos.runNow(name) }); return true;
              case 'remove': {
                const removed = autos.remove(name);
                // One that came from the Store is no longer installed either.
                if (removed && readInstalled('automations', name)) uninstallItem('automations', name);
                server.sendJson(res, { removed }); return true;
              }
              default: server.sendJson(res, { error: 'action must be save, read, on, off, run or remove.' }, 400); return true;
            }
          } catch (e) { server.sendJson(res, { error: (e as Error).message }, 400); return true; }
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
