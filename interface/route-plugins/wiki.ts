/** Plugin "wiki-routes". The shared wiki: read, write, back up and restore pages. */
import { WikiNameError, deleteWikiPageAndSync, listWikiBackups, listWikiPages, publishWikiPageAndSync, readWikiPage, restoreWikiBackup } from '../../models && skills/core/wiki-store.js';
import { isWikiPublicRoute } from '../server-kit.js';
import { listRemoteOnlyBotPages, readRemoteBotPage } from '../../models && skills/core/wiki-remote.js';
import type { ServerPlugin } from '../server-plugins.js';

export const wikiRoutes: ServerPlugin = {
  id: 'wiki-routes',
  description: 'The shared wiki: read, write, back up and restore pages.',
  order: 190,
  routes: [
    // GET /api/wiki — every real page under wiki/*.md (the same content
    // GitHub's wiki tab renders), lightweight summaries only (name/title/
    // description) so /app/store can list them without fetching every full
    // file. Reads the actual repo directory on every call rather than
    // caching, matching this project's "wiki is a living doc, not a build
    // artifact" convention (see docs/SHARED_WIKI_SYSTEM.md) — a page
    // edited on disk (by a human, or by WikiPlugin.publish() below) shows
    // up on next load.
    {
      match: (pathname, method) => pathname === '/api/wiki' && method === 'GET',
      isPublic: (pathname, method) => isWikiPublicRoute(pathname, method),
      handle: async ({ server, res }) => {
        const local = listWikiPages();
        // Bot-published pages reach the store branch (publishWikiPageAndSync)
        // regardless of which device published them, but only ever reach THIS
        // device's disk if it republishes them itself -- so a page from
        // another device stayed invisible here even though it plainly existed.
        // Merged in read straight from the store branch, never written under
        // wiki/ -- see wiki-remote.ts's own doc comment for why not.
        // Best-effort: no repo/remote/store-branch just means nothing to add.
        let remoteOnly: Awaited<ReturnType<typeof listRemoteOnlyBotPages>> = [];
        try {
          remoteOnly = await listRemoteOnlyBotPages(new Set(local.map(p => p.name)));
        } catch { /* the local list is still a complete, honest answer on its own */ }
        const pages = [
          ...local.map(p => ({ ...p, location: 'device' as const })),
          ...remoteOnly.map(p => ({ ...p, location: 'store-branch' as const })),
        ];
        server.sendJson(res, { pages, total: pages.length });
        return true;
      },
    },
    // POST /api/wiki — create or overwrite a page. This is the human-facing
    // half of docs/SKILL_ACQUISITION_LOOP.md's "push the wiki page" step;
    // the AI-facing half is plugins/wiki.ts's WikiPlugin.publish(), which
    // calls the exact same wiki-store.ts helper so a page looks identical
    // regardless of who published it.
    {
      match: (pathname, method) => pathname === '/api/wiki' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { name?: string; title?: string; content?: string } | null;
          if (typeof body?.name !== 'string' || typeof body?.title !== 'string' || typeof body?.content !== 'string') {
            server.sendJson(res, { error: 'Expected { name, title, content } (all strings)' }, 400);
            return true;
          }
          // Reaching here bypassed the blanket remoteAccessLock gate above
          // (isWikiPublicCreateRoute) precisely so a brand-new page can be
          // contributed without a password -- but overwriting a page that
          // already exists (bot- or curated-named) is an edit/replace, not a
          // contribution, and must still require it. A caller who *is*
          // authorized (has the password, or is on localhost where none is
          // required) can overwrite as before; this only blocks an
          // unauthenticated, non-local caller from replacing existing content.
          if (readWikiPage(body.name) && !(await server.isAuthorizedBasic(req, server.remoteAccessLock))) {
            server.requireAuth(req, res);
            return true;
          }
          // ...AndSync: writing the file is only half a publish -- it has to
          // reach every other clone to mean anything.
          const { page, sync } = await publishWikiPageAndSync(body.name, body.title, body.content);
          server.sendJson(res, { ...page, sync }, 201);
        } catch (err) {
          const status = err instanceof WikiNameError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // (This comes BEFORE the page read below on purpose: names can be nested, so the page
    // pattern also matches "<name>/backups", and with the page read first this route was
    // unreachable -- the request was answered as "No wiki page named <name>/backups".)
    // GET /api/wiki/:name/backups — every snapshot backupBeforeChange() has
    // taken of this bot-published page (before each overwrite/edit/delete),
    // oldest first, so a caller can see what's recoverable before choosing
    // one to restore.
    {
      match: (pathname, method) => /^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/backups$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const backupsMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/backups$/);
        try {
          const backups = listWikiBackups(backupsMatch[1]);
          server.sendJson(res, { backups, total: backups.length });
        } catch (err) {
          const status = err instanceof WikiNameError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // GET /api/wiki/:name — one page's raw markdown. `name` can be nested
    // paths like "getting-started/installation" (letters/digits/-/_/\/ only),
    // which rules out both `..` traversal and an absolute-path override.
    {
      match: (pathname, method) => /^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const wikiMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)$/);
        const local = readWikiPage(wikiMatch[1]);
        if (local) {
          server.sendJson(res, { ...local, location: 'device' });
          return true;
        }
        // Not on this device -- try the store branch before giving up. Same
        // reasoning as the list route just above: a page published elsewhere
        // is still real and still readable, without landing on this disk.
        let remote: Awaited<ReturnType<typeof readRemoteBotPage>> = null;
        try {
          remote = await readRemoteBotPage(wikiMatch[1]);
        } catch { /* falls through to the 404 below, same as a real miss */ }
        if (remote) {
          server.sendJson(res, { ...remote, location: 'store-branch' });
          return true;
        }
        server.sendJson(res, { error: `No wiki page named "${wikiMatch[1]}"` }, 404);
        return true;
      },
    },
    // DELETE /api/wiki/:name — remove a bot-published page. Same name rule
    // and route shape as the GET above; deleteWikiPage() itself refuses a
    // curated wiki/ name, so this can never touch the reviewed pages.
    // Backed up first (wiki-store.ts's backupBeforeChange()), so this is no
    // longer unrecoverable the way it was before.
    {
      match: (pathname, method) => /^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const wikiMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)$/);
        try {
          await deleteWikiPageAndSync(wikiMatch[1]);
          server.sendJson(res, { name: wikiMatch[1], deleted: true });
        } catch (err) {
          const status = err instanceof WikiNameError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // POST /api/wiki/:name/restore — bring back a page's content from one
    // of its own backups (body: { timestamp }). A write, not a read, so
    // (unlike the routes above) this still goes through the normal
    // remoteAccessLock gate.
    {
      match: (pathname, method) => /^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/restore$/.test(pathname) && method === 'POST',
      handle: async ({ server, req, res, pathname }) => {
        const restoreMatch = pathname.match(/^\/api\/wiki\/([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)\/restore$/);
        try {
          const body = await server.parseBody(req) as { timestamp?: string } | null;
          if (typeof body?.timestamp !== 'string') {
            server.sendJson(res, { error: 'Expected { timestamp }' }, 400);
            return true;
          }
          const page = restoreWikiBackup(restoreMatch[1], body.timestamp);
          server.sendJson(res, page);
        } catch (err) {
          const status = err instanceof WikiNameError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
