/** Plugin "self-learn-routes". Plugins and skills the AI learned: what it has, on or off, and feedback. */
import { aiPluginsOn, feedback as learnFeedback, learnedSummary, makePlugin, pluginPlace, setLearned } from '../workbench/self-learn.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { learnablesFeedback, learnablesSummary, loopFeedback, setLearnable } from '../workbench/learnables.js';
import { recentRuns as sandboxRuns } from '../workbench/sandbox.js';
import { sharedAutonomy } from '../workbench/autonomy.js';
import { roundReview } from '../workbench/round-review.js';
import type { ServerPlugin } from '../server-plugins.js';

export const selfLearnRoutes: ServerPlugin = {
  id: 'self-learn-routes',
  description: 'Plugins and skills the AI learned: what it has, on or off, and feedback.',
  order: 172,
  routes: [
    // /api/self-learn — what the AI learned itself (self-learn.ts) and the sandbox's runs (sandbox.ts).
    //   GET                                                     { sandbox, plugins, skills, net, learnables, runs }
    //   POST { action: "on" | "off" | "remove", kind: "plugin" | "skill", name }   (owner or admin)
    //        | { action: "make", name, kind: "tool|step|after|page|api|timer", description, code, tests, when?, every? }   install a plugin
    //        | { action: "freeze" | "unfreeze" | "reset", id }   a learnable (learnables.ts: dials, made tools ...)
    //        | { action: "feedback", good: true | false }         thumbs on the last task, for what it used
    {
      match: (pathname) => pathname === '/api/self-learn',
      handle: async ({ server, req, res, method }) => {
        try {
          if (method === 'GET') { server.sendJson(res, { ...learnedSummary(), learnables: learnablesSummary(), runs: sandboxRuns(30) }); return true; }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can change what the AI learned.' }, 403); return true; }
          const body = (await server.parseBody(req, 128 * 1024) ?? {}) as { action?: unknown; kind?: unknown; name?: unknown; good?: unknown };
          if (body.action === 'make') {
            if (!aiPluginsOn()) { server.sendJson(res, { ok: false, error: 'Making plugins is turned off (NEUROCLAW_AI_PLUGINS=0).' }, 409); return true; }
            const made = await makePlugin(body as unknown as Parameters<typeof makePlugin>[0]);
            server.sendJson(res, made.ok ? { ok: true, made: pluginPlace(made.plugin!), cases: made.result.total } : { ok: false, error: made.reason, failures: made.result.failures }, made.ok ? 200 : 400);
            return true;
          }
          if (body.action === 'feedback') { const good = body.good === true; if (roundReview().listening) roundReview().feedback(good); server.sendJson(res, { ...learnFeedback(good), learnables: learnablesFeedback(good), loop: await loopFeedback(good) }); return true; }
          if (body.action === 'freeze' || body.action === 'unfreeze' || body.action === 'reset') {
            const id = typeof (body as { id?: unknown }).id === 'string' ? String((body as { id?: unknown }).id) : '';
            const ok = !!id && setLearnable(id, body.action);
            server.sendJson(res, { ok }, ok ? 200 : 404);
            return true;
          }
          const kind = body.kind === 'plugin' || body.kind === 'skill' ? body.kind : null;
          const action = body.action === 'on' || body.action === 'off' || body.action === 'remove' ? body.action : null;
          if (!kind || !action || typeof body.name !== 'string') { server.sendJson(res, { error: 'Give action (on, off, remove or feedback), kind (plugin or skill) and name.' }, 400); return true; }
          const ok = setLearned(kind, body.name, action);
          if (ok) { try { sharedAutonomy().log.add('answered', `${action === 'remove' ? 'removed' : `turned ${action}`} the learned ${kind} ${body.name}`, { from: 'owner' }); } catch { /* best effort */ } }
          server.sendJson(res, { ok }, ok ? 200 : 404);
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
