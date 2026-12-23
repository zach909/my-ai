/** Plugin "access-routes". What the AI may do on this computer: the access switch, each capability, and the Linux privilege broker. */
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

export const accessRoutes: ServerPlugin = {
  id: 'access-routes',
  description: 'What the AI may do on this computer: the access switch, each capability, and the Linux privilege broker.',
  guarded: true,
  order: 134,
  routes: [
    // ── Computer access: the off switches ───────────────────────────────
    // Everything here sits behind the blanket password gate, which is the
    // right default for it: these routes decide what the agent may do to the
    // machine. Turning access OFF is offered to the agent too (see
    // plugins/computer-access.ts); turning it back ON is only ever here,
    // because an agent that can restore its own access has no off switch.
    {
      match: (pathname, method) => pathname === '/api/access' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { describeAccess, sharedAccessManager } = await import('../../models && skills/core/access-settings.js');
          server.sendJson(res, describeAccess(sharedAccessManager()));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/access/switch' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { name?: string; on?: boolean } | null;
          const { ACCESS_SWITCHES } = await import('../../models && skills/core/access-manager.js');
          const { describeAccess, sharedAccessManager } = await import('../../models && skills/core/access-settings.js');
          if (!body || !(ACCESS_SWITCHES as readonly string[]).includes(String(body.name)) || typeof body.on !== 'boolean') {
            server.sendJson(res, { error: `Expected { name: ${ACCESS_SWITCHES.join('|')}, on: boolean }` }, 400);
            return true;
          }
          const manager = sharedAccessManager();
          manager.setSwitch(body.name as (typeof ACCESS_SWITCHES)[number], body.on);
          server.sendJson(res, describeAccess(manager));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // Granting and revoking one capability at a time. A grant below the level
    // a capability requires is refused rather than quietly raised, so this
    // returns the AccessManager's own error text instead of inventing one.
    {
      match: (pathname, method) => pathname === '/api/access/capability' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { capability?: string; level?: string | null; paths?: string[] } | null;
          const { CAPABILITIES, ACCESS_LEVELS } = await import('../../models && skills/core/access-manager.js');
          const { describeAccess, sharedAccessManager, persistSettings } = await import('../../models && skills/core/access-settings.js');
          if (!body || !(CAPABILITIES as readonly string[]).includes(String(body.capability))) {
            server.sendJson(res, { error: 'Expected { capability, level } where capability is a known capability.' }, 400);
            return true;
          }
          const manager = sharedAccessManager();
          const capability = body.capability as (typeof CAPABILITIES)[number];
          if (body.level === null) {
            manager.revoke(capability);
          } else if ((ACCESS_LEVELS as readonly string[]).includes(String(body.level))) {
            manager.grant({
              capability,
              level: body.level as (typeof ACCESS_LEVELS)[number],
              paths: Array.isArray(body.paths) ? body.paths : undefined,
            });
          } else {
            server.sendJson(res, { error: `level must be null or one of ${ACCESS_LEVELS.join(', ')}.` }, 400);
            return true;
          }
          // Grants are only persisted on a switch flip otherwise, and a grant
          // that vanishes at restart is the same broken promise as a switch
          // that does.
          persistSettings({ switches: manager.switchState(), grants: manager.list() });
          server.sendJson(res, describeAccess(manager));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // ── Linux root/system access: pkexec-backed, deny-by-default ───────
    // See models && skills/core/linux-privilege-broker.ts. Reading status
    // (including the allowlist) is available to any authenticated session;
    // changing the allowlist or the master switch is owner/admin only,
    // because it decides what the agent's pkexec calls are allowed to touch.
    {
      match: (pathname, method) => pathname === '/api/linux-privilege-broker' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { loadBrokerSettings, helperStatus, readAudit } = await import('../../models && skills/core/linux-privilege-broker.js');
          const settings = loadBrokerSettings();
          server.sendJson(res, { ...settings, ...(await helperStatus(settings)), audit: readAudit(20) });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/linux-privilege-broker' && method === 'POST',
      handle: async ({ server, req, res }) => {
        if (!isOwnerOrAdmin()) {
          server.sendJson(res, { error: 'Only the owner or an admin may change this.' }, 403);
          return true;
        }
        try {
          const body = await server.parseBody(req) as { enabled?: boolean; allowedServices?: string[]; allowedCommands?: string[] } | null;
          const { loadBrokerSettings, saveBrokerSettings, helperStatus, validCommandEntry } = await import('../../models && skills/core/linux-privilege-broker.js');
          const current = loadBrokerSettings();
          const commands = Array.isArray(body?.allowedCommands) ? body.allowedCommands.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean) : current.allowedCommands;
          const bad = commands.map((c) => [c, validCommandEntry(c)] as const).find(([, why]) => why !== null);
          if (bad) { server.sendJson(res, { error: `${bad[0]}: ${bad[1]}.` }, 400); return true; }
          const next = {
            enabled: typeof body?.enabled === 'boolean' ? body.enabled : current.enabled,
            allowedServices: Array.isArray(body?.allowedServices) ? body.allowedServices.filter((s): s is string => typeof s === 'string') : current.allowedServices,
            allowedCommands: [...new Set(commands)],
          };
          const status = saveBrokerSettings(next);
          if (!status.ok) {
            server.sendJson(res, { error: status.error ?? 'Could not save.' }, 500);
            return true;
          }
          server.sendJson(res, { ...next, ...(await helperStatus(next)) });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // What this machine can actually do graphically. Reports rather than
    // pretends: no session, or a missing tool, comes back as plain text.
    {
      match: (pathname, method) => pathname === '/api/access/probe' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { DesktopControl } = await import('../../models && skills/core/desktop-control.js');
          const { sharedAccessManager } = await import('../../models && skills/core/access-settings.js');
          server.sendJson(res, await new DesktopControl(sharedAccessManager()).probe());
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
