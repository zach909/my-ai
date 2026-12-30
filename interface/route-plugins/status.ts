/** Plugin "status-routes". What the app is doing: status, whether it is thinking, activity and how long a run takes. */
import { ACTIVITY_MAX, activityLog, clip } from '../server-kit.js';
import { chosenModel, openBrain, parallelAiOn } from '../../models && skills/core/open-model/open-brain.js';
import { solidLevel } from '../thinking-icon.js';
import type { ServerPlugin } from '../server-plugins.js';

export const statusRoutes: ServerPlugin = {
  id: 'status-routes',
  description: 'What the app is doing: status, whether it is thinking, activity and how long a run takes.',
  order: 150,
  routes: [
    // GET /api/thinking: is the AI making a reply right now? Cheap, so the top bar icon can ask often.
    {
      match: (pathname, method) => pathname === '/api/thinking' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { thinking: server.thinkingTurns, neurons: server.thinkingNeurons, solid: solidLevel(server.thinkingNeurons) });
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/status' && method === 'GET',
      handle: async ({ server, res }) => {
        const status = server.runner.getStatus();
        server.sendJson(res, {
          running: status.running,
          uptime: Math.floor(status.uptime),
          subsystems: status.subsystems,
          // How many previously saved Extension Builder networks (Main
          // Network, Coding Skills Network, a merge, ...) this boot picked
          // up and remembered into the live agent -- see
          // loadSavedExtensions()'s own doc comment.
          loadedExtensions: server.loadedExtensions,
          llm: {
            neurons: status.llm.neuronCount,
            connections: status.llm.connectionCount,
            experts: status.llm.expertCount,
            expertsCount: status.llm.expertCount,
            generations: status.llm.generationCount,
            extensions: status.llm.selfExtensionCount,
            contextLength: status.llm.contextLength,
            valuePoints: status.llm.valueDistribution?.totalPoints ?? 0,
            hyperPatterns: status.llm.hyperPatternsSeen ?? 0,
            rlmExploration: (status.llm.rlmExplorationRate * 100).toFixed(1) + '%',
          },
          // The open model that writes chat replies when it is ready (core/open-model/open-brain.ts).
          openModel: openBrain().getStatus(),
        });
        return true;
      },
    },
    // GET /api/ai-activity — every AI the open model is writing for right now (a hive agent's name, or "chat"),
    // how far along it is, and how many write together in one batch (NEUROCLAW_PARALLEL_AI=on). One thinking shape each.
    {
      match: (pathname, method) => pathname === '/api/ai-activity' && method === 'GET',
      handle: async ({ server, res }) => {
        const brain = openBrain();
        server.sendJson(res, { parallel: parallelAiOn(), ais: brain.activity() });
        return true;
      },
    },
    // GET /api/activity -- what the agent has been doing, newest first:
    // chat turns (from the activity log above) and every tool call the tool
    // layer has recorded, with its arguments and result. Read-only.
    {
      match: (pathname, method) => pathname === '/api/activity' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const events: Array<Record<string, unknown>> = activityLog.map(e => ({ ...e }));
          let toolsEnabled = false;
          try {
            const { getNeuroclawSystem } = await import('../../src/index.js');
            const layer = (await getNeuroclawSystem()).toolNeurons;
            if (layer) {
              toolsEnabled = true;
              layer.history().forEach((call, i) => {
                events.push({
                  id: `tool-${i}-${call.startedAt}`,
                  kind: 'tool',
                  status: call.ok ? 'ok' : 'error',
                  title: `${call.plugin}.${call.tool}`,
                  origin: call.origin,
                  args: clip(call.args),
                  detail: call.ok ? clip(call.result) : call.error,
                  startedAt: call.startedAt,
                  endedAt: call.endedAt,
                });
              });
            }
          } catch { /* no tool layer is not an error; chat activity still shows */ }
          events.sort((a, b) => Number(b.startedAt) - Number(a.startedAt));
          server.sendJson(res, { toolsEnabled, events: events.slice(0, ACTIVITY_MAX) });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // GET /api/run-clock — the long jobs going on now (chat turns, autonomy tasks), each with how long it has run and a
    // guess of how much longer (core/run-clock.ts). ?since=<ms> keeps runs started at or after then; ?kind= one kind.
    {
      match: (pathname, method) => pathname === '/api/run-clock' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        const { sharedRunClock, formatSpan } = await import('../../models && skills/core/run-clock.js');
        const since = Number(parsedUrl.searchParams.get('since')) || 0;
        const kind = parsedUrl.searchParams.get('kind');
        const now = Date.now();
        const runs = sharedRunClock().running(now)
          .filter((r) => (!since || r.startedAt >= since - 2000) && (!kind || r.kind === kind))
          .map((r) => ({ ...r, elapsed: formatSpan(r.elapsedMs), left: formatSpan(r.guess.remainingMs, { round: 'minutes' }) }));
        // The time limit the person gave the chat reply being written (pace.ts), which they may change (POST /api/time-limit).
        const { newestTurnLimit } = await import('../../models && skills/core/chat-stop.js');
        const limitAt = openBrain().timeLimitNow() ?? newestTurnLimit();
        const limitLeftMs = limitAt === null ? null : Math.max(0, limitAt - now);
        // ?next=1: the guess for a run of that kind not started yet, the time shown before sending (the person may type their own).
        const { estimateRemaining } = await import('../../models && skills/core/run-clock.js');
        const next = parsedUrl.searchParams.get('next') && kind ? estimateRemaining(sharedRunClock().past(), { kind, elapsedMs: 0 }, now) : undefined;
        // ?modes=1: what to expect of each of the five team modes (core/team-modes.ts), for the page's picker.
        const modes = parsedUrl.searchParams.get('modes') ? (await import('../../models && skills/core/team-modes.js')).modeTimes(sharedRunClock().past()) : undefined;
        server.sendJson(res, { now, runs, past: sharedRunClock().past().length, limitLeftMs, ...(next ? { next } : {}), ...(modes ? { modes, modelOff: chosenModel() === null } : {}) });
        return true;
      },
    },
    // POST /api/time-limit {ms} — change the time limit of the reply being written now ({ms: null} takes it away).
    // The AI shrinks or grows at its next piece to answer by then, and the reply ends at it (core/open-model/pace.ts).
    {
      match: (pathname, method) => pathname === '/api/time-limit' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const { parseTimeLimit } = await import('../../models && skills/core/open-model/pace.js');
        const body = await server.parseBody(req, 4096).catch(() => null) as { ms?: unknown } | null;
        const ms = body?.ms === null ? null : parseTimeLimit(body?.ms);
        if (body?.ms !== null && ms === null) { server.sendJson(res, { error: 'ms must be a time in milliseconds (1 s to 1 day), or null for no limit' }, 400); return true; }
        const { moveTurnLimit } = await import('../../models && skills/core/chat-stop.js');
        // While a tool or research runs the model writes nothing, and the turn's limit can still be moved.
        const at = ms === null ? null : Date.now() + ms;
        const ok = openBrain().setTimeLimit(at) || moveTurnLimit(at);
        server.sendJson(res, ok ? { ok, limitLeftMs: ms } : { ok, error: 'no reply is being written right now' }, ok ? 200 : 409);
        return true;
      },
    },
  ],
  start: () => undefined,
};
