/** Plugin "store-routes". The Store: browse, publish, install, update, offload and remove items, and mods. */
import { STORE_KINDS, STORE_KIND_LABELS, StoreError, deleteAndSync, listCatalog, publishAndSync, readItem, type StoreFile } from '../../models && skills/core/store.js';
import { isStorePublicRoute } from '../server-kit.js';
import { storePage } from '../platform/store-page.js';
import type { ServerPlugin } from '../server-plugins.js';

export const storeRoutes: ServerPlugin = {
  id: 'store-routes',
  description: 'The Store: browse, publish, install, update, offload and remove items, and mods.',
  order: 124,
  routes: [
    // Store, Builder, and Self-improvement pages (replaced React versions)
    {
      match: (pathname, method) => (pathname === '/store' || pathname === '/app/store') && (method === 'GET' || method === 'HEAD'),
      isPublic: (pathname, method) => pathname.startsWith('/api/store') && isStorePublicRoute(pathname, method),
      handle: async ({ server, res }) => {
        server.sendHtml(res, storePage());
        return true;
      },
    },
    // ── Apps, compute sharing, data donor ───────────────────────────────
    // See corona-routes.ts: owner routes behind the normal gate, plus the
    // token-checked /api/corona/v1 API that apps and borrowers call.

    // ── Memory topics: the folder-tree memory the agent files into ──────
    // See memory-topics-routes.ts: behind the normal gate, per person.

    // ── Risky tools, approvals, complete access, auto-continue ──────────
    // See safety-routes.ts: owner routes behind the normal gate.

    // ── Net maker, net skill maker, weight editor, compiler ─────────────
    // See weights-routes.ts: owner routes behind the normal gate.

    // ── The agent: sandbox, danger level, alignment protocol ────────────
    // See agent-routes.ts.

    // ── Points, projects and the hive ───────────────────────────────────
    // See commons-routes.ts: owner routes behind the normal gate.

    // ── The public store ────────────────────────────────────────────────
    // Everything published lives in `store/` at the repo root and travels with
    // the repository, so anyone who clones or pulls has the whole catalogue
    // without an account, a server, or access to the publisher's machine.
    {
      match: (pathname, method) => pathname === '/api/store' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { kinds: STORE_KINDS, labels: STORE_KIND_LABELS, catalog: listCatalog() });
        return true;
      },
    },
    // Publish or update an item. Open, like wiki creation.
    {
      match: (pathname, method) => pathname === '/api/store' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as Record<string, unknown> | null;
          if (!body || typeof body.kind !== 'string' || typeof body.name !== 'string') {
            server.sendJson(res, { error: 'Expected "kind" and "name" strings.' }, 400);
            return true;
          }
          // publishAndSync, not publishItem: writing the files is only half a
          // publish. The response carries the real sync outcome so the UI can
          // say "shared with everyone" or "saved on this device only" truthfully
          // rather than implying the item reached GitHub when it did not.
          const { item, sync } = await publishAndSync({
            kind: body.kind,
            name: body.name,
            title: typeof body.title === 'string' ? body.title : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            author: typeof body.author === 'string' ? body.author : undefined,
            files: Array.isArray(body.files) ? (body.files as StoreFile[]) : [],
          });
          server.sendJson(res, { ...item, sync }, 201);
        } catch (err) {
          server.sendJson(
            res,
            { error: err instanceof Error ? err.message : String(err) },
            err instanceof StoreError ? 400 : 500
          );
        }
        return true;
      },
    },
    // ── Installing store items on this device ───────────────────────────
    // Publishing is open, because it shares something. Installing changes how
    // THIS machine behaves, so it goes through the normal gate -- the same
    // split prompting skills already draw. Nothing installs by being browsed.
    {
      match: (pathname, method) => pathname === '/api/store/installed' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { listInstalledItems, outdatedInstalls } = await import('../../models && skills/core/store-install.js');
          server.sendJson(res, {
            installed: listInstalledItems(),
            outdated: outdatedInstalls().map(o => ({
              kind: o.record.kind,
              name: o.record.name,
              installedVersion: o.record.installedVersion,
              publishedVersion: o.published.updatedAt,
            })),
          });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/store/install' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { kind?: string; name?: string } | null;
          if (typeof body?.kind !== 'string' || typeof body?.name !== 'string') {
            server.sendJson(res, { error: 'Expected { kind, name }.' }, 400);
            return true;
          }
          const { installItem, planActivation } = await import('../../models && skills/core/store-install.js');
          const installed = await installItem(body.kind, body.name);

          // Installing used to stop at copying files -- nothing ever read them
          // back, so an installed skill was inert. Whatever the item carries that
          // this system understands is loaded now, pinned like every other piece
          // of installed knowledge. This is not automatic installation: someone
          // asked for this specific item, and loading what they installed is the
          // point of installing it.
          const plan = planActivation(body.kind, body.name);
          let remembered = 0;
          let joinedMesh = 0;

          // A net skill joins the shared all-to-all mesh, which is what makes it
          // part of the network rather than a note about one. A prompting skill
          // carries no neurons and simply does not reach this.
          if (plan.neurons.length > 0) {
            try {
              const { getNeuroclawSystem } = await import('../../src/index.js');
              const system = await getNeuroclawSystem();
              const ids = system.pluginRegistry.joinMesh(
                `installed:${body.kind}/${body.name}`,
                body.name,
                plan.neurons.length,
              );
              joinedMesh = ids.length;
            } catch (err) {
              // Failing to wire the mesh must not lose the install: the files are
              // on disk and the memories still load.
              console.warn('[store] could not wire the installed skill into the mesh:', err instanceof Error ? err.message : err);
            }
          }
          if (plan.memories.length > 0) {
            const { getNeuroclawSystem } = await import('../../src/index.js');
            const system = await getNeuroclawSystem();
            for (const memory of plan.memories) {
              system.memory.remember(memory.content, {
                importance: 0.7,
                tags: memory.tags,
                payload: memory.payload,
                pinned: true,
              });
              remembered++;
            }
          }
          server.sendJson(
            res,
            { ...installed, activated: { remembered, joinedMesh, from: plan.from, note: plan.nothingLoadable } },
            201,
          );
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // Uninstalling removes only this device's copy, so unlike deleting from
    // the store it destroys nobody else's work.
    {
      match: (pathname, method) => pathname === '/api/store/uninstall' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { kind?: string; name?: string } | null;
          if (typeof body?.kind !== 'string' || typeof body?.name !== 'string') {
            server.sendJson(res, { error: 'Expected { kind, name }.' }, 400);
            return true;
          }
          const { uninstallItem } = await import('../../models && skills/core/store-install.js');
          server.sendJson(res, { removed: uninstallItem(body.kind, body.name) });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/store/update' && method === 'POST',
      handle: async ({ server, res }) => {
        try {
          const { updateInstalls } = await import('../../models && skills/core/store-install.js');
          server.sendJson(res, await updateInstalls());
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // ── Offloading downloaded items that have gone unused ───────────────
    // GET lists what is idle (disk only, nothing is checked or removed).
    // POST runs an offload now: { dryRun?: boolean, idleDays?: number }. An
    // item is only removed once the store branch is confirmed to hold it, and
    // is downloaded again the next time anything asks for it.
    {
      match: (pathname, method) => pathname === '/api/store/offload' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { listOffloadCandidates, configuredIdleDays } = await import('../../models && skills/core/store-offload.js');
          server.sendJson(res, { idleDays: configuredIdleDays(), idle: listOffloadCandidates() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/store/offload' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = (await server.parseBody(req)) as { dryRun?: unknown; idleDays?: unknown } | null;
          const { offloadIdle } = await import('../../models && skills/core/store-offload.js');
          const idleDays = typeof body?.idleDays === 'number' && body.idleDays >= 0 ? body.idleDays : undefined;
          server.sendJson(res, await offloadIdle({ dryRun: body?.dryRun === true, idleDays }));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // ── Mods: the one store kind that writes onto this device's real files ──
    // Every other kind's "Install" copies into an isolated, harmless folder
    // (see the block above). A mod's whole point is to overwrite an actual
    // file in this machine's own working copy, so it gets its own apply/
    // revert verbs rather than sharing install/uninstall -- the generic pair
    // never touches anything outside extension-builder/installed/, and
    // reusing that language for a mod would say something false about what
    // is about to happen. See mod-apply.ts for the safety properties this
    // rests on (dotfile targets are refused at publish time, and every
    // apply is backed up so revert can undo it).
    {
      match: (pathname, method) => pathname === '/api/store/mods/applied' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { listAppliedMods, outdatedAppliedMods } = await import('../../models && skills/core/mod-apply.js');
          server.sendJson(res, {
            applied: listAppliedMods(),
            outdated: outdatedAppliedMods().map(o => ({
              name: o.record.name,
              appliedVersion: o.record.appliedVersion,
              publishedVersion: o.published.updatedAt,
            })),
          });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/store\/mods\/([A-Za-z0-9._-]+)\/apply$/.test(pathname) && method === 'POST',
      handle: async ({ server, res, pathname }) => {
        const modApplyMatch = pathname.match(/^\/api\/store\/mods\/([A-Za-z0-9._-]+)\/apply$/);
        const { applyMod, ModApplyError } = await import('../../models && skills/core/mod-apply.js');
        try {
          server.sendJson(res, await applyMod(modApplyMatch[1]), 201);
        } catch (err) {
          server.sendJson(
            res,
            { error: err instanceof Error ? err.message : String(err) },
            err instanceof ModApplyError ? 400 : 500,
          );
        }
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/store\/mods\/([A-Za-z0-9._-]+)\/revert$/.test(pathname) && method === 'POST',
      handle: async ({ server, res, pathname }) => {
        const modRevertMatch = pathname.match(/^\/api\/store\/mods\/([A-Za-z0-9._-]+)\/revert$/);
        const { revertMod, ModApplyError } = await import('../../models && skills/core/mod-apply.js');
        try {
          server.sendJson(res, revertMod(modRevertMatch[1]));
        } catch (err) {
          server.sendJson(
            res,
            { error: err instanceof Error ? err.message : String(err) },
            err instanceof ModApplyError ? 400 : 500,
          );
        }
        return true;
      },
    },
    // Download one published file. Served as an attachment so a click saves it
    // rather than rendering a binary into the page.
    // The filename part accepts '/' so a nested file (scripts/run.py) is
    // reachable. It is NOT trusted for being in the URL: assertSafeFilename
    // and readItemFile's containment check are what actually guard it.
    {
      match: (pathname, method) => /^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)\/file\/(.+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const fileMatch = pathname.match(/^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)\/file\/(.+)$/);
        try {
          // Downloads on click. The catalogue lists everything published; the
          // bytes come down only when someone actually asks for this file, and
          // are cached afterwards so the device ends up holding exactly what its
          // owner chose to use.
          const { fetchItemFile } = await import('../../models && skills/core/store-fetch.js');
          let buf: Buffer;
          try {
            ({ buf } = await fetchItemFile(fileMatch[1], fileMatch[2], fileMatch[3]));
          } catch (fetchErr) {
            // Reported rather than flattened to "not found": "we could not reach
            // GitHub" and "that file does not exist" are different problems and
            // the person needs to know which one they have.
            server.sendJson(res, { error: fetchErr instanceof Error ? fetchErr.message : String(fetchErr) }, 502);
            return true;
          }
          if (!buf) {
            server.sendJson(res, { error: 'No such file.' }, 404);
            return true;
          }
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': buf.length,
            'Content-Disposition': `attachment; filename="${fileMatch[3]}"`,
          });
          res.end(buf);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const itemMatch = pathname.match(/^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)$/);
        try {
          const item = readItem(itemMatch[1], itemMatch[2]);
          if (!item) {
            server.sendJson(res, { error: 'Not found.' }, 404);
            return true;
          }
          server.sendJson(res, item);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // Removal is NOT public (see isStorePublicRoute): anyone may add, only an
    // authorised caller may destroy.
    {
      match: (pathname, method) => /^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const itemMatch = pathname.match(/^\/api\/store\/([a-z-]+)\/([A-Za-z0-9._-]+)$/);
        try {
          // Pushed too, or the next pull would silently resurrect it.
          const { deleted, sync } = await deleteAndSync(itemMatch[1], itemMatch[2]);
          server.sendJson(res, { deleted, sync }, deleted ? 200 : 404);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
