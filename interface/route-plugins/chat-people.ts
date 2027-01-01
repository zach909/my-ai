/** Plugin "chat-people-routes". A chat with several people: /go, the one thing that makes an AI in it write. */
import { hideFound, hideTyped } from '../../models && skills/core/password-detector.js';
import { runForPerson } from '../../models && skills/core/ai-lane.js';
import { agentAlive } from '../../models && skills/core/agent-profile.js';
import { openBrain, cleanAppLines, personTimeLeft } from '../../models && skills/core/open-model/open-brain.js';
import { parseTimeLimit } from '../../models && skills/core/open-model/pace.js';
import { beginTurn, hearNow, isTurnId, stopTurn, watchTurn } from '../../models && skills/core/chat-stop.js';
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
              ? { ...l, text: hideTyped(plainText(l.text)) + hideFound((isBatchId(l.attachments?.batch) ? buildAttachmentNote(dataDir(), l.attachments?.batch, l.attachments?.files) : '') + buildContextNote(l.context, { chats: server.chatHistory })) }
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
    // POST /api/chat/hear { turn } -> { heard }: the person wrote again. A reply that is only words ends here, so the new
    // message is read at once; { heard: false } means the AI is doing something that is not cut off, and it is read after that.
    {
      match: (pathname, method) => pathname === '/api/chat/hear' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req, 4096).catch(() => null) as { turn?: unknown } | null;
        if (!isTurnId(body?.turn)) { server.sendJson(res, { error: 'Say which turn.' }, 400); return true; }
        server.sendJson(res, { heard: hearNow(body.turn) });
        return true;
      },
    },
    // GET /api/chat/live?turn=ID: the words of a reply while they are written, as events { text } with all of it so far, then
    // { over: true }. The id is the page's own random one, so only who asked can watch. The reply itself still comes from
    // the request that asked for it.
    {
      match: (pathname, method) => pathname === '/api/chat/live' && method === 'GET',
      handle: async ({ server, req, res, url }) => {
        const id = url.searchParams.get('turn');
        if (!isTurnId(id)) { server.sendJson(res, { error: 'Say which turn.' }, 400); return true; }
        let latest = '', sent = '', timer: ReturnType<typeof setTimeout> | null = null, last = 0;
        const write = (e: unknown) => { try { res.write(`data: ${JSON.stringify(e)}\n\n`); } catch { /* the page went away */ } };
        // At most ten times a second, however fast the words come.
        const flush = () => { timer = null; last = Date.now(); const text = cleanAppLines(latest); if (text !== sent) { sent = text; write({ text }); } };
        let off: (() => void) | null = null;
        const done = () => { if (timer) clearTimeout(timer); clearInterval(ping); off?.(); off = null; };
        const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 15_000);
        off = watchTurn(id, (text, over) => {
          latest = text;
          if (over) { if (timer) clearTimeout(timer); flush(); write({ over: true }); done(); res.end(); return; }
          timer ??= setTimeout(flush, Math.max(0, last + 100 - Date.now()));
        });
        if (!off) { done(); server.sendJson(res, { error: 'Too many replies are being watched.' }, 503); return true; }
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write('retry: 2000\n\n');
        req.on('close', done);
        res.on('error', done);
        return true;
      },
    },
  ],
  start: () => undefined,
};
