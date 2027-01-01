/** Plugin "popup-routes". The popup's search actions, its editable database, and the voice net skill that wakes it. */
import { execFile } from 'node:child_process';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { PopupDatabaseError, sharedPopupDatabase } from '../../models && skills/core/popup-database.js';
import { POPUP_DATABASE_PAGE } from '../popup-database-page.js';
import { popupItems, runPopupAction } from '../popup-actions.js';
import { VoiceSkillError, sharedVoiceSkill } from '../voice-skill.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';

/** Runs a handler for the owner at this computer only; its own errors come back as plain sentences. */
const owned = (fn: (c: ServerRouteContext) => Promise<unknown> | unknown) => async (c: ServerRouteContext): Promise<boolean> => {
  if (!isOwnerOrAdmin() || !c.fromThisMachine(c.req)) { c.sendJson(c.res, { error: 'Only the owner, at this computer, can do that.' }, 403); return true; }
  try { c.sendJson(c.res, await fn(c)); }
  catch (err) {
    const known = err instanceof PopupDatabaseError || err instanceof VoiceSkillError;
    if (known) c.sendJson(c.res, { error: err.message }, 400); else c.server.sendError(c.res, err);
  }
  return true;
};
const bodyOf = async (c: ServerRouteContext): Promise<Record<string, unknown>> => ((await c.parseBody(c.req, 64 * 1024)) ?? {}) as Record<string, unknown>;
const voice = () => { const v = sharedVoiceSkill(); if (!v) throw new VoiceSkillError('The voice skill is not running.'); return v; };
const database = () => { const db = sharedPopupDatabase(); return { lowNeurons: db.lowNeurons(), entries: db.list() }; };

export const popupRoutes: ServerPlugin = {
  id: 'popup-routes',
  description: 'The popup\'s search actions, its editable database, and the voice net skill that wakes it.',
  order: 229,
  routes: [
    {
      match: (p, m) => p === '/popup-database' && (m === 'GET' || m === 'HEAD'),
      handle: async ({ server, res }) => { server.sendHtml(res, POPUP_DATABASE_PAGE); return true; },
    },
    // GET /api/popup/search?q= — the list under the popup's box.
    { match: (p, m) => p === '/api/popup/search' && m === 'GET', handle: owned(c => ({ items: popupItems(c.url.searchParams.get('q') ?? '') })) },
    // POST /api/popup/run { id, q } — do what one item says.
    {
      match: (p, m) => p === '/api/popup/run' && m === 'POST',
      handle: owned(async c => {
        const b = await bodyOf(c);
        return runPopupAction(String(b.id ?? ''), String(b.q ?? ''), {
          port: c.server.port,
          searchChats: q => c.server.chatHistory.search(q, { limit: 8 }).map(m => ({ title: m.thread.title, snippet: m.snippet })),
        });
      }),
    },
    // The database: GET lists it, POST { id?, asks, answer } adds or changes one, POST { lowNeurons } sets how low is
    // low, DELETE ?id= removes one (and the voice phrase that said it).
    { match: (p, m) => p === '/api/popup/database' && m === 'GET', handle: owned(database) },
    {
      match: (p, m) => p === '/api/popup/database' && m === 'POST',
      handle: owned(async c => {
        const b = await bodyOf(c);
        if (b.lowNeurons !== undefined) sharedPopupDatabase().setLowNeurons(b.lowNeurons); else sharedPopupDatabase().save(b);
        return database();
      }),
    },
    {
      match: (p, m) => p === '/api/popup/database' && m === 'DELETE',
      handle: owned(async c => {
        const id = c.url.searchParams.get('id') ?? '';
        if (sharedPopupDatabase().remove(id)) await sharedVoiceSkill()?.forgetAction(`entry:${id}`);
        return database();
      }),
    },
    // The voice net skill: GET says what it knows and last heard; POST { on } | { look } | { start: true, here? } (voice without a
    // wake phrase; started: false when no words are taught yet) | { teach, does } | { forget } |
    // { notThat: true } | { show: text } (a desktop notification, for an answer that could not be played).
    // Teaching answers once the phrase was heard and learned, or after 8 quiet seconds.
    { match: (p, m) => p === '/api/voice-skill' && m === 'GET', handle: owned(() => voice().status()) },
    // GET /api/voice-skill/level: how loud somebody talks now, held until there is talk (voice-skill.ts level).
    { match: (p, m) => p === '/api/voice-skill/level' && m === 'GET', handle: owned(async () => ({ level: await voice().level() })) },
    // GET /api/voice-skill/picture: the screenshot of the last look around (core/voice-look.ts).
    {
      match: (p, m) => p === '/api/voice-skill/picture' && m === 'GET',
      handle: async c => {
        const pic = isOwnerOrAdmin() && c.fromThisMachine(c.req) ? sharedVoiceSkill()?.look.picture() : null;
        if (!pic) { c.sendJson(c.res, { error: 'There is no picture.' }, 404); return true; }
        c.server.setSecurityHeaders(c.res);
        c.res.writeHead(200, { 'Content-Type': pic.mime, 'Content-Length': String(pic.bytes.length), 'Cache-Control': 'no-store' });
        c.res.end(pic.bytes);
        return true;
      },
    },
    {
      match: (p, m) => p === '/api/voice-skill' && m === 'POST',
      handle: owned(async c => {
        const b = await bodyOf(c); const v = voice();
        if (typeof b.on === 'boolean') v.setOn(b.on);
        else if (typeof b.look === 'boolean') v.setLook(b.look);
        else if (typeof b.show === 'string') { if (b.show.trim()) execFile('notify-send', ['--', 'NeuroClaw', b.show.slice(0, 1000)], { timeout: 3000 }, () => { /* no notifier */ }); }
        else if (b.start === true) return { started: v.begin(b.here === true) };
        else if (b.teach !== undefined) await v.teach(b.teach, b.does);
        else if (typeof b.forget === 'string') await v.forget(b.forget);
        else if (b.notThat === true) await v.notThat();
        else throw new VoiceSkillError('Send { on }, { look }, { start }, { teach, does }, { forget }, { notThat } or { show }.');
        return v.status();
      }),
    },
  ],
  start: () => undefined,
};
