/** Plugin "shared-chat-routes". Public chat rooms. */
import { hideTyped } from '../../models && skills/core/password-detector.js';
import { SharedChatError, getSharedChatStore } from '../../models && skills/core/shared-chat-store.js';
import { isSharedChatPublicRoute } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const sharedChatRoutes: ServerPlugin = {
  id: 'shared-chat-routes',
  description: 'Public chat rooms.',
  order: 192,
  routes: [
    // GET /api/shared-chat/rooms — every chat room (General first, then
    // most-recently-active), for the Chat tab's room picker.
    {
      match: (pathname, method) => pathname === '/api/shared-chat/rooms' && method === 'GET',
      isPublic: (pathname, method) => isSharedChatPublicRoute(pathname, method),
      handle: async ({ server, res }) => {
        server.sendJson(res, { rooms: getSharedChatStore().listRooms() });
        return true;
      },
    },
    // POST /api/shared-chat/rooms — find-or-create a room by name. Body:
    // { name: string }. Idempotent (same name -> same room, matched
    // case-insensitively) so a Bot Wiki page's "Discuss in Chat" button
    // can call this every time it's clicked without spawning a fresh room
    // per click -- see shared-chat-store.ts's ensureRoom().
    {
      match: (pathname, method) => pathname === '/api/shared-chat/rooms' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { name?: string } | null;
          if (typeof body?.name !== 'string') {
            server.sendJson(res, { error: 'Expected a "name" string field' }, 400);
            return true;
          }
          const room = getSharedChatStore().ensureRoom(body.name);
          server.sendJson(res, room, 201);
        } catch (err) {
          const status = err instanceof SharedChatError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // GET /api/shared-chat/rooms/:roomId/messages?since=<id> — one room's
    // messages, oldest first. Unlike /api/chat and /api/chat/messages
    // (both always exactly one human talking to the bot) this is one
    // shared log every visitor to that room reads and posts into -- see
    // shared-chat-store.ts's doc comment. `since` (a message id the
    // client already has) returns only what's newer, which is what the
    // Chat tab's poll loop sends on every request after the first so it
    // isn't re-fetching the whole room.
    {
      match: (pathname, method) => /^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/messages$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname, url: parsedUrl }) => {
        const sharedChatRoomMessagesMatch = pathname.match(/^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/messages$/);
        const roomId = sharedChatRoomMessagesMatch[1];
        try {
          const since = parsedUrl.searchParams.get('since') ?? undefined;
          server.sendJson(res, { messages: getSharedChatStore().list(roomId, since) });
        } catch (err) {
          const status = err instanceof SharedChatError ? 404 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // POST /api/shared-chat/rooms/:roomId/messages — post a message as a
    // human participant. Body: { author: string, text: string }. The bot
    // never appears here; it only ever posts via .../ask below (summoned)
    // or when something it did elsewhere chooses to announce itself in
    // the room, so it's always one voice among the room's participants,
    // never the implicit other half of every message.
    {
      match: (pathname, method) => /^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/messages$/.test(pathname) && method === 'POST',
      handle: async ({ server, req, res, pathname }) => {
        const sharedChatRoomMessagesMatch = pathname.match(/^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/messages$/);
        const roomId = sharedChatRoomMessagesMatch[1];
        try {
          const body = await server.parseBody(req) as { author?: string; text?: string } | null;
          if (typeof body?.author !== 'string' || typeof body?.text !== 'string') {
            server.sendJson(res, { error: 'Expected { author, text } (both strings)' }, 400);
            return true;
          }
          const message = getSharedChatStore().post(roomId, body.author, body.text, false);
          server.sendJson(res, message, 201);
        } catch (err) {
          const status = err instanceof SharedChatError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // POST /api/shared-chat/rooms/:roomId/ask — summon the bot into the
    // room. Posts the asker's own message first (so everyone else in the
    // room sees the question, not just the answer), then generates and
    // posts the bot's reply under isBot: true. This is the only path that
    // makes the bot speak here -- there's no per-message auto-reply,
    // matching "the bot can talk and publish stuff to the chat but it
    // won't be you exclusively with the bot."
    {
      match: (pathname, method) => /^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/ask$/.test(pathname) && method === 'POST',
      handle: async ({ server, req, res, pathname }) => {
        const sharedChatRoomAskMatch = pathname.match(/^\/api\/shared-chat\/rooms\/([a-z0-9-]+)\/ask$/);
        const roomId = sharedChatRoomAskMatch[1];
        try {
          const body = await server.parseBody(req) as { author?: string; text?: string } | null;
          if (typeof body?.author !== 'string' || typeof body?.text !== 'string') {
            server.sendJson(res, { error: 'Expected { author, text } (both strings)' }, 400);
            return true;
          }
          const store = getSharedChatStore();
          body.text = hideTyped(body.text);
          const asked = store.post(roomId, body.author, body.text, false);
          const { getBot } = await import('../../src/server/bot-service.js');
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const bot = await getBot(await getNeuroclawSystem());
          const reply = await bot.processMessage(body.text);
          const answered = store.post(roomId, 'Bot', reply.message, true);
          server.sendJson(res, { asked, answered }, 201);
        } catch (err) {
          const status = err instanceof SharedChatError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
