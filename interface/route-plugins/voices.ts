/** Plugin "voices-routes". The text to voice net skill: its page, its voices, and the sound of a text. */
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { dialsOf, type VoiceDials } from '../../models && skills/core/voice-box.js';
import { renderSpeechWav } from '../response-audio.js';
import { spokenText } from '../voice-orb.js';
import { VoicesError, changeVoices, readsAloud, sayWav, voiceById, voicesStatus } from '../voices.js';
import { VOICES_PAGE } from '../voices-page.js';
import type { ServerPlugin } from '../server-plugins.js';

const MAX_TEXT = 20_000;

export const voicesRoutes: ServerPlugin = {
  id: 'voices-routes',
  description: 'The text to voice net skill: its page, its voices, and the sound of a text.',
  order: 230,
  routes: [
    { match: (p, m) => p === '/voices' && (m === 'GET' || m === 'HEAD'), handle: async ({ server, res }) => { server.sendHtml(res, VOICES_PAGE); return true; } },
    // GET /api/voices — every voice, the chosen one, and the two read-aloud switches.
    { match: (p, m) => p === '/api/voices' && m === 'GET', handle: async ({ res, sendJson }) => { sendJson(res, voicesStatus()); return true; } },
    // POST /api/voices — one change (see changeVoices). The owner, at this computer.
    {
      match: (p, m) => p === '/api/voices' && m === 'POST',
      handle: async c => {
        if (!isOwnerOrAdmin() || !c.fromThisMachine(c.req)) { c.sendJson(c.res, { error: 'Only the owner, at this computer, can do that.' }, 403); return true; }
        try { changeVoices(((await c.parseBody(c.req, 64 * 1024)) ?? {}) as Record<string, unknown>); c.sendJson(c.res, voicesStatus()); }
        catch (err) { if (err instanceof VoicesError) c.sendJson(c.res, { error: err.message }, 400); else c.server.sendError(c.res, err); }
        return true;
      },
    },
    // POST /api/voices/say { text, voice? | dials? | where? } — the text as a WAV. `where` ("chat" or "popup") answers
    // 204 with nothing when reading aloud is off there.
    {
      match: (p, m) => p === '/api/voices/say' && m === 'POST',
      handle: async c => {
        try {
          const b = ((await c.parseBody(c.req, 256 * 1024)) ?? {}) as Record<string, unknown>;
          if (typeof b.text !== 'string') { c.sendJson(c.res, { error: 'Send { "text": "..." }.' }, 400); return true; }
          if ((b.where === 'chat' || b.where === 'popup') && !readsAloud(b.where)) { c.res.writeHead(204); c.res.end(); return true; }
          let dials: VoiceDials | undefined;
          if (b.dials) dials = dialsOf(b.dials);
          else if (b.voice !== undefined) {
            const v = voiceById(String(b.voice));
            if (!v) { c.sendJson(c.res, { error: 'There is no such voice.' }, 404); return true; }
            dials = v.dials;
          }
          const text = b.text.slice(0, MAX_TEXT), wav = dials ? sayWav(spokenText(text), { dials }) : renderSpeechWav(text);
          if (!wav) { if (b.where) { c.res.writeHead(204); c.res.end(); } else c.sendJson(c.res, { error: 'There is nothing to say in that.' }, 400); return true; }
          c.server.setSecurityHeaders(c.res);
          c.res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': String(wav.length), 'Cache-Control': 'no-store' });
          c.res.end(wav);
        } catch (err) { c.server.sendError(c.res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
