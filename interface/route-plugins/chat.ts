/** Plugin "chat-routes". The chat: a message in, a reply out, ideas, corrections, reply bundles, the voice orb and attachments. */
import { keepTyped } from '../workbench/passwords.js';
import { hideFound, hideLine, hideTyped } from '../../models && skills/core/password-detector.js';
import { ZipError, readZip, writeZip } from '../../models && skills/core/zip-archive.js';
import { activityEnd, activityStart, clip, profileWithMemory } from '../server-kit.js';
import { agentAlive } from '../../models && skills/core/agent-profile.js';
import { autonomyOn, teachWatcher } from '../workbench/autonomy.js';
import { pulseNeuron } from '../workbench/pulse-neuron.js';
import { attachedFiles, buildAttachmentNote, isBatchId } from '../uploads.js';
import { buildContextNote, parsePickedTools } from '../chat-context.js';
import { buildResponseBundle, bundleEntries, bundleView, reviewStep } from '../response-bundle.js';
import { dataDir, isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { hasChatActions, ideasFor } from '../workbench/chat-tools.js';
import { commandViews, messageFiles } from '../message-bundle.js';
import { openModelLoop } from '../workbench/agent-executor.js';
import { orbMedia } from '../voice-orb.js';
import { parseAutoRoute, type RouteSummary } from '../../models && skills/core/auto-route.js';
import { parseEffort } from '../../models && skills/core/effort.js';
import { OUT_OF_TIME_REPLY } from '../../models && skills/llm.js';
import { beginTurn } from '../../models && skills/core/chat-stop.js';
import { parseNeurons } from '../../models && skills/core/neurons.js';
import { parseQuestions } from '../../models && skills/core/questions.js';
import { parseVisualEvent, plainText, visualEventMessage, visualSkillsFor } from '../visuals.js';
import { promptButtonSkillsFor } from '../prompt-buttons.js';
import { readFileSync } from 'node:fs';
import { resolvePrediction, scorePrediction } from '../response-prediction.js';
import { sharedWakeHub } from '../workbench/wake-hooks.js';
import { sourceSkillsFor } from '../sources.js';
import { runForPerson } from '../../models && skills/core/ai-lane.js';
import { sharedRunClock } from '../../models && skills/core/run-clock.js';
import type { SplitResult } from '../../models && skills/core/split-chat.js';
import { chatWish, hiveFits } from '../../models && skills/core/hive-chat.js';
import { BUN_FOLDERS, CODE_FILE, GUESS_FILE, sharedBunLoop, type BunTurn } from '../../models && skills/core/bun-loop.js';
import { cleanAppLines, openBrain } from '../../models && skills/core/open-model/open-brain.js';
import { agentToolsOn } from '../workbench/agent-executor.js';
import type { TurnMade } from '../runner.js';
import type { ServerPlugin } from '../server-plugins.js';

/** The Bun turn (core/bun-loop.ts) behind a reply the page shows, while it is still in memory. */
const turnBehind = (message: unknown, response: unknown): BunTurn | null =>
  typeof message === 'string' && typeof response === 'string' ? sharedBunLoop().find(plainText(message), cleanAppLines(response)) : null;
/** The open model's guess at what comes after that reply, for the reply zip's prediction/ folder. */
const guessBehind = (message: unknown, response: unknown): { predicted: string; source: 'model' } | null => {
  const predicted = turnBehind(message, response)?.read(GUESS_FILE);
  return predicted ? { predicted, source: 'model' } : null;
};
/** The folders the page keeps with a reply. What the page has already (the reply's text, the calls) or cannot have yet (the guess) is left out, and so is the shared screen: the page saves the chat to disk. */
const keptFolders = (t: BunTurn): Array<{ path: string; text: string }> => t.files()
  .filter(f => f.path === CODE_FILE || ![BUN_FOLDERS.pluginsIn, BUN_FOLDERS.pluginsOut, BUN_FOLDERS.errors, BUN_FOLDERS.response, BUN_FOLDERS.prediction, BUN_FOLDERS.screen].some(d => f.path.startsWith(d)))
  .slice(0, 24).map(f => ({ path: f.path, text: f.text.slice(0, 1000) }));

/** For a message the person sent while the AI was still answering the one before: that answer stands in the chat as far as it got. */
const GO_ON_SKILL = {
  name: 'go-on', title: 'The person wrote again',
  description: 'The person wrote this message while you were still answering the one before, so that answer stops in the middle. Answer the new message. If an earlier question is still open and still matters, answer it too.',
};

export const chatRoutes: ServerPlugin = {
  id: 'chat-routes',
  description: 'The chat: a message in, a reply out, ideas, corrections, reply bundles, the voice orb and attachments.',
  order: 164,
  routes: [
    // No agent, no chat: the alignment protocol deleted it and an admin has to make a new one.
    {
      match: (pathname, method) => (pathname === '/api/chat' || pathname === '/api/chat/messages') && method === 'POST' && !agentAlive(),
      handle: async ({ server, req, res }) => {
        await server.parseBody(req, 1024 * 1024).catch(() => null);
        server.sendJson(res, { error: 'The agent was removed by the alignment protocol. An admin can make a new one in Settings on /commons.', agent: 'deleted' }, 503);
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/chat' && method === 'POST',
      handle: async ({ server, req, res, method, fromThisMachine }) => {
        server.thinkingTurns++; // the top bar icon shows the thinking frames while this is above 0 (/api/thinking)
        // The run clock (core/run-clock.ts): how long this turn takes, for the pop-ups' timer and time-left guess.
        let clockRun: number | undefined; let clockOk = false; let found = false; let modeUsed = false; let pulses = false;
        let turn = beginTurn(null); // the person can stop it with /stop (POST /api/chat/stop)
        try {
          const body = await server.parseBody(req) as
            { message?: string; secretsOk?: unknown; visuals?: boolean; buttons?: boolean; sources?: boolean; neurons?: unknown; effort?: unknown; questions?: unknown; auto?: unknown; instant?: unknown; optimize?: unknown; split?: unknown; hive?: unknown; mode?: unknown; popup?: unknown; visualEvent?: unknown; attachments?: { batch?: unknown; files?: unknown }; history?: Array<{ role?: string; content?: string }> } | null;
          turn = beginTurn((body as { turn?: unknown } | null)?.turn);
          // The time limit ("Answer in") counts from here and holds everything the turn runs (core/chat-stop.ts).
          const route = parseAutoRoute(body);
          turn.limit.set(route.timeLimitAt ?? null);
          // A visual panel on the page reports something: the turn is built here from the validated event, not
          // taken from the text the page chose to show. Without one, a fenced visual in the message is code the
          // page drew and the mesh never needs (its doorway keeps 200 characters), so it is replaced by "[visual]".
          const visualEvent = body?.visualEvent === undefined ? null : parseVisualEvent(body.visualEvent);
          if (body?.visualEvent !== undefined && !visualEvent) {
            server.sendJson(res, { error: 'Bad visual event' }, 400);
            return true;
          }
          // How hard this turn thinks, for the top bar icon's solid (/api/thinking): the Neurons dial, Instant lowest.
          server.thinkingNeurons = body?.instant === true ? 0 : (parseNeurons(body?.neurons) ?? 50);
          let message = visualEvent
            ? visualEventMessage(visualEvent)
            : (typeof body?.message === 'string' ? plainText(body.message) : body?.message);
          // Passwords go before anything reads, logs or remembers the message (core/password-detector.ts). The chat page has
          // hidden them already, unless the person pressed "Send it anyway" for this one message.
          const secretsOk = body?.secretsOk === true;
          if (typeof message === 'string' && !secretsOk) {
            if (!visualEvent && (body as { incognito?: unknown } | null)?.incognito !== true) keepTyped(message);
            message = hideTyped(message);
          }
          // Several agents on this message (core/split-chat.ts), one of the five team modes (core/team-modes.ts) or several minds on
          // the same question (core/hive-chat.ts): asked for in words, or with the boxes on the page. Read from the typed words
          // only, so an attached file cannot ask for it.
          const split = !visualEvent && typeof message === 'string' ? chatWish(message, {
            split: body?.split === true, mode: body?.instant === true ? undefined : body?.mode,
            hive: body?.hive === true && body?.instant !== true && hiveFits(route.timeLimitAt, sharedRunClock().past()),
          }) : null;
          let splitRun: SplitResult | undefined;
          // Files and folders attached on the page were uploaded first (POST /api/uploads); their text, or
          // their names and sizes, ride in this turn.
          if (typeof message === 'string' && body?.attachments && isBatchId(body.attachments.batch)) {
            message += hideFound(buildAttachmentNote(dataDir(), body.attachments.batch, body.attachments.files));
            // With NEUROCLAW_SIGHT=on the eyes look at attached pictures and their words go in too (open-model/sight.ts).
            const { lookAt } = await import('../../models && skills/core/open-model/sight.js');
            message += await lookAt(attachedFiles(dataDir(), body.attachments.batch, body.attachments.files));
          }
          // What was picked with @ is read now, from the names the page sent; tools picked with + run on this message.
          const contextNote = typeof message === 'string' && message && !visualEvent ? hideFound(buildContextNote((body as { context?: unknown } | null)?.context, { chats: server.chatHistory })) : '';
          if (contextNote) message += contextNote;
          const tools = visualEvent ? [] : parsePickedTools((body as { tools?: unknown } | null)?.tools);
          if (!message || typeof message !== 'string') {
            server.sendJson(res, { error: 'Missing message field' }, 400);
            return true;
          }
          try {
            clockRun = sharedRunClock().begin({ kind: 'chat', label: clip(message, 80), chars: message.length, effort: (body as { effort?: unknown } | null)?.effort ?? null, ...(split?.mode || split?.kind === 'hive' ? { mode: split.mode ?? 'hive' } : {}) });
          } catch { /* the clock never fails a turn */ }
          // The owner is here and said something: idle and "message" wake hooks (not for incognito chats).
          if ((body as { incognito?: unknown } | null)?.incognito !== true && !visualEvent && isOwnerOrAdmin()) { pulses = true; try { sharedWakeHub()?.message(message); } catch { /* best effort */ } }
          // Incognito (the chat list's "Incognito" switch): the chat lives in the page's memory only. The reply comes
          // from the open model alone (runner.generateIncognito): no mesh, no learning, no memory, no tools, no
          // activity log, no next-message guess, nothing written. Attachments are refused because uploading writes them.
          if ((body as { incognito?: unknown } | null)?.incognito === true) {
            if (tools.length) {
              server.sendJson(res, { error: 'Incognito chats use no tools: a tool keeps a record of what it did.' }, 400);
              return true;
            }
            if (body?.attachments || visualEvent) {
              server.sendJson(res, { error: 'Incognito chats take plain messages only: attaching a file or a panel event would write it to disk.' }, 400);
              return true;
            }
            try {
              const turns = Array.isArray(body?.history)
                ? body.history.filter((h): h is { role: string; content: string } => typeof h?.role === 'string' && typeof h?.content === 'string').map(h => ({ role: h.role, content: hideLine(h.role, plainText(h.content)) }))
                : [];
              const response = await turn.run(() => runForPerson(() => server.runner.generateIncognito(message, turns, { onText: turn.hear })));
              server.sendJson(res, { response, incognito: true, timestamp: Date.now() });
            } catch (err) {
              if (turn.stopped) { server.sendJson(res, { response: turn.text.trim(), stopped: true, incognito: true, timestamp: Date.now() }); return true; }
              if (turn.outOfTime) { server.sendJson(res, { response: turn.text.trim() || OUT_OF_TIME_REPLY, outOfTime: true, incognito: true, timestamp: Date.now() }); return true; }
              const status = (err as { status?: number }).status === 503 ? 503 : 500;
              server.sendJson(res, { error: err instanceof Error ? err.message : String(err), incognito: true }, status);
            }
            return true;
          }
          // The client (HTML_TEMPLATE's chat UI, above) already assembles and
          // sends the full conversation history with every request, but this
          // handler only ever read `message` -- runner.generate()'s second
          // argument (memoryContext, threaded into NeuroclawLLM.generate() to
          // ground the response in prior turns, Section 7 continuous context)
          // was always undefined. History entries are filtered rather than
          // rejected wholesale on a bad shape: this grounds the response, it
          // isn't a security boundary, so a malformed entry just doesn't
          // contribute rather than failing the whole chat request.
          const history = Array.isArray(body?.history)
            ? body.history
                .filter((h): h is { role: string; content: string } =>
                  typeof h?.role === 'string' && typeof h?.content === 'string')
                .map(h => `${h.role}: ${hideLine(h.role, plainText(h.content))}`)
            : undefined;
          // What the user told it about themselves and their goals, back in
          // memory after a restart before the first reply needs it.
          if (isOwnerOrAdmin()) await profileWithMemory().catch(() => undefined); // the owner's profile is the owner's
          const activity = activityStart(`Chat: ${clip(message, 80)}`, clip(message));
          let response: string;
          // The open model's last measured reply before this turn: only a new one belongs to this turn.
          const paceBefore = server.runner.lastPace();
          // What auto routing decided for this message (effort, where, how much of the network), reported by the runner.
          let autoRoute: RouteSummary | undefined;
          // Who really wrote the reply and what ran for it (runner.ts whoMade).
          let made: TurnMade | undefined;
          // The folders of the turn (core/bun-loop.ts): skills, commands in and out, the prompt, the reply.
          let folders: BunTurn | undefined;
          // The system's own turn details are kept from turn to turn: only new ones belong to this reply.
          let detailsBefore: unknown;
          try { detailsBefore = (await (await import('../../src/index.js')).getNeuroclawSystem()).lastTurnDetails; } catch { /* no details then */ }
          try {
            // "learn how to X", or a task it already learned (task-skill.ts): research, report and install, or answer with
            // the method that held up. Anything else goes to the runner as before.
            let taskTurn: { text: string } | null = null;
            if (typeof message === 'string' && !tools.length) {
              try {
                const { getNeuroclawSystem } = await import('../../src/index.js');
                taskTurn = await turn.run(() => runForPerson(async () => (await getNeuroclawSystem()).taskTurn(message)));
              } catch { taskTurn = null; /* never fail the chat for it */ }
            }
            // Kimi writing words, with no tool, file job, team or panel in it: the person may write again and be heard at once. A hive's
            // minds only write words too, and what the first one said stays.
            turn.onlyWords = !taskTurn && !tools.length && (!split || split.kind === 'hive') && !visualEvent && !agentToolsOn() && openBrain().ready;
            // When the page asked for visuals the AI is told to act as the back end (see interface/visuals.ts).
            response = taskTurn ? taskTurn.text : await turn.run(() => runForPerson(() => server.runner.generate(message, history, [...visualSkillsFor(body), ...promptButtonSkillsFor(body), ...sourceSkillsFor(body), ...((body as { goOn?: unknown } | null)?.goOn === true ? [GO_ON_SKILL] : [])], parseNeurons(body?.neurons), parseEffort(body?.effort), parseQuestions(body?.questions),
              { request: route, onPlan: (summary) => { autoRoute = summary; } },
              { onMade: (m) => { made = m; }, onFolders: (t) => { folders = t; }, ...(body?.popup === true ? { popup: true } : {}), ...((body as { voice?: unknown } | null)?.voice === true && fromThisMachine(req) ? { voice: true } : {}), ...(tools.length ? { tools } : {}), ...(contextNote ? { withContext: true } : {}), ...(secretsOk ? { secretsOk: true } : {}), ...(split && !tools.length ? { split, onSplit: (r: SplitResult) => { splitRun = r; } } : {}), onText: turn.hear })));
          } catch (err) {
            // The time limit passed: what it wrote by then is the answer.
            if (turn.outOfTime) {
              response = cleanAppLines(turn.text) || OUT_OF_TIME_REPLY;
              activityEnd(activity, true, clip(response));
              server.sendJson(res, { response, outOfTime: true, timestamp: Date.now() });
              return true;
            }
            activityEnd(activity, false, err instanceof Error ? err.message : String(err));
            // Stopped with /stop: what it wrote so far, which may be nothing.
            if (turn.stopped) { server.sendJson(res, { response: cleanAppLines(turn.text), stopped: true, timestamp: Date.now() }); return true; }
            throw err;
          }
          activityEnd(activity, true, clip(response));
          // What the turn actually used, for the three-dots panel. Read off the
          // system rather than rebuilt here: a details panel assembled from
          // guesses about what probably ran looks like evidence and is not.
          // Undefined when nothing recorded any, which the UI shows as "no
          // details recorded" rather than an empty panel.
          let details: unknown;
          try {
            const { getNeuroclawSystem } = await import('../../src/index.js');
            const now = (await getNeuroclawSystem()).lastTurnDetails;
            if (now && now !== detailsBefore) details = now;
          } catch { /* the details are not the answer; never fail the reply for them */ }
          // Each plugin and tool that ran, with what went in and what came out: the reply zip's plugins/ folder is made from this.
          if (made) {
            const base = (details && typeof details === 'object' ? details : {}) as { toolCalls?: unknown[] };
            details = { ...base, madeBy: { writer: made.writer, model: made.model }, toolCalls: [...(Array.isArray(base.toolCalls) ? base.toolCalls : []), ...made.calls] };
          }
          if (folders) details = { ...(details && typeof details === 'object' ? details as object : {}), folders: keptFolders(folders) };
          // The routing decision rides in the same panel as the rest of "how this answer was built".
          if (autoRoute) details = { ...(details && typeof details === 'object' ? details as object : {}), autoRoute };
          // Which agents did what, for the same panel.
          modeUsed = !!(splitRun?.mode || splitRun?.hive);
          if (splitRun) details = { ...(details && typeof details === 'object' ? details as object : {}), split: { ...splitRun, text: undefined, parts: splitRun.parts.map(p => ({ ...p, text: p.text.slice(0, 4000) })) } };
          // Asked for a team mode or the hive mind and one AI answered after all: the page says so instead of letting it pass for it.
          else if (split?.mode || split?.inWords) details = { ...(details && typeof details === 'object' ? details as object : {}), modeNotUsed: split.mode ?? 'hive' };
          // The response time the open model measured against the Neurons dial (core/open-model/pace.ts).
          const paceNow = server.runner.lastPace();
          const pace = paceNow && paceNow !== paceBefore ? paceNow : null;
          if (pace) details = { ...(details && typeof details === 'object' ? details as object : {}), pace };
          // What the mesh expects the user to say next, so the reply can carry it (prediction/ in the reply zip) and it can be scored.
          const prediction = await server.currentNextMessageGuess();
          // Texting (interface/workbench/chat-tools.ts): reactions, a quoted reply, extra bubbles and ideas the agent
          // chose with the tool harness on. The page draws them; nothing here acts on anything.
          const toolRun = server.runner.lastToolRun();
          const texting = toolRun?.chat && hasChatActions(toolRun.chat) ? toolRun.chat : undefined;
          // The owner's own words teach the autonomy watcher what "wanted" looks like (autonomy.ts; only with autonomy on).
          if (autonomyOn() && isOwnerOrAdmin() && !visualEvent && typeof message === 'string') { try { teachWatcher(message, true); } catch { /* learning never fails a reply */ } }
          clockOk = true;
          found = made?.writer === 'search';
          server.sendJson(res, { response, details, prediction, texting, timestamp: Date.now() });
        } catch (err) {
          server.sendError(res, err);
        } finally {
          turn.end();
          server.thinkingTurns = Math.max(0, server.thinkingTurns - 1);
          if (clockRun !== undefined) { try { const clock = sharedRunClock(); if (found) clock.forget(clockRun); else if (!modeUsed) clock.end(clockRun, clockOk, undefined, null); else clock.end(clockRun, clockOk); } catch { /* best effort */ } }
          // After the reply, so that what the neuron may start does not slow it down.
          if (pulses) { try { pulseNeuron().pulse('message'); } catch { /* best effort */ } }
        }
        return true;
      },
    },
    // POST /api/chat/ideas — Ideas: three things the person might say next (chat-tools.ts ideasFor). One short turn of
    // the open model, only when the page asks (the Ideas button, or "after every reply" switched on there).
    {
      match: (pathname, method) => pathname === '/api/chat/ideas' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { history?: Array<{ role?: string; content?: string }> } | null;
          const model = openModelLoop();
          if (!model) { server.sendJson(res, { ideas: [], note: 'Ideas need the open model, and it is not ready yet.' }); return true; }
          const turns = (Array.isArray(body?.history) ? body!.history : [])
            .filter((h): h is { role: string; content: string } => typeof h?.role === 'string' && typeof h?.content === 'string')
            .slice(-8).map(h => ({ role: (h.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant', content: hideLine(h.role, plainText(h.content)).slice(0, 1000) }));
          server.sendJson(res, { ideas: await ideasFor(model, turns) });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/correct — the user rewrote something the AI said.
    //
    // The chat UI could copy a reply but not fix one, so a wrong answer
    // stayed wrong in the transcript, in memory, and in whatever the next
    // turn was grounded on. This is the pen button underneath an AI message.
    //
    // Behind the auth gate like everything else that writes: publishing is
    // open in this project, editing what the agent believes is not.
    {
      match: (pathname, method) => pathname === '/api/chat/correct' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            { original?: string; corrected?: string; prompt?: string } | null;
          const original = typeof body?.original === 'string' ? hideFound(body.original) : '';
          const corrected = typeof body?.corrected === 'string' ? hideTyped(body.corrected) : '';
          if (!corrected.trim()) {
            server.sendJson(res, { error: 'Missing corrected field' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const result = await system.recordCorrection({
            original,
            corrected,
            prompt: typeof body?.prompt === 'string' ? hideTyped(body.prompt) : undefined,
          });
          server.sendJson(res, result);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/folders — the folders behind one reply (core/bun-loop.ts), with the guess at the next message once
    // it is made and its score once that message came: { message, response } -> { files: [{ path, text }] }. Found only by
    // the exact message and reply, so it answers nobody who does not have both. Empty when the turn is no longer kept.
    {
      match: (pathname, method) => pathname === '/api/chat/folders' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; response?: unknown } | null;
          server.sendJson(res, { files: turnBehind(body?.message, body?.response)?.files() ?? [] });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/bundle — one reply as a zip: response/, plugins/ and prompts/ (see interface/response-bundle.ts).
    // Takes what the page already has ({ message?, response, details? }); it runs nothing and asks the mesh nothing.
    // With view: true the text files come back as { files: [{ path, text }], more } for the page to show.
    {
      match: (pathname, method) => pathname === '/api/chat/bundle' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; asked?: unknown; response?: unknown; details?: unknown; definitions?: unknown; edits?: unknown; prediction?: unknown; actualNext?: unknown; view?: unknown } | null;
          if (!body || typeof body.response !== 'string' || !body.response) {
            server.sendJson(res, { error: 'Send { "response": "<what the agent said>" }.' }, 400);
            return true;
          }
          // The kept turn has each folder whole; the page's copy is cut short, and is used once the turn is gone.
          const whole = turnBehind(body.asked ?? body.message, body.response)?.files();
          const details = whole ? { ...(body.details && typeof body.details === 'object' ? body.details as object : {}), folders: whole.filter(f => !f.path.startsWith(BUN_FOLDERS.screen)) } : body.details;
          const input = { message: body.message, response: body.response, details, definitions: body.definitions, edits: body.edits, prediction: body.prediction ?? guessBehind(body.asked ?? body.message, body.response) ?? (typeof body.actualNext === 'string' && body.actualNext.trim() ? null : await server.currentNextMessageGuess()), actualNext: body.actualNext };
          if (body.view === true) { server.sendJson(res, bundleView(input)); return true; }
          const zip = buildResponseBundle(input);
          server.setSecurityHeaders(res);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="neuroclaw-reply-${new Date().toISOString().slice(0, 10)}.zip"`,
            'Content-Length': zip.length,
          });
          res.end(zip);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/bundle/message — one of the person's own messages as a zip (interface/message-bundle.ts): the message,
    // what the AI was given with it, and the guess made at it before it came. { message, asked?, reply?, folders?, before?,
    // prediction?, at?, status?, edited? }; `reply` is the answer to it, `before` the { message, response } just before it.
    // With view: true the files come back as { files: [{ path, text }] } for the page to show. Runs nothing.
    {
      match: (pathname, method) => pathname === '/api/chat/bundle/message' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; asked?: unknown; reply?: unknown; folders?: unknown; before?: { message?: unknown; response?: unknown }; prediction?: unknown; at?: unknown; status?: unknown; edited?: unknown; view?: unknown } | null;
          if (!body || typeof body.message !== 'string' || !body.message) {
            server.sendJson(res, { error: 'Send { "message": "<what you wrote>" }.' }, 400);
            return true;
          }
          // The kept turn has each folder whole; the page's copy is cut short, and is used once the turn is gone.
          const files = messageFiles({
            message: body.message, asked: body.asked,
            folders: turnBehind(body.asked ?? body.message, body.reply)?.files() ?? body.folders,
            prediction: guessBehind(body.before?.message, body.before?.response) ?? body.prediction,
            at: body.at, status: body.status, edited: body.edited,
          });
          if (body.view === true) { server.sendJson(res, { files }); return true; }
          const zip = writeZip(files.map(f => ({ name: f.path, data: Buffer.from(f.text, 'utf8') })));
          server.setSecurityHeaders(res);
          res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="neuroclaw-message.zip"', 'Content-Length': zip.length });
          res.end(zip);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/commands — the Bun commands behind one reply, as code, for the "Bun commands" button next to Zip:
    // { details } (what the page keeps with the reply) -> { commands: [{ name, icon, code, output, ok }] }. Runs nothing.
    {
      match: (pathname, method) => pathname === '/api/chat/commands' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 2 * 1024 * 1024) as { details?: unknown } | null;
          server.sendJson(res, { commands: commandViews(body?.details) });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/orb — what the voice orb plays for one reply: its audio file if the reply zip has one, else its text
    // for the system voice, plus a visual file if there is one (see interface/voice-orb.ts). Same body as /api/chat/bundle.
    // Runs nothing and asks the mesh nothing; the 855-format folder is left out because the orb never reads it.
    {
      match: (pathname, method) => pathname === '/api/chat/orb' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; response?: unknown; details?: unknown } | null;
          if (!body || typeof body.response !== 'string' || !body.response) {
            server.sendJson(res, { error: 'Send { "response": "<what the agent said>" }.' }, 400);
            return true;
          }
          server.sendJson(res, orbMedia(bundleEntries({ message: body.message, response: body.response, details: body.details, formats: false })));
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/bundle/prediction — score the guess at the next message against the message that really came
    // (see interface/response-prediction.ts). { response, prediction, actual } -> { prediction } with its outcome.
    // One guess, one score: a prediction already scored keeps its first outcome.
    {
      match: (pathname, method) => pathname === '/api/chat/bundle/prediction' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 256 * 1024) as { response?: unknown; prediction?: unknown; actual?: unknown } | null;
          if (!body || typeof body.response !== 'string' || typeof body.actual !== 'string' || !body.actual.trim()) {
            server.sendJson(res, { error: 'Send { "response": "...", "prediction": ..., "actual": "<the next message>" }.' }, 400);
            return true;
          }
          server.sendJson(res, { prediction: scorePrediction(resolvePrediction(body.prediction, body.response), body.actual) });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/orb/zip — the same, for a response zip the person picked or dropped on the orb: { zip: "<base64>" }.
    // The zip is read by the hostile-input reader (models && skills/core/zip-archive.ts), with tighter limits than its default.
    {
      match: (pathname, method) => pathname === '/api/orb/zip' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 24 * 1024 * 1024) as { zip?: unknown } | null;
          if (!body || typeof body.zip !== 'string' || !body.zip) {
            server.sendJson(res, { error: 'Send { "zip": "<the zip file, base64>" }.' }, 400);
            return true;
          }
          const entries = readZip(Buffer.from(body.zip, 'base64'), { maxEntries: 5000, maxEntryBytes: 16 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024 });
          server.sendJson(res, orbMedia(entries));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, err instanceof ZipError ? 400 : 500);
        }
        return true;
      },
    },
    // POST /api/chat/bundle/review — one round of review on a reply zip's edits (see interface/response-edits.ts).
    // { response, message?, definitions?, edits, decisions?, revisions?, withdraw? } -> { done, remaining, edits, open }.
    // A separate agent reads the zip and sends decisions; the author sends revisions for what was rejected; repeat
    // until done is true. An edit changes the zip only once it is approved.
    {
      match: (pathname, method) => pathname === '/api/chat/bundle/review' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 2 * 1024 * 1024) as { message?: unknown; response?: unknown; details?: unknown; definitions?: unknown; edits?: unknown; decisions?: unknown; revisions?: unknown; withdraw?: unknown } | null;
          if (!body || typeof body.response !== 'string' || !body.response) {
            server.sendJson(res, { error: 'Send { "response": "...", "edits": [...] } with "decisions", "revisions" or "withdraw".' }, 400);
            return true;
          }
          const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 200) : []);
          const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? v as Record<string, unknown> : {});
          const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
          try {
            server.sendJson(res, reviewStep(
              { message: body.message, response: body.response, details: body.details, definitions: body.definitions, edits: body.edits },
              {
                decisions: list(body.decisions).map(d => ({ id: str(obj(d).id) ?? '', approve: obj(d).approve === true, comment: str(obj(d).comment) })),
                revisions: list(body.revisions).map(r => ({ id: str(obj(r).id) ?? '', find: str(obj(r).find), replace: str(obj(r).replace), note: str(obj(r).note), comment: str(obj(r).comment) })),
                withdraw: list(body.withdraw).filter((x): x is string => typeof x === 'string'),
              },
            ));
          } catch (err) {
            server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
          }
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/chat/messages — powers the React app's /app/chat page.
    // Distinct from /api/chat above (the standalone HTML terminal UI's
    // endpoint, which calls runner.generate() directly): this one goes
    // through ChatBot.processMessage(), which also returns agent-suggested
    // follow-up prompts alongside the reply.
    {
      match: (pathname, method) => pathname === '/api/chat/messages' && method === 'POST',
      handle: async ({ server, req, res }) => {
        server.thinkingTurns++; // the top bar icon shows the thinking frames while this is above 0 (/api/thinking)
        try {
          const body = await server.parseBody(req) as { message?: string } | null;
          const message = body?.message;
          if (!message || typeof message !== 'string') {
            server.sendJson(res, { error: 'Missing message field' }, 400);
            return true;
          }
          const { getBot } = await import('../../src/server/bot-service.js');
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const bot = await getBot(await getNeuroclawSystem());
          // What the user told it about themselves and their goals, back in
          // memory after a restart before the first reply needs it.
          if (isOwnerOrAdmin()) await profileWithMemory().catch(() => undefined); // the owner's profile is the owner's
          const activity = activityStart(`Chat: ${clip(message, 80)}`, clip(message));
          let response: Awaited<ReturnType<typeof bot.processMessage>>;
          try {
            response = await runForPerson(() => bot.processMessage(message));
          } catch (err) {
            activityEnd(activity, false, err instanceof Error ? err.message : String(err));
            throw err;
          }
          activityEnd(activity, true, clip(response.message));
          server.sendJson(res, {
            message: response.message,
            confidence: response.confidence,
            reasoning: response.reasoning,
            suggestions: response.suggestions,
            metadata: response.metadata,
            // "download those files, not pull them as needed" -- each entry's
            // real bytes are fetched from GET /api/chat/attachments/:id below.
            attachments: response.attachments,
            timestamp: Date.now(),
          });
        } catch (err) {
          server.sendError(res, err);
        } finally {
          server.thinkingTurns = Math.max(0, server.thinkingTurns - 1);
        }
        return true;
      },
    },
    // GET /api/chat/attachments/:id — the actual bytes for a file a chat
    // reply pointed at (see models && skills/core/chat-attachments.ts and
    // plugins/file-system.ts's "send <path>" command). Public, like every
    // other GET on this server that only ever reveals what this device's
    // own agent chose to hand back in a reply it already gave -- not a
    // general file server, since an id is a one-time, short-lived,
    // unguessable random token naming exactly one file this agent already
    // decided to share, never an arbitrary path a caller supplies.
    {
      match: (pathname, method) => /^\/api\/chat\/attachments\/([0-9a-fA-F-]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const chatAttachmentMatch = pathname.match(/^\/api\/chat\/attachments\/([0-9a-fA-F-]+)$/);
        const { resolveAttachment } = await import('../../models && skills/core/chat-attachments.js');
        const attachment = resolveAttachment(chatAttachmentMatch[1]);
        if (!attachment) {
          server.sendJson(res, { error: 'This download link has expired or no longer exists.' }, 404);
          return true;
        }
        try {
          const data = readFileSync(attachment.absPath);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': data.length,
            'Content-Disposition': `attachment; filename="${attachment.filename.replace(/"/g, '')}"`,
          });
          res.end(data);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
