/** Plugin "harness-tuning-routes". The agent harness: improving it, and saved sets of dials. */
import { activeProfile, loadProfiles, saveProfiles } from '../workbench/dial-profiles.js';
import { improveHarness } from '../workbench/self-improve.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { loadHarnessConfig, undoHarnessConfig } from '../workbench/harness-config.js';
import { openModelLoop } from '../workbench/agent-executor.js';
import type { ServerPlugin } from '../server-plugins.js';

export const harnessTuningRoutes: ServerPlugin = {
  id: 'harness-tuning-routes',
  description: 'The agent harness: improving it, and saved sets of dials.',
  order: 176,
  routes: [
    // /api/self-improve — the harness improves itself on the frozen reliability suite (self-improve.ts). Owner only.
    //   GET                                          { running, last, config, versions }
    //   POST { action: "start", rounds? } | { action: "undo" }
    {
      match: (pathname) => pathname === '/api/self-improve',
      handle: async ({ server, req, res, method }) => {
        try {
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner can run self-improvement.' }, 403); return true; }
          if (method === 'GET') { const c = loadHarnessConfig(); server.sendJson(res, { running: !!server.improving, last: server.lastImprove, log: server.improveLog.slice(-40), config: c.approved, versions: c.versions.length }); return true; }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          const body = (await server.parseBody(req, 4 * 1024) ?? {}) as { action?: unknown; rounds?: unknown };
          if (body.action === 'undo') { server.sendJson(res, { config: undoHarnessConfig() }); return true; }
          if (body.action !== 'start') { server.sendJson(res, { error: 'action must be start or undo.' }, 400); return true; }
          if (server.improving) { server.sendJson(res, { error: 'Already running.' }, 409); return true; }
          const model = openModelLoop();
          if (!model) { server.sendJson(res, { error: 'The open model is not ready yet.' }, 409); return true; }
          server.improveLog = [];
          server.improving = improveHarness({ model, rounds: Math.min(20, Math.max(1, Number(body.rounds) || 8)), onLog: (l) => { server.improveLog.push(l); console.log(`[self-improve] ${l}`); } })
            .then((r) => { server.lastImprove = r; })
            .catch((e) => { server.improveLog.push(`failed: ${(e as Error).message}`); })
            .finally(() => { server.improving = null; });
          server.sendJson(res, { started: true });
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
    // /api/dials/profiles — behaviour-dial profiles (work, chill ...) that switch by time or app (dial-profiles.ts).
    //   GET ?app=<program>                     { profiles, chosen, active, why }
    //   POST { profiles?, chosen? }            save; chosen "auto" or null = by the clock
    {
      match: (pathname) => pathname === '/api/dials/profiles',
      handle: async ({ server, req, res, method, url: parsedUrl }) => {
        try {
          if (method === 'GET') {
            const f = loadProfiles();
            const act = activeProfile(f, new Date(), parsedUrl.searchParams.get('app'));
            server.sendJson(res, { ...f, active: act.profile, why: act.why });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can change the profiles.' }, 403); return true; }
          const body = (await server.parseBody(req, 16 * 1024) ?? {}) as { profiles?: unknown; chosen?: unknown };
          try {
            const f = saveProfiles(body);
            const act = activeProfile(f);
            server.sendJson(res, { ...f, active: act.profile, why: act.why });
          } catch (e) { server.sendJson(res, { error: (e as Error).message }, 400); }
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
