/** Plugin "apps-routes". Apps started from NeuroClaw, and opening its own window. */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { spawn } from 'node:child_process';
import type { ServerPlugin } from '../server-plugins.js';

export const appsRoutes: ServerPlugin = {
  id: 'apps-routes',
  description: 'Apps started from NeuroClaw, and opening its own window.',
  order: 210,
  routes: [
    // POST /api/open-app — show the main NeuroClaw window (the popup's pill asks for this). It runs the desktop
    // launcher: a window that is already open, or hidden in the top bar, is brought up; otherwise a new one opens. It
    // never opens a browser (AGENTS.md, NO BROWSER), and never loads the full app inside the little popup window.
    {
      match: (pathname, method) => pathname === '/api/open-app' && method === 'POST',
      handle: async ({ server, res }) => {
        try {
          if (!isOwnerOrAdmin()) { server.sendJson(res, { ok: false, error: 'Only the owner or an admin can open the app window.' }, 403); return true; }
          const { spawn } = await import('node:child_process');
          const launcher = path.join(process.env.NEUROCLAW_APP_HOME || process.cwd(), 'scripts', 'desktop-launcher.mjs');
          if (!existsSync(launcher)) { server.sendJson(res, { ok: false, error: 'The desktop launcher is not in this copy of NeuroClaw.' }, 404); return true; }
          const port = String(server.port || Number(process.env.NEUROCLAW_WEB_PORT) || 7861);
          const child = spawn(process.execPath, [launcher, '--port', port], { detached: true, stdio: 'ignore', env: { ...process.env, NEUROCLAW_AUTO_UPDATE: '0' } });
          child.on('error', () => { /* reported to nobody: the popup has already closed */ });
          child.unref();
          server.sendJson(res, { ok: true });
        } catch (err) {
          server.sendJson(res, { ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // POST /api/apps/launch — launch an application via AppLauncher
    {
      match: (pathname, method) => pathname === '/api/apps/launch' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            { command?: string; args?: string[]; name?: string; workspace?: number } | null;

          if (!body?.command || typeof body.command !== 'string') {
            server.sendJson(res, { error: 'Missing command field' }, 400);
            return true;
          }
          if (body.args !== undefined && (!Array.isArray(body.args) || !body.args.every(a => typeof a === 'string'))) {
            server.sendJson(res, { error: 'args must be an array of strings' }, 400);
            return true;
          }

          const app = server.launcher.launch(body.command, {
            name: body.name,
            args: body.args,
            workspace: body.workspace ?? -1,
            waitForWindow: true,
          });

          server.sendJson(res, {
            ok: true,
            appId: app.id,
            name: app.name,
            pid: app.pid,
            workspace: app.workspace,
          });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // GET /api/apps/list — list launched applications
    {
      match: (pathname, method) => pathname === '/api/apps/list' && method === 'GET',
      handle: async ({ server, res }) => {
        const apps = server.launcher.listApps();
        const active = server.launcher.listActive();
        server.sendJson(res, {
          apps: apps.map(a => ({ ...a, active: a.active })),
          total: apps.length,
          activeCount: active.length,
        });
        return true;
      },
    },
    // POST /api/apps/close — close a launched application
    {
      match: (pathname, method) => pathname === '/api/apps/close' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { appId?: string } | null;
        
          if (!body?.appId) {
            server.sendJson(res, { error: 'Missing appId field' }, 400);
            return true;
          }

          const closed = server.launcher.close(body.appId);
          server.sendJson(res, { ok: closed, appId: body.appId });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/apps/launch-package — launch .deb/.exe/.apk packages
    {
      match: (pathname, method) => pathname === '/api/apps/launch-package' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            { path?: string; type?: 'deb' | 'exe' | 'apk' } | null;

          if (!body?.path || typeof body.path !== 'string') {
            server.sendJson(res, { error: 'Missing path field' }, 400);
            return true;
          }
          // A path starting with "-" would be read as a flag by apt/wine/adb
          // (e.g. "-y", "--allow-downgrades") once it lands in the args array
          // below, rather than as the package path it's supposed to be --
          // launch() no longer runs these through a shell (see app-launcher.js),
          // so this is argument injection, not command injection, but it's the
          // same "attacker-controlled string reaches a privileged command
          // unvalidated" root cause and costs nothing to reject.
          if (body.path.startsWith('-')) {
            server.sendJson(res, { error: 'Invalid path field' }, 400);
            return true;
          }

          const packagePath = body.path;
          let command: string;
          let args: string[] = [];
          const type = body.type || (
            packagePath.endsWith('.deb') ? 'deb' :
            packagePath.endsWith('.exe') ? 'exe' :
            packagePath.endsWith('.apk') ? 'apk' : undefined
          );

          switch (type) {
            case 'deb':
              command = 'sudo';
              args = ['apt', 'install', '-y', packagePath];
              break;
            case 'exe':
              command = 'wine';
              args = [packagePath];
              break;
            case 'apk':
              command = 'adb';
              args = ['install', packagePath];
              break;
            default:
              // Try to run as executable
              command = packagePath;
          }

          const app = server.launcher.launch(command, {
            name: packagePath.split('/').pop() || 'package',
            args,
            workspace: -1,
          });

          server.sendJson(res, {
            ok: true,
            appId: app.id,
            name: app.name,
            pid: app.pid,
            packageType: type,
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
