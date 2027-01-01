/** Plugin "autonomy-routes". Autonomy: the agenda, the levels and the kill switch. */
import { answerTask, autonomyLevel, autonomyOn, autonomyRounds, autonomyState, giveFeedback, killAutonomy, markSeen, noticeEvent, resumeAutonomy, setAutonomyLevel, sharedAutonomy, unseenCount } from '../workbench/autonomy.js';
import { pulseNeuron } from '../workbench/pulse-neuron.js';
import { taskMaker } from '../workbench/task-maker.js';
import { agentPrompter } from '../workbench/agent-prompter.js';
import { autonomyLoop } from '../workbench/agent-executor.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { wakeNotice } from '../workbench/wake-hooks.js';
import type { ServerPlugin } from '../server-plugins.js';

export const autonomyRoutes: ServerPlugin = {
  id: 'autonomy-routes',
  description: 'Autonomy: the agenda, the levels and the kill switch.',
  guarded: true,
  order: 166,
  routes: [
    // /api/autonomy — the agent's own agenda, its triggers, the watcher and how much it may start by itself
    // (interface/workbench/autonomy.ts). Owner or admin only.
    //   GET                                   { on, level, tasks, triggers, watcher }
    //   POST { action: "add", task }          the owner adds a task
    //   POST { action: "accept" | "dismiss", id }   answer a task that is waiting (teaches the watcher)
    //   POST { action: "level", level }       ask | auto | full
    //   POST { action: "event", text }        something happened: the watcher scores it, and over the line makes a task
    //   POST { action: "task-net", on }       make tasks from what you say in chats (task-maker.ts): on or off
    //   POST { action: "prompter", on }       write the agent's next prompt from how its work ended (agent-prompter.ts): on or off
    //   GET ?neuron=1                         the pulsing neuron (pulse-neuron.ts) and whether the AI is autonomous
    //   POST { action: "pulse" }             one pulse by hand
    //   POST { action: "autonomous", on }    autonomous on or off; off takes the neuron away
    //   POST { action: "remove-trigger", id } remove a trigger the agent planted
    {
      match: (pathname) => pathname === '/api/autonomy',
      handle: async ({ server, req, res, method, url: parsedUrl }) => {
        try {
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can manage autonomy.' }, 403); return true; }
          const a = sharedAutonomy();
          if (method === 'GET' && parsedUrl.searchParams.get('neuron') === '1') { server.sendJson(res, pulseNeuron().status()); return true; }
          if (method === 'GET') {
            const st = autonomyState();
            const wantLog = parsedUrl.searchParams.get('log') === '1';
            server.sendJson(res, {
              on: autonomyOn(), running: !!autonomyLoop()?.running, level: autonomyLevel(),
              killed: st.killed === true, killedWhy: st.killedWhy ?? null, unseen: unseenCount(a),
              tasks: a.agenda.list().slice(-50).reverse(), triggers: a.triggers.list(), mapperOn: a.triggers.mapperOn(), watcher: { examples: a.watcher.seen }, taskNet: taskMaker()?.status() ?? null, prompter: agentPrompter()?.status() ?? null,
              ...(wantLog ? { log: a.log.list(200).reverse() } : {}),
            });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          const body = (await server.parseBody(req, 16 * 1024) ?? {}) as { action?: unknown; task?: unknown; id?: unknown; level?: unknown; text?: unknown; kind?: unknown; good?: unknown; on?: unknown; after?: unknown; effort?: unknown; questions?: unknown };
          const id = typeof body.id === 'string' ? body.id : '';
          switch (body.action) {
            case 'add': {
              const r = a.agenda.add(String(body.task ?? ''), 'owner', undefined, { after: typeof body.after === 'string' && body.after ? body.after : undefined, dials: { effort: body.effort, questions: body.questions } });
              if (r.ok) a.log.add('task-added', r.task.text, { id: r.task.id, from: 'owner' });
              server.sendJson(res, r, r.ok ? 200 : 400); return true;
            }
            case 'kill': server.sendJson(res, killAutonomy(typeof body.text === 'string' && body.text.trim() ? body.text.slice(0, 300) : 'The owner pressed stop.', a)); return true;
            case 'resume': server.sendJson(res, resumeAutonomy(a)); return true;
            case 'task-net': {
              const maker = taskMaker();
              if (!maker || typeof body.on !== 'boolean') { server.sendJson(res, { error: maker ? 'on must be true or false.' : 'Making tasks from chats is off (NEUROCLAW_TASK_NET=0).' }, 400); return true; }
              maker.setOn(body.on); server.sendJson(res, maker.status()); return true;
            }
            case 'prompter': {
              const p = agentPrompter();
              if (!p || typeof body.on !== 'boolean') { server.sendJson(res, { error: p ? 'on must be true or false.' : 'The agent prompter is off (NEUROCLAW_AGENT_PROMPTER=0).' }, 400); return true; }
              p.setOn(body.on); server.sendJson(res, p.status()); return true;
            }
            case 'seen': markSeen(a); server.sendJson(res, { ok: true }); return true;
            case 'feedback': {
              const kind = body.kind === 'task' ? 'task' : 'idea';
              const r = giveFeedback(kind, body.good === true, { id, text: typeof body.text === 'string' ? body.text : undefined }, a);
              server.sendJson(res, r, r.ok ? 200 : 400); return true;
            }
            case 'accept': case 'dismiss': {
              const t = answerTask(id, body.action === 'accept');
              // Go starts it now (also when autonomy's own rounds are off but the loop runs for wake hooks).
              if (t && body.action === 'accept' && t.status === 'pending') void autonomyLoop()?.wake(t.id)?.catch(() => undefined);
              server.sendJson(res, t ? { task: t } : { error: 'No waiting task with that id.' }, t ? 200 : 404); return true;
            }
            case 'level': { try { server.sendJson(res, { level: setAutonomyLevel(body.level) }); } catch (e) { server.sendJson(res, { error: (e as Error).message }, 400); } return true; }
            case 'pulse': pulseNeuron().pulse('hand'); server.sendJson(res, pulseNeuron().status()); return true;
            case 'autonomous': {
              if (typeof body.on !== 'boolean') { server.sendJson(res, { error: 'on must be true or false.' }, 400); return true; }
              const now = pulseNeuron().setAutonomous(body.on);
              if (!body.on) autonomyLoop()?.stop(); else if (autonomyRounds()) autonomyLoop()?.start();
              server.sendJson(res, now); return true;
            }
            case 'event': wakeNotice(String(body.text ?? '')); pulseNeuron().pulse('event'); server.sendJson(res, noticeEvent(String(body.text ?? ''))); return true;
            case 'remove-trigger': { const removed = a.triggers.remove(id); if (removed) a.log.add('removed', id, { id, from: 'owner' }); server.sendJson(res, { removed }); return true; }
            default: server.sendJson(res, { error: 'action must be add, accept, dismiss, level, event, remove-trigger, kill, resume, seen, task-net, prompter, pulse, autonomous or feedback.' }, 400); return true;
          }
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
