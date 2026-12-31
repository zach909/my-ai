/** Plugin "hive-tools-routes". The hive mind's tools on the chat page: suggest a message, and vote. */
import { hideLine, hideTyped } from '../../models && skills/core/password-detector.js';
import { openModelLoop } from '../workbench/agent-executor.js';
import { runForPerson } from '../../models && skills/core/ai-lane.js';
import { beginTurn } from '../../models && skills/core/chat-stop.js';
import { MAX_CHOICES, cleanChoices, hiveSuggest, hiveToolsOn, hiveVote, parseVote } from '../../models && skills/core/hive-tools.js';
import { plainText } from '../visuals.js';
import type { ServerPlugin } from '../server-plugins.js';

export const hiveToolsRoutes: ServerPlugin = {
  id: 'hive-tools-routes',
  description: 'The hive mind\'s tools on the chat page: suggest a message, and vote.',
  order: 165,
  routes: [
    // /api/chat/hive (models && skills/core/hive-tools.ts). Nothing here sends a message: the page does, when the person says so.
    //   GET                                                        { on }
    //   POST { action: "suggest", history, turn? }                 { suggestions: [{ mind, text }] }
    //   POST { action: "vote", history, choices, turn? }           { choices, counts, ballots, winner } (winner: a place in choices, or null)
    //   POST { action: "vote", ask: "question: a | b", turn? }     the same, for choices the person typed
    // `turn` is an id of the page's own, for POST /api/chat/stop. { note } comes instead when there is nothing to show.
    {
      match: (pathname) => pathname === '/api/chat/hive',
      handle: async ({ server, req, res, method }) => {
        if (method === 'GET') { server.sendJson(res, { on: hiveToolsOn() }); return true; }
        if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
        let turn = beginTurn(null);
        try {
          const body = await server.parseBody(req, 1024 * 1024) as { action?: unknown; history?: unknown; choices?: unknown; ask?: unknown; turn?: unknown } | null;
          if (body?.action !== 'suggest' && body?.action !== 'vote') { server.sendJson(res, { error: 'action must be suggest or vote.' }, 400); return true; }
          if (!hiveToolsOn()) { server.sendJson(res, { note: 'The hive tools are switched off (NEUROCLAW_HIVE_TOOLS=off).' }); return true; }
          const asked = typeof body.ask === 'string' ? parseVote(hideTyped(body.ask)) : null;
          const choices = asked?.choices ?? cleanChoices(body.choices).map(hideTyped);
          if (body.action === 'vote' && (choices.length < 2 || choices.length > MAX_CHOICES)) {
            server.sendJson(res, { error: `A vote takes 2 to ${MAX_CHOICES} different choices, like: /vote Which is best: tea | coffee` }, 400);
            return true;
          }
          const model = openModelLoop();
          if (!model) { server.sendJson(res, { note: 'The hive needs Kimi, and it is off or not ready yet (Settings > General > AI model).' }); return true; }
          const history = (Array.isArray(body.history) ? body.history as Array<{ role?: unknown; content?: unknown } | null> : [])
            .filter((h): h is { role: string; content: string } => typeof h?.role === 'string' && typeof h.content === 'string')
            .slice(-8).map(h => ({ role: (h.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant', content: hideLine(h.role, plainText(h.content)).slice(0, 1000) }));
          turn = beginTurn(body.turn);
          const found = await turn.run(() => runForPerson(async () => (body.action === 'suggest'
            ? { suggestions: await hiveSuggest(model, history) }
            : hiveVote(model, history, choices, asked?.question))));
          server.sendJson(res, found);
        } catch (err) {
          if (turn.stopped) server.sendJson(res, { stopped: true }); else server.sendError(res, err);
        } finally { turn.end(); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
