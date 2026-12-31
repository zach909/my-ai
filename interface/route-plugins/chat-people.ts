/** Plugin "chat-people-routes". A chat with several people: /go, the one thing that makes an AI in it write. */
import { runForPerson } from '../../models && skills/core/ai-lane.js';
import { agentAlive } from '../../models && skills/core/agent-profile.js';
import { openBrain, cleanAppLines, personTimeLeft } from '../../models && skills/core/open-model/open-brain.js';
import { parseTimeLimit } from '../../models && skills/core/open-model/pace.js';
import { beginTurn, isTurnId, stopTurn } from '../../models && skills/core/chat-stop.js';
import { cleanLines, cleanPeople, goReply, goTurns, type ChatPerson } from '../../models && skills/core/people-chat.js';
import { sharedRunClock } from '../../models && skills/core/run-clock.js';
import { dataDir } from '../../models && skills/core/user-context.js';
import { buildAttachmentNote, isBatchId } from '../uploads.js';
import { buildContextNote } from '../chat-context.js';
import { plainText } from '../visuals.js';
import type { ServerPlugin } from '../server-plugins.js';

export const chatPeopleRoutes: ServerPlugin = {
  id: 'chat-people-routes',
  description: 'A chat with several people in it: /go makes one of its AIs write the next message. /stop ends any chat reply.',
  order: 163,
  routes: [
    // POST /api/chat/go { people, as, lines: [{ id, name, text, attachments? }], timeLimitMs?, turn? } -> { response, model }
    // The open model alone answers, as in an incognito chat: the lines may be made up, so nothing here reaches the
    // mesh, the memory, a tool or a log. Nothing is saved either; the page keeps the chat (PUT /api/chats/:id).
    {
      match: (pathname, method) => pathname === '/api/chat/go' && method === 'POST',
      handle: async ({ server, req, res }) => {
        let clock: number | undefined;
        let ok = false;
        let turn = beginTurn(null);
        let speaker: ChatPerson | null = null;
        server.thinkingTurns++;
        try {
          const body = await server.parseBody(req, 20 * 1024 * 1024) as { people?: unknown; as?: unknown; lines?: unknown; timeLimitMs?: unknown; turn?: unknown } | null;
          turn = beginTurn(body?.turn);
          const limit = parseTimeLimit(body?.timeLimitMs);
          if (limit !== null) turn.limit.set(Date.now() + limit); // counted from when it was sent
          if (!agentAlive()) { server.sendJson(res, { error: 'The agent was removed by the alignment protocol. An admin can make a new one in Settings on /commons.' }, 503); return true; }
          const state = cleanPeople(body?.people);
          const as = state?.people.find(p => p.id === body?.as);
          if (!state || !as || as.ai === 'none') { server.sendJson(res, { error: 'Say which AI in the chat should write.' }, 400); return true; }
          speaker = as;
          const brain = openBrain();
          if (!brain.ready) {
            const st = brain.getStatus();
            server.sendJson(res, { error: `/go needs the open model, and it is not ready (${st.state}${st.detail ? `: ${String(st.detail).slice(0, 120)}` : ''}).` }, 503);
            return true;
          }
          const withFiles = Array.isArray(body?.lines) ? body.lines.map((l: { text?: unknown; attachments?: { batch?: unknown; files?: unknown }; context?: unknown } | null) =>
            l && typeof l.text === 'string'
              ? { ...l, text: plainText(l.text) + (isBatchId(l.attachments?.batch) ? buildAttachmentNote(dataDir(), l.attachments?.batch, l.attachments?.files) : '') + buildContextNote(l.context, { chats: server.chatHistory }) }
              : l) : [];
          const turns = goTurns(state, as, cleanLines(withFiles));
          clock = sharedRunClock().begin({ kind: 'chat', label: `/go ${as.name}`, chars: turns.reduce((n, t) => n + t.content.length, 0), effort: null });
          const run = await turn.run(() => runForPerson(() => brain.chat(turns, {
            onText: turn.hear,
            maxTokens: 768,
            incognito: true, // Kimi's memory never hears it (brain-worker.ts)
            deadlineMs: turn.limit.at !== null ? 0 : personTimeLeft(),
          })));
          const response = goReply(cleanAppLines(run.text), as);
          if (!response) { server.sendJson(res, { error: `${as.name} wrote nothing. Type /go to try again.` }, 502); return true; }
          ok = true;
          server.sendJson(res, { response, model: brain.getStatus().model ?? null });
        } catch (err) {
          // Stopped with /stop: what it wrote so far, which may be nothing.
          if (turn.stopped) { server.sendJson(res, { response: speaker ? goReply(turn.text, speaker) : '', stopped: true, model: openBrain().getStatus().model ?? null }); return true; }
          if (turn.outOfTime) {
            const response = speaker ? goReply(cleanAppLines(turn.text), speaker) : '';
            ok = !!response;
            if (response) server.sendJson(res, { response, outOfTime: true, model: openBrain().getStatus().model ?? null });
            else server.sendJson(res, { error: 'The time limit passed before a word was written. Give it longer in "Answer in".', outOfTime: true }, 504);
            return true;
          }
          server.sendError(res, err);
        } finally {
          turn.end();
          server.thinkingTurns = Math.max(0, server.thinkingTurns - 1);
          if (clock !== undefined) sharedRunClock().end(clock, ok);
        }
        return true;
      },
    },
    // POST /api/chat/stop { turn } -> { stopped }: end the reply the page asked for with this turn id (core/chat-stop.ts),
    // from /api/chat/go or /api/chat. That request then answers with what was written so far.
    {
      match: (pathname, method) => pathname === '/api/chat/stop' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req, 4096).catch(() => null) as { turn?: unknown } | null;
        if (!isTurnId(body?.turn)) { server.sendJson(res, { error: 'Say which turn to stop.' }, 400); return true; }
        server.sendJson(res, { stopped: stopTurn(body.turn) });
        return true;
      },
    },
  ],
  start: () => undefined,
};
