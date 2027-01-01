/** Plugin "chat-history-routes". Saved chats: list, search, pin, lock, export and import. */
import { hideLine } from '../../models && skills/core/password-detector.js';
import { ChatHistoryStore, ChatLockError, ChatRuleError, mergedNames, type ChatSource, type ChatThread } from '../../models && skills/core/chat-history-store.js';
import { ZipError } from '../../models && skills/core/zip-archive.js';
import { exportChats, importChats } from '../../models && skills/core/chat-archive.js';
import { NAME_SYSTEM, nameQuestion, readName } from '../../models && skills/core/chat-tidy.js';
import { isChatIcon } from '../chat-icons.js';
import type { ServerPlugin } from '../server-plugins.js';

export const chatHistoryRoutes: ServerPlugin = {
  id: 'chat-history-routes',
  description: 'Saved chats: list, search, pin, lock, export and import.',
  order: 180,
  routes: [
    // ── One chat (interface/chat-list.ts) ──────────────────────────────────
    // Every conversation is the same kind of chat. Pinned, hidden and locked are things a chat is; the groups are
    // made by the AI (chat-organizer.ts files, agent-organizer.ts names); incognito chats never come here at all.
    // The chat lock code rides in the X-Chat-Code header, per request, and is never kept by the server.
    //   GET  /api/chats[?hidden=1]                 { lockCodeSet, chats: ChatSummary[] }  (hidden=1 needs the code once one is set)
    //   GET  /api/chats/:id                        { chat }   (a locked one needs the code)
    //   PUT  /api/chats/:id   { messages, people? } { chat summary }  (makes the chat if new; re-seals a locked one)
    //   POST /api/chats/:id   { action: pin|unpin|hide|unhide|lock|unlock|icon|delete }   (icon: { icon: id from chat-icons.ts, or null for automatic })
    //        rename: { name }   merge: { with: id } -> { chat } (a new chat holding both)   unmerge -> { chats: ids }
    //   GET  /api/chats-auto                       { name, merge, changes }  (what is switched on; changes counts what the AI did)
    //   POST /api/chats-auto  { messages }         { name }   a name for an incognito chat: the page keeps it, nothing is saved
    //   POST /api/chats-lock  { action: "set"|"check" }   choose the code once, or check it
    {
      match: (pathname) => pathname === '/api/chats' || pathname.startsWith('/api/chats/') || pathname === '/api/chats-lock' || pathname === '/api/chats-auto',
      handle: async ({ server, req, res, pathname, method, url: parsedUrl }) => {
        const code = (() => { const h = req.headers['x-chat-code']; return typeof h === 'string' ? h : null; })();
        const refused = (err: unknown): boolean => {
          if (err instanceof ChatLockError) { server.sendJson(res, { error: err.message, lock: true }, err.status); return true; }
          if (err instanceof ChatRuleError) { server.sendJson(res, { error: err.message }, 409); return true; }
          return false;
        };
        const summary = (t: ChatThread) =>
          ({ id: t.id, title: t.title, updatedAt: t.updatedAt, createdAt: t.createdAt, pinned: t.pinned === true, hidden: t.hidden === true, locked: t.locked === true, icon: t.locked ? null : t.icon ?? null, people: t.locked ? 0 : t.people?.people.length ?? 0, merged: mergedNames(t), was: t.was ?? [] });
        try {
          const store = server.chatHistory;
          if (pathname === '/api/chats-lock' && method === 'POST') {
            const body = (await server.parseBody(req, 4096) ?? {}) as { action?: unknown };
            if (body.action === 'set') { store.setLockCode(code ?? ''); server.sendJson(res, { lockCodeSet: true }); return true; }
            if (body.action === 'check') { store.checkLockCode(code); server.sendJson(res, { ok: true }); return true; }
            server.sendJson(res, { error: 'action must be set or check.' }, 400);
            return true;
          }
          if (pathname === '/api/chats-auto') {
            if (method === 'GET') { server.sendJson(res, { ...server.chatTidyOn(), changes: server.chatsTidied }); return true; }
            if (method !== 'POST') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
            const body = (await server.parseBody(req, 1024 * 1024) ?? {}) as { messages?: unknown };
            const messages = (Array.isArray(body.messages) ? body.messages : []).flatMap((m: { role?: unknown; content?: unknown } | null) =>
              m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' ? [{ role: m.role as 'user' | 'assistant', content: m.content }] : []);
            const reply = server.chatTidyOn().name && messages.length ? await server.askForTidy(NAME_SYSTEM, nameQuestion(messages), 24) : null;
            server.sendJson(res, { name: readName(reply) });
            return true;
          }
          if (pathname === '/api/chats' && method === 'GET') {
            const wantHidden = parsedUrl.searchParams.get('hidden') === '1';
            if (wantHidden && store.hasLockCode()) store.checkLockCode(code);
            server.sendJson(res, { lockCodeSet: store.hasLockCode(), chats: store.listChats({ includeHidden: wantHidden }) });
            // The AI names any group that has no topic name yet, after the answer has gone out.
            server.nameChatGroupsInBackground();
            server.tidyChatsInBackground();
            return true;
          }
          const m = /^\/api\/chats\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(pathname);
          if (!m) { server.sendJson(res, { error: 'No such chat route.' }, 404); return true; }
          const id = m[1];
          if (method === 'GET') {
            const chat = store.openChat(id, code);
            if (!chat) { server.sendJson(res, { error: 'No such chat.' }, 404); return true; }
            server.sendJson(res, { chat: { ...summary(chat), messages: chat.messages, people: chat.people ?? null } });
            return true;
          }
          if (method === 'PUT') {
            const body = (await server.parseBody(req, 20 * 1024 * 1024) ?? {}) as { messages?: unknown; people?: unknown };
            const saved = store.saveChat(id, body.messages, code, body.people);
            server.sendJson(res, { chat: summary(saved) });
            server.tidyChatsInBackground(true);
            return true;
          }
          if (method === 'POST') {
            const body = (await server.parseBody(req, 4096) ?? {}) as { action?: unknown; icon?: unknown; name?: unknown; with?: unknown };
            let t: ReturnType<ChatHistoryStore['loadThread']> = null;
            switch (body.action) {
              case 'pin': case 'unpin': t = store.setPinned(id, body.action === 'pin'); break;
              case 'hide': case 'unhide': t = store.setHidden(id, body.action === 'hide', code); break;
              case 'lock': t = store.lockChat(id, code ?? ''); break;
              case 'unlock': t = store.unlockChat(id, code ?? ''); break;
              case 'icon':
                if (body.icon !== null && !isChatIcon(body.icon)) { server.sendJson(res, { error: 'No such icon.' }, 400); return true; }
                t = store.setIcon(id, body.icon as string | null);
                break;
              case 'rename':
                t = store.renameChat(id, typeof body.name === 'string' ? body.name : '', code);
                break;
              case 'merge':
                if (typeof body.with !== 'string' || body.with === id || !store.loadThread(id) || !store.loadThread(body.with)) { server.sendJson(res, { error: 'Pick another chat to merge with.' }, 400); return true; }
                t = store.mergeChats([id, body.with]);
                break;
              case 'unmerge': {
                const chats = store.unmergeChat(id);
                server.sendJson(res, chats ? { chats } : { error: 'No such chat.' }, chats ? 200 : 404);
                return true;
              }
              case 'delete': {
                const existing = store.loadThread(id);
                if (existing?.locked) store.checkLockCode(code);
                server.sendJson(res, { deleted: store.deleteThread(id) });
                return true;
              }
              default: server.sendJson(res, { error: 'action must be pin, unpin, hide, unhide, lock, unlock, icon, rename, merge, unmerge or delete.' }, 400); return true;
            }
            if (!t) { server.sendJson(res, { error: 'No such chat.' }, 404); return true; }
            server.sendJson(res, { chat: summary(t) });
            return true;
          }
          server.sendJson(res, { error: 'Method not allowed.' }, 405);
        } catch (err) {
          if (!refused(err)) server.sendError(res, err);
        }
        return true;
      },
    },
    // GET /api/chat-history/search?q=...&exclude=<threadId>&source=chat|chat-group
    // Token-overlap match against every persisted thread's messages, for the
    // "this looks like your earlier chat about X — continue there?" prompt.
    // Never called for an incognito conversation (the frontend simply skips
    // both this and /save entirely in that mode).
    {
      match: (pathname, method) => pathname === '/api/chat-history/search' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        const q = parsedUrl.searchParams.get('q') ?? '';
        const exclude = parsedUrl.searchParams.get('exclude') ?? undefined;
        const sourceParam = parsedUrl.searchParams.get('source');
        const source: ChatSource | undefined = sourceParam === 'chat' || sourceParam === 'chat-group' ? sourceParam : undefined;
        const matches = server.chatHistory.search(q, { excludeId: exclude, source, limit: 3 });
        server.sendJson(res, {
          matches: matches.map(m => ({
            threadId: m.thread.id,
            title: m.thread.title,
            source: m.thread.source,
            score: m.score,
            snippet: m.snippet,
            updatedAt: m.thread.updatedAt,
          })),
        });
        return true;
      },
    },
    // GET /api/chat-history/export — every chat of the person asking, as one zip,
    // to keep before resetting a machine. POST /api/chat-history/import brings a
    // zip back ({ zip: <base64> }); chats already here are never overwritten.
    {
      match: (pathname, method) => pathname === '/api/chat-history/export' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const zip = exportChats(server.chatHistory);
          server.setSecurityHeaders(res);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="neuroclaw-chats-${new Date().toISOString().slice(0, 10)}.zip"`,
            'Content-Length': zip.length,
          });
          res.end(zip);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/chat-history/import' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 40 * 1024 * 1024) as { zip?: unknown } | null;
          if (!body || typeof body.zip !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(body.zip)) {
            server.sendJson(res, { error: 'Send { "zip": "<the file, base64>" }.' }, 400);
            return true;
          }
          server.sendJson(res, importChats(server.chatHistory, Buffer.from(body.zip, 'base64')));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, err instanceof ZipError ? 400 : 500);
        }
        return true;
      },
    },
    // GET /api/chat-history/threads — every thread, lightweight summaries
    // only (id/title/source/updatedAt/pinned), for a history sidebar/page.
    // ?pinned=true narrows to just the pinned ones, for the "Pinned Chats"
    // nav entry -- same endpoint, not a separate one, so pinned state never
    // has two different sources of truth to drift apart.
    {
      match: (pathname, method) => pathname === '/api/chat-history/threads' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        const sourceParam = parsedUrl.searchParams.get('source');
        const source: ChatSource | undefined = sourceParam === 'chat' || sourceParam === 'chat-group' ? sourceParam : undefined;
        const pinnedOnly = parsedUrl.searchParams.get('pinned') === 'true';
        const threads = server.chatHistory.listOwnThreads()
          .filter(t => !source || t.source === source)
          .filter(t => !pinnedOnly || t.pinned === true)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(t => ({ id: t.id, title: t.title, source: t.source, updatedAt: t.updatedAt, createdAt: t.createdAt, pinned: t.pinned === true }));
        server.sendJson(res, { threads });
        return true;
      },
    },
    // POST /api/chat-history/threads/:id/pin — { pinned: boolean }. Toggling
    // is idempotent and always returns the thread's current pinned state, so
    // a client can fire this from a button without tracking prior state itself.
    {
      match: (pathname, method) => /^\/api\/chat-history\/threads\/([^/]+)\/pin$/.test(pathname) && method === 'POST',
      handle: async ({ server, req, res, pathname }) => {
        const pinMatch = pathname.match(/^\/api\/chat-history\/threads\/([^/]+)\/pin$/);
        const body = await server.parseBody(req) as { pinned?: boolean } | null;
        if (typeof body?.pinned !== 'boolean') {
          server.sendJson(res, { error: 'Expected { pinned: boolean }' }, 400);
          return true;
        }
        const thread = server.chatHistory.setPinned(decodeURIComponent(pinMatch[1]), body.pinned);
        if (!thread) {
          server.sendJson(res, { error: 'Thread not found' }, 404);
          return true;
        }
        server.sendJson(res, { id: thread.id, pinned: thread.pinned === true });
        return true;
      },
    },
    // GET /api/chat-history/groups — every auto-organized chat group with its
    // member threads resolved to summaries. Groups are filed automatically
    // by ChatOrganizer on every /api/chat-history/save; there is no manual
    // "create group" step anywhere in this API on purpose.
    {
      match: (pathname, method) => pathname === '/api/chat-history/groups' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { groups: server.chatHistory.listGroupsWithThreads() });
        server.nameChatGroupsInBackground();
        server.organizeFoldersInBackground();
        return true;
      },
    },
    // GET /api/chat-history/threads/:id — full message history for "continue there".
    {
      match: (pathname, method) => /^\/api\/chat-history\/threads\/([^/]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const threadMatch = pathname.match(/^\/api\/chat-history\/threads\/([^/]+)$/);
        try {
          const thread = server.chatHistory.loadThread(decodeURIComponent(threadMatch[1]));
          if (!thread) {
            server.sendJson(res, { error: 'Thread not found' }, 404);
            return true;
          }
          // Continuing an old conversation: the mesh gets its context as a short
          // replay through the Zip Loop (context compression), in the background,
          // so the page never waits on it.
          void import('../../src/index.js')
            .then(m => m.getNeuroclawSystem())
            .then(system => system.continueThread(thread.id, thread.messages))
            .catch(() => undefined);
          server.sendJson(res, { thread });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          server.sendJson(res, { error: msg }, 400);
        }
        return true;
      },
    },
    // POST /api/chat-history/save — append one message to a thread, creating
    // it if threadId is omitted/unknown. Called after every exchange in
    // non-incognito AI Chat / Chat Groups sessions.
    {
      match: (pathname, method) => pathname === '/api/chat-history/save' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            { threadId?: string; source?: string; role?: string; content?: string } | null;
          if (body?.source !== 'chat' && body?.source !== 'chat-group') {
            server.sendJson(res, { error: 'source must be "chat" or "chat-group"' }, 400);
            return true;
          }
          if (body.role !== 'user' && body.role !== 'assistant') {
            server.sendJson(res, { error: 'role must be "user" or "assistant"' }, 400);
            return true;
          }
          if (typeof body.content !== 'string' || !body.content) {
            server.sendJson(res, { error: 'Missing content field' }, 400);
            return true;
          }
          const thread = server.chatHistory.appendMessage(
            { role: body.role, content: hideLine(body.role, body.content), timestamp: Date.now() },
            body.source,
            body.threadId
          );
          // The assistant's message ends an exchange, which is the moment the
          // turn has stopped: freeze the mesh's activity for this conversation
          // (short-term context). Behind the doorway lock and in the background,
          // so saving a message never waits on the mesh.
          if (body.role === 'assistant') {
            void import('../../src/index.js')
              .then(m => m.getNeuroclawSystem())
              .then(system => system.freezeThread(thread.id))
              .catch(() => undefined);
          }
          server.sendJson(res, { threadId: thread.id });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          server.sendJson(res, { error: msg }, 400);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
