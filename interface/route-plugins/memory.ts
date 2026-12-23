/** Plugin "memory-routes". Long-term memory: list, search and forget. */
import { MemoryFolders } from '../../models && skills/core/memory-folders.js';
import { PromptMemory } from '../../models && skills/core/prompt-memory.js';
import { getSharedChatStore } from '../../models && skills/core/shared-chat-store.js';
import { profileWithMemory } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const memoryRoutes: ServerPlugin = {
  id: 'memory-routes',
  description: 'Long-term memory: list, search and forget.',
  order: 144,
  routes: [
    {
      match: (pathname, method) => pathname === '/api/memory' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        try {
          await profileWithMemory();
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const q = parsedUrl.searchParams.get('q')?.trim() ?? '';
          const tag = parsedUrl.searchParams.get('tag')?.trim() ?? '';
          const limit = Math.min(500, Math.max(1, Number(parsedUrl.searchParams.get('limit') ?? 100)));

          const all = system.memory.all();
          // Tag counts come from everything, not the filtered page, so the
          // summary does not silently change meaning as you search.
          const tagCounts: Record<string, number> = {};
          for (const item of all) for (const t of item.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;

          const needle = q.toLowerCase();
          const filtered = all
            .filter(item => !tag || item.tags.includes(tag))
            .filter(item => !needle || `${item.content} ${item.payload ?? ''}`.toLowerCase().includes(needle))
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, limit)
            .map(item => ({
              id: item.id,
              content: item.content,
              payload: item.payload,
              tags: item.tags,
              importance: item.importance,
              accessCount: item.accessCount,
              timestamp: item.timestamp,
              // Pinned items are installed knowledge and survive eviction; saying
              // so is the difference between "this will stay" and "this may go".
              pinned: item.pinned === true,
            }));

          server.sendJson(res, { total: all.length, capacityNote: 'pinned memories are exempt from eviction', tagCounts, memories: filtered });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // DELETE /api/memory/all — forget everything: every remembered item,
    // every topic note, every prompt-memory stand-in, every AI Chat thread,
    // and every shared chat room.
    //
    // Never public, and it never can be. It is behind the blanket gate above
    // like all destruction, and it is deliberately not one of the
    // isWikiPublicRoute / isStorePublicRoute / isSharedChatPublicRoute
    // exemptions: those exist so anyone can ADD to what is shared, and the
    // reason that is safe is precisely that this is not open to them.
    //
    // Requires an explicit `{ "confirm": "delete everything" }` body. A button
    // that empties someone's whole memory should be impossible to fire by
    // accident, by a mistyped URL, or by a stray DELETE from some other tool.
    {
      match: (pathname, method) => pathname === '/api/memory/all' && method === 'DELETE',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as Record<string, unknown> | null;
          if (body?.confirm !== 'delete everything') {
            server.sendJson(res, { error: 'Send {"confirm":"delete everything"} to confirm.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const memories = system.memory.forgetAll();
          const topicNotes = new MemoryFolders().forgetAll();
          const standIns = new PromptMemory().forgetAll();
          const threads = server.chatHistory.deleteAllThreads();
          const rooms = getSharedChatStore().deleteAllRooms();
          server.sendJson(res, { memories, topicNotes, standIns, threads, rooms });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/memory\/([A-Za-z0-9._-]+)$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const memoryMatch = pathname.match(/^\/api\/memory\/([A-Za-z0-9._-]+)$/);
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const forgotten = system.memory.forget(memoryMatch[1]);
          server.sendJson(res, { forgotten }, forgotten ? 200 : 404);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
