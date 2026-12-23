/** Plugin "task-skills-routes". Learning how to do a task. */

import type { ServerPlugin } from '../server-plugins.js';

export const taskSkillsRoutes: ServerPlugin = {
  id: 'task-skills-routes',
  description: 'Learning how to do a task.',
  order: 204,
  routes: [
    // Learning a task (models && skills/core/task-skill.ts): research how it is done, report, install the skill.
    //   GET    /api/task-skills          -- the reports, newest first
    //   GET    /api/task-skills?id=...   -- one report, with its markdown
    //   POST   /api/task-skills          -- { task, web?, graft? } research it now; installs the skill when something
    //                                       held up. graft (net skill into the mesh) is off unless asked for.
    //   DELETE /api/task-skills?id=...   -- uninstall the skill a report installed (the report stays)
    // GET/PUT /api/task-skills/settings -- { autoLearn }: research a how-to question about a new task on its own.
    {
      match: (pathname) => pathname === '/api/task-skills/settings',
      handle: async ({ server, req, res, method }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          if (method === 'GET') { server.sendJson(res, { autoLearn: system.taskAutoLearn() }); return true; }
          if (method !== 'PUT') { server.sendJson(res, { error: 'GET or PUT required' }, 405); return true; }
          const body = await server.parseBody(req) as { autoLearn?: unknown } | null;
          if (typeof body?.autoLearn !== 'boolean') { server.sendJson(res, { error: 'autoLearn must be true or false' }, 400); return true; }
          const saved = system.setTaskAutoLearn(body.autoLearn);
          server.sendJson(res, saved, saved.ok ? 200 : 500);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    {
      match: (pathname) => pathname === '/api/task-skills',
      handle: async ({ server, req, res, method }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id');
          if (method === 'GET') {
            if (id) {
              const one = system.taskSkills.get(id);
              if (!one) { server.sendJson(res, { error: 'no report with that id' }, 404); return true; }
              server.sendJson(res, one);
              return true;
            }
            server.sendJson(res, { reports: system.taskSkills.list(30).map(({ markdown: _m, ...r }) => r) });
            return true;
          }
          if (method === 'DELETE') {
            const done = id ? system.taskSkills.uninstall(id) : null;
            if (!done) { server.sendJson(res, { error: 'no installed skill for that report' }, 404); return true; }
            system.saveTaskSkills();
            server.sendJson(res, done);
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'GET, POST or DELETE required' }, 405); return true; }
          const body = await server.parseBody(req) as { task?: string; web?: boolean; graft?: boolean } | null;
          let run: Awaited<ReturnType<typeof system.learnTask>>;
          try {
            run = await system.learnTask(String(body?.task ?? ''), {
              web: body?.web !== false,
              graft: body?.graft === true ? async (name, neurons) => (await server.installSkillProject(name, neurons)).grafted : undefined,
            });
          } catch (err) {
            if (err instanceof TypeError) { server.sendJson(res, { error: err.message }, 400); return true; }
            throw err;
          }
          if (!run) { server.sendJson(res, { error: 'busy: one investigation at a time' }, 409); return true; }
          server.sendJson(res, { ...run.report, file: run.file });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
