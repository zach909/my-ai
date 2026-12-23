/** Plugin "workspaces-routes". Workspaces. */

import type { ServerPlugin } from '../server-plugins.js';

export const workspacesRoutes: ServerPlugin = {
  id: 'workspaces-routes',
  description: 'Workspaces.',
  order: 136,
  routes: [
    // ── Virtual workspaces ───────────────────────────────────────────────
    // Named, in-app groups of chat threads (models && skills/core/workspace-store.ts).
    // Not OS-level virtual desktop switching -- see docs/PLATFORMS.md.
    //   GET    /api/workspaces                       list + which one is active
    //   POST   /api/workspaces              {name}    create
    //   POST   /api/workspaces/:id/rename   {name}
    //   POST   /api/workspaces/:id/activate
    //   POST   /api/workspaces/:id/threads  {threadId, member}
    //   DELETE /api/workspaces/:id
    {
      match: (pathname, method) => pathname === '/api/workspaces' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { WorkspaceStore } = await import('../../models && skills/core/workspace-store.js');
          const store = new WorkspaceStore();
          server.sendJson(res, { workspaces: store.list(), activeId: store.getActiveId() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/workspaces' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { name?: string } | null;
          const { WorkspaceStore } = await import('../../models && skills/core/workspace-store.js');
          server.sendJson(res, new WorkspaceStore().create(String(body?.name ?? '')), 201);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname) => /^\/api\/workspaces\/([^/]+)(?:\/(rename|activate|threads))?$/.test(pathname),
      passes: true,
      handle: async ({ server, req, res, pathname, method }) => {
        const workspaceMatch = pathname.match(/^\/api\/workspaces\/([^/]+)(?:\/(rename|activate|threads))?$/);
        const id = decodeURIComponent(workspaceMatch[1]);
        const action = workspaceMatch[2];
        try {
          const { WorkspaceStore } = await import('../../models && skills/core/workspace-store.js');
          const store = new WorkspaceStore();

          if (!action && method === 'DELETE') {
            server.sendJson(res, { deleted: store.delete(id) });
            return true;
          }
          if (action === 'rename' && method === 'POST') {
            const body = await server.parseBody(req) as { name?: string } | null;
            const workspace = store.rename(id, String(body?.name ?? ''));
            if (!workspace) { server.sendJson(res, { error: `No workspace "${id}".` }, 404); return true; }
            server.sendJson(res, workspace);
            return true;
          }
          if (action === 'activate' && method === 'POST') {
            store.setActive(id);
            server.sendJson(res, { activeId: store.getActiveId() });
            return true;
          }
          if (action === 'threads' && method === 'POST') {
            const body = await server.parseBody(req) as { threadId?: string; member?: boolean } | null;
            if (!body?.threadId || typeof body.member !== 'boolean') {
              server.sendJson(res, { error: 'Expected { threadId: string, member: boolean }' }, 400);
              return true;
            }
            const workspace = store.setThreadMembership(id, body.threadId, body.member);
            if (!workspace) { server.sendJson(res, { error: `No workspace "${id}".` }, 404); return true; }
            server.sendJson(res, workspace);
            return true;
          }
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
          return true;
        }
        return false;
      },
    },
  ],
  start: () => undefined,
};
