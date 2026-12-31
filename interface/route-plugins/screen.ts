/** Plugin "screen-routes". The person's screen and devices shared live with the AI, and the switch for the AI's own mouse: the /screen page and what it calls. */
import type * as http from 'node:http';
import { aiHandsOn, setAiHands, sharedAiHands } from '../../models && skills/core/ai-hands.js';
import { sharedLiveScreen } from '../../models && skills/core/live-screen.js';
import { liveTurns, nothingToSay, PER_HOUR, sharedLiveStream } from '../../models && skills/core/live-stream.js';
import { beginTurn } from '../../models && skills/core/chat-stop.js';
import { runForPerson } from '../../models && skills/core/ai-lane.js';
import { openBrain } from '../../models && skills/core/open-model/open-brain.js';
import { sightOn } from '../../models && skills/core/open-model/sight.js';
import { isDevice, NeedsPage, sharedDevices, sharingAllowed } from '../../models && skills/core/shared-devices.js';
import { sharedAccessManager } from '../../models && skills/core/access-settings.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { SCREEN_PAGE } from '../screen-page.js';
import type { ServerPlugin } from '../server-plugins.js';

const MAX_FRAME = 8 * 1024 * 1024;
const OURS = ['/api/live-screen', '/api/live-stream', '/api/share', '/api/ai-mouse'];

function sendPicture(res: http.ServerResponse, mime: string, bytes: Buffer): void {
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(bytes);
}

/** Told on the page under a picture the eyes look at too (NEUROCLAW_SIGHT=on). They look when a message is sent, not before. */
const EYES = 'With each message the AI\'s eyes also look at this picture, and it gets words for what they see (some can be wrong).';
const live = () => {
  const s = sharedLiveScreen().status();
  return { enabled: sharingAllowed(), ...s, aiGets: s.pictureAt && sightOn() ? [s.aiGets, EYES].filter(Boolean).join('\n\n') : s.aiGets };
};
const devices = () => {
  const d = sharedDevices().status();
  if (d.camera.pictureAt && sightOn()) d.camera.aiGets = `${d.camera.aiGets} ${EYES}`;
  return { enabled: sharingAllowed(), devices: d, aiGets: sharedDevices().preview() };
};
const bytes = (v: unknown) => Buffer.from(String(v ?? ''), 'base64');

export const screenRoutes: ServerPlugin = {
  id: 'screen-routes',
  description: 'Your screen, microphone, camera and other devices shared live with the AI, and the AI\'s own mouse and keyboard.',
  order: 199,
  routes: [
    {
      match: (pathname, method) => pathname === '/screen' && method === 'GET',
      handle: async ({ server, res }) => { server.sendHtml(res, SCREEN_PAGE); return true; },
    },
    //   GET  /api/live-screen          what is shared and what the AI would be told (asking counts as watching)
    //   POST /api/live-screen/start | stop
    //   POST /api/live-screen/frame    { picture: base64 }  a frame from the app's window, where the engine may not look
    //   GET  /api/live-screen/picture  the newest picture
    //   GET  /api/share                each device: on or off, its level, what the AI would be told (asking counts as watching)
    //   POST /api/share/start          { device, page? }    409 with needsPage when only the page can capture it
    //   POST /api/share/stop           { device }, or nothing for all of them
    //   POST /api/share/hear           { pcm: base64, rate }          the page's microphone
    //   POST /api/share/see            { picture: base64, small: base64 }  the page's camera
    //   GET  /api/share/camera         the camera's newest picture
    //   GET  /api/live-stream          { events, last }    every change in what is shared, as it happens (?after=ID: only newer ones)
    //   POST /api/live-stream/answer   { after, history, turn }   the AI says something about the events after that one, or { quiet: true }
    //   GET  /api/ai-mouse             the AI's own mouse, keyboard and desktops
    //   POST /api/ai-mouse/switch      { on }    off also closes what it opened
    // Owner only, and only from this computer: this is the inside of somebody's screen, and their room.
    {
      match: (pathname) => OURS.some(p => pathname === p || pathname.startsWith(`${p}/`)),
      handle: async ({ server, req, res, pathname, method, fromThisMachine }) => {
        const send = (body: unknown, status = 200) => { server.sendJson(res, body, status); return true; };
        try {
          if (!isOwnerOrAdmin() || !fromThisMachine(req)) return send({ error: 'Only the owner, on this computer, can use this.' }, 403);
          const screen = sharedLiveScreen(), share = sharedDevices(), hands = sharedAiHands();
          if (method === 'GET') {
            if (pathname === '/api/live-screen') return send(live());
            if (pathname === '/api/share') return send(devices());
            if (pathname === '/api/live-stream') {
              const after = Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('after') ?? 0) || 0, stream = sharedLiveStream(), now = Date.now();
              return send({ enabled: sharingAllowed(), sharing: screen.sharing() || share.anyOn(), last: stream.last(), events: stream.after(after).map(e => ({ id: e.id, ago: now - e.at, text: e.text })) });
            }
            if (pathname === '/api/ai-mouse') return send(await hands.state());
            const picture = pathname === '/api/live-screen/picture' ? screen.latest() : pathname === '/api/share/camera' && share.picture() ? { mime: 'image/jpeg', bytes: share.picture()! } : null;
            if (picture) { sendPicture(res, picture.mime, picture.bytes); return true; }
          }
          if (method === 'POST') {
            const body = (await server.parseBody(req, MAX_FRAME) ?? {}) as Record<string, unknown>;
            if (pathname === '/api/ai-mouse/switch') {
              if (typeof body.on !== 'boolean') return send({ error: 'on must be true or false.' }, 400);
              if (!body.on) await hands.close();
              setAiHands(body.on);
              if (aiHandsOn() !== body.on) return send({ error: 'NEUROCLAW_AI_SECOND_MOUSE decides this, so the switch does nothing. Take it out to use the switch.' }, 409);
              return send(await hands.state());
            }
            if (pathname === '/api/live-screen/stop') { screen.stop(); return send(live()); }
            if (pathname === '/api/share/stop') {
              if (body.device === undefined) share.stopAll(); else if (isDevice(body.device)) share.stop(body.device); else return send({ error: 'There is no such device.' }, 400);
              return send(devices());
            }
            if (!sharingAllowed()) return send({ error: 'Sharing is turned off here (NEUROCLAW_SHARE=0).' }, 409);
            if (pathname === '/api/live-screen/start') { sharedAccessManager().require('user.observe'); screen.start(); return send(live()); }
            if (pathname === '/api/live-screen/frame') {
              if (!screen.sharing()) return send({ error: 'The screen is not being shared.' }, 409);
              screen.frame(bytes(body.picture));
              return send({ ok: true });
            }
            if (pathname === '/api/share/start') {
              if (!isDevice(body.device)) return send({ error: 'There is no such device.' }, 400);
              if (body.device === 'activity') sharedAccessManager().require('user.observe');
              try { await share.start(body.device, body.page === true ? 'page' : 'engine'); } catch (e) { if (e instanceof NeedsPage) return send({ error: e.message, needsPage: true }, 409); throw e; }
              return send(devices());
            }
            if (pathname === '/api/live-stream/answer') {
              const stream = sharedLiveStream(), last = stream.last(), events = stream.after(Number(body.after) || 0);
              if (!events.length || !(screen.sharing() || share.anyOn())) return send({ quiet: true, last });
              if (!openBrain().ready) return send({ error: 'Only Kimi can answer by itself, and it is not on. Choose it in Settings, General, AI model.' }, 503);
              if (!stream.mayAnswer()) return send({ error: `The AI already answered by itself ${PER_HOUR} times in the last hour.` }, 429);
              const history = (Array.isArray(body.history) ? body.history : []).filter((h): h is { role: string; content: string } => typeof h?.role === 'string' && typeof h?.content === 'string');
              // preview, not tell: the person's next message must still hear of these changes, also when nothing was said about them.
              const turns = liveTurns(events, [screen.preview(), share.preview()].filter(Boolean).join('\n\n'), history), turn = beginTurn(body.turn);
              server.thinkingTurns++;
              try {
                // incognito: what it saw and heard is learned from by nothing and written nowhere.
                const run = await turn.run(() => runForPerson(() => openBrain().chat(turns, { maxTokens: 200, incognito: true })));
                return send(nothingToSay(run.text) ? { quiet: true, last } : { response: run.text.trim(), about: events.slice(-3).map(e => e.text), last });
              } catch (e) {
                if (turn.stopped) return send({ quiet: true, stopped: true, last });
                throw e;
              } finally { turn.end(); server.thinkingTurns = Math.max(0, server.thinkingTurns - 1); }
            }
            if (pathname === '/api/share/hear') { share.hear(bytes(body.pcm), Number(body.rate)); return send({ ok: true }); }
            if (pathname === '/api/share/see') { share.see(bytes(body.picture), bytes(body.small)); return send({ ok: true }); }
          }
          return send({ error: 'There is nothing at that address.' }, 404);
        } catch (err) {
          return send({ error: err instanceof Error ? err.message : String(err) }, 400);
        }
      },
    },
  ],
  start: () => { sharedLiveStream(); }, // it listens from here on
  stop: () => { sharedLiveScreen().stop(); sharedDevices().stopAll(); void sharedAiHands().close(); },
};
