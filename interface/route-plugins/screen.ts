/** Plugin "screen-routes". The person's screen and devices shared live with the AI, and the switch for the AI's own mouse: the /screen page and what it calls. */
import type * as http from 'node:http';
import { aiHandsOn, setAiHands, sharedAiHands } from '../../models && skills/core/ai-hands.js';
import { sharedLiveScreen } from '../../models && skills/core/live-screen.js';
import { isDevice, NeedsPage, sharedDevices, sharingAllowed } from '../../models && skills/core/shared-devices.js';
import { sharedAccessManager } from '../../models && skills/core/access-settings.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { SCREEN_PAGE } from '../screen-page.js';
import type { ServerPlugin } from '../server-plugins.js';

const MAX_FRAME = 8 * 1024 * 1024;
const OURS = ['/api/live-screen', '/api/share', '/api/ai-mouse'];

function sendPicture(res: http.ServerResponse, mime: string, bytes: Buffer): void {
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(bytes);
}

const live = () => ({ enabled: sharingAllowed(), ...sharedLiveScreen().status() });
const devices = () => ({ enabled: sharingAllowed(), devices: sharedDevices().status(), aiGets: sharedDevices().preview() });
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
              try { await share.start(body.device, body.page === true ? 'page' : 'engine'); } catch (e) { if (e instanceof NeedsPage) return send({ error: e.message, needsPage: true }, 409); throw e; }
              return send(devices());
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
  start: () => undefined,
  stop: () => { sharedLiveScreen().stop(); sharedDevices().stopAll(); void sharedAiHands().close(); },
};
