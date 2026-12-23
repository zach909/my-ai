/** Plugin "skill-uploads-routes". Uploaded skill packages: files, installing, wiki page and tests. */
import path from 'node:path';
import { SKILL_UPLOAD_SLOTS, SkillUploadError, deleteSkillUploadAndSync, deleteSkillUploadExtraFileAndSync, linkSkillUploadWikiAndSync, listSkillUploads, pullSkillUploadPackage, readSkillUpload, readSkillUploadExtraFile, readSkillUploadFile, recordSkillUploadRsiPassAndSync, saveSkillUploadAndSync, saveSkillUploadExtraFilesAndSync, type SkillUploadFile, type SkillUploadSlot, unlinkSkillUploadWikiAndSync } from '../../models && skills/core/skill-upload-store.js';
import { readWikiPage } from '../../models && skills/core/wiki-store.js';
import type { ServerPlugin } from '../server-plugins.js';
import type { WebServer } from '../web-server.js';

export const skillUploadsRoutes: ServerPlugin = {
  id: 'skill-uploads-routes',
  description: 'Uploaded skill packages: files, installing, wiki page and tests.',
  order: 194,
  routes: [
    // GET /api/skill-uploads — every skill package under
    // extension-builder/extensions/*/, with which of the five slots
    // (plugin/sourceSkill/binarySkill/algorithm/rsiTest) each one has
    // filled in so the /app/skill-uploads UI can show completeness at a
    // glance without fetching every file.
    {
      match: (pathname, method) => pathname === '/api/skill-uploads' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, { packages: listSkillUploads() });
        return true;
      },
    },
    // POST /api/skill-uploads — create a package or add/replace slots on an
    // existing one. Body: { name: string, plugin?/sourceSkill?/binarySkill?/
    // algorithm?/rsiTest?: { filename: string, content: string } }. Only
    // the slots present in the body are written; the rest of an existing
    // package's slots are left exactly as they were.
    {
      match: (pathname, method) => pathname === '/api/skill-uploads' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as Record<string, unknown> | null;
          if (typeof body?.name !== 'string') {
            server.sendJson(res, { error: 'Expected a "name" string field' }, 400);
            return true;
          }
          const files: Partial<Record<SkillUploadSlot, SkillUploadFile>> = {};
          for (const slot of SKILL_UPLOAD_SLOTS) {
            const raw = body[slot];
            if (raw === undefined || raw === null) continue;
            if (
              typeof raw !== 'object' ||
              typeof (raw as Record<string, unknown>).filename !== 'string' ||
              typeof (raw as Record<string, unknown>).content !== 'string'
            ) {
              server.sendJson(res, { error: `"${slot}" must be { filename: string, content: string }` }, 400);
              return true;
            }
            files[slot] = raw as SkillUploadFile;
          }
          const { pkg, sync } = await saveSkillUploadAndSync(body.name, files);
          server.sendJson(res, { ...pkg, sync }, 201);
        } catch (err) {
          const status = err instanceof SkillUploadError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // GET /api/skill-uploads/:name — one package's manifest (which slots it has, not their content).
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const skillUploadMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)$/);
        const pkg = readSkillUpload(skillUploadMatch[1]);
        if (!pkg) {
          server.sendJson(res, { error: `No skill package named "${skillUploadMatch[1]}"` }, 404);
          return true;
        }
        server.sendJson(res, pkg);
        return true;
      },
    },
    // DELETE /api/skill-uploads/:name — remove the whole package (all slots + manifest together).
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const skillUploadMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)$/);
        try {
          await deleteSkillUploadAndSync(skillUploadMatch[1]);
          server.sendJson(res, { name: skillUploadMatch[1], deleted: true });
        } catch (err) {
          const status = err instanceof SkillUploadError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // GET /api/skill-uploads/:name/:slot — one slot's raw file content, for
    // the UI's "view" affordance on an already-uploaded file.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/([A-Za-z]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const skillUploadFileMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/([A-Za-z]+)$/);
        const [, name, slotParam] = skillUploadFileMatch;
        if (!(SKILL_UPLOAD_SLOTS as readonly string[]).includes(slotParam)) {
          server.sendJson(res, { error: `"${slotParam}" is not a valid slot` }, 400);
          return true;
        }
        const file = readSkillUploadFile(name, slotParam as SkillUploadSlot);
        if (!file) {
          server.sendJson(res, { error: `No "${slotParam}" file uploaded for "${name}"` }, 404);
          return true;
        }
        server.sendJson(res, file);
        return true;
      },
    },
    // POST /api/skill-uploads/:name/files — the open-ended "extra files"
    // slot: anything that doesn't fit the five named ones. Body:
    // { files: [{ filename, content }, ...] }. Unlike the named slots,
    // these accumulate -- re-uploading an existing filename replaces just
    // that one file, everything else in the package is untouched.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files$/.test(pathname) && method === 'POST',
      handle: async ({ server, req, res, pathname }) => {
        const skillUploadExtraFilesMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files$/);
        try {
          const body = await server.parseBody(req, Number.POSITIVE_INFINITY) as { files?: unknown } | null;
          if (!Array.isArray(body?.files) || body.files.length === 0) {
            server.sendJson(res, { error: 'Expected a non-empty "files" array of { filename, content }' }, 400);
            return true;
          }
          const files: SkillUploadFile[] = [];
          for (const raw of body.files) {
            if (typeof raw !== 'object' || raw === null || typeof (raw as Record<string, unknown>).filename !== 'string' || typeof (raw as Record<string, unknown>).content !== 'string') {
              server.sendJson(res, { error: 'Every file needs { filename: string, content: string }' }, 400);
              return true;
            }
            files.push(raw as SkillUploadFile);
          }
          const { pkg, sync } = await saveSkillUploadExtraFilesAndSync(skillUploadExtraFilesMatch[1], files);
          server.sendJson(res, { ...pkg, sync }, 201);
        } catch (err) {
          const status = err instanceof SkillUploadError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // GET /api/skill-uploads/:name/files/:filename — one extra file's raw content.
    // DELETE /api/skill-uploads/:name/files/:filename — remove just that one extra file.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_.-]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const skillUploadExtraFileMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_.-]+)$/);
        const [, name, filename] = skillUploadExtraFileMatch;
        // A package may have been published from another device. Pull the
        // package from the shared store branch before reading the requested
        // file, so large extra files are available remotely without requiring
        // every device to download every payload at boot.
        const requestedFilename = decodeURIComponent(filename);
        if (!readSkillUploadExtraFile(name, requestedFilename)) {
          await pullSkillUploadPackage(name).catch(() => {});
        }
        const file = readSkillUploadExtraFile(name, requestedFilename);
        if (!file) {
          server.sendJson(res, { error: `No extra file named "${filename}" in "${name}"` }, 404);
          return true;
        }
        server.sendJson(res, file);
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_.-]+)$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const skillUploadExtraFileMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_.-]+)$/);
        const [, name, filename] = skillUploadExtraFileMatch;
        try {
          await deleteSkillUploadExtraFileAndSync(name, decodeURIComponent(filename));
          server.sendJson(res, { name, filename, deleted: true });
        } catch (err) {
          const status = err instanceof SkillUploadError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // POST /api/skill-uploads/:name/install-skill — the real "Install"
    // action for a package's skill files: parses its binarySkill (falling
    // back to sourceSkill if no binary was uploaded) as a { neurons: [...] }
    // project and wires it into this process's live NeuroclawSystem memory
    // through the exact same installSkillProject() path
    // POST /api/extension/register already uses -- not a second,
    // easy-to-drift implementation of "install".
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/install-skill$/.test(pathname) && method === 'POST',
      handle: async ({ server, res, pathname }) => {
        const skillUploadInstallSkillMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/install-skill$/);
        const name = skillUploadInstallSkillMatch[1];
        try {
          const file = readSkillUploadFile(name, 'binarySkill') ?? readSkillUploadFile(name, 'sourceSkill');
          if (!file) {
            server.sendJson(res, { error: `"${name}" has no binarySkill or sourceSkill file to install` }, 400);
            return true;
          }
          let neurons: ReturnType<WebServer['parseSkillNeuronsFile']>;
          try {
            neurons = server.parseSkillNeuronsFile(file);
          } catch (err) {
            server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
            return true;
          }
          const { remembered, grafted } = await server.installSkillProject(name, neurons);
          server.sendJson(res, { ok: true, installedFrom: file.filename, neuronCount: neurons.length, remembered, grafted });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // POST /api/skill-uploads/:name/install-plugin — the real "Install"
    // action for a package's plugin file. This genuinely executes the
    // uploaded file as code (a real dynamic import()), so it only ever
    // proceeds for a plain .js/.mjs ES module -- a .ts file is refused
    // outright with a clear reason (no TypeScript compiler is available at
    // runtime here; add it to plugins/index.ts and rebuild instead) rather
    // than silently doing nothing. The loaded module's default export (or,
    // failing that, its first exported function) is instantiated with a
    // minimal PluginDefinition and must implement onActivate(context) --
    // BasePlugin's own contract (plugin_manager/sdk.ts) -- checked before
    // it's registered into the live PluginRegistry the same way
    // interface/main.ts's registerRealPlugins() wires every built-in
    // plugin.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/install-plugin$/.test(pathname) && method === 'POST',
      handle: async ({ server, res, pathname }) => {
        const skillUploadInstallPluginMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/install-plugin$/);
        const name = skillUploadInstallPluginMatch[1];
        try {
          const file = readSkillUploadFile(name, 'plugin');
          if (!file) {
            server.sendJson(res, { error: `"${name}" has no plugin file to install` }, 400);
            return true;
          }
          if (!/\.(mjs|js)$/i.test(file.filename)) {
            server.sendJson(res, {
              error: `"${file.filename}" is not a .js/.mjs file -- no TypeScript compiler is available at runtime to install a .ts plugin this way. Add it to plugins/index.ts and rebuild instead.`,
            }, 400);
            return true;
          }
          const path = await import('node:path');
          const { pathToFileURL } = await import('node:url');
          const filePath = path.resolve(process.cwd(), 'extension-builder', 'extensions', name, file.filename);
          // The cache-busting query string is deliberate: plain
          // import(filePath) would serve Node's cached module on a
          // reinstall after editing the same file, silently ignoring the
          // new content.
          const moduleUrl = `${pathToFileURL(filePath).href}?t=${Date.now()}`;
          const mod = await import(/* @vite-ignore */ moduleUrl);
          const Candidate = mod.default ?? Object.values(mod).find((v) => typeof v === 'function');
          if (typeof Candidate !== 'function') {
            server.sendJson(res, { error: `"${file.filename}" doesn't export a class/function (checked default export and named exports)` }, 400);
            return true;
          }
          const definition = { id: name, name, type: 'api-connection' as const, capabilities: [] as string[] };
          let instance: { onActivate?: (context: unknown) => Promise<void> };
          try {
            instance = new Candidate(definition);
          } catch (err) {
            server.sendJson(res, { error: `Failed to construct the plugin: ${err instanceof Error ? err.message : String(err)}` }, 400);
            return true;
          }
          if (typeof instance.onActivate !== 'function') {
            server.sendJson(res, { error: `"${file.filename}"'s exported class doesn't implement onActivate(context) -- not a valid BasePlugin subclass` }, 400);
            return true;
          }
          const registry = server.runner.getPluginRegistry();
          registry.register(definition, instance as unknown as Parameters<typeof registry.register>[1]);
          await registry.activate(name);
          server.sendJson(res, { ok: true, installedFrom: file.filename, pluginId: name });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // POST /api/skill-uploads/:name/wiki — link a package to a bot wiki
    // page as its documentation. Body: { wikiPage: string }. Only a *bot*
    // page (store/wiki/*.md) can be linked -- a curated wiki/ page is
    // reviewed, general-purpose documentation, not something a skill
    // upload should be able to claim as "about" it, so this checks the
    // page's source the same way deleteWikiPage()/WikiPlugin.edit() refuse
    // to touch a curated page.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/wiki$/.test(pathname) && method === 'POST',
      handle: async ({ server, req, res, pathname }) => {
        const skillUploadWikiMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/wiki$/);
        const name = skillUploadWikiMatch[1];
        try {
          const body = await server.parseBody(req) as { wikiPage?: string } | null;
          if (typeof body?.wikiPage !== 'string' || !body.wikiPage) {
            server.sendJson(res, { error: 'Expected a "wikiPage" string field' }, 400);
            return true;
          }
          const page = readWikiPage(body.wikiPage);
          if (!page) {
            server.sendJson(res, { error: `No wiki page named "${body.wikiPage}"` }, 404);
            return true;
          }
          if (page.source !== 'bot') {
            server.sendJson(res, { error: `"${body.wikiPage}" is a curated wiki page -- only a bot-published page can be linked to a skill upload` }, 400);
            return true;
          }
          const { pkg: summary } = await linkSkillUploadWikiAndSync(name, body.wikiPage);
          server.sendJson(res, summary);
        } catch (err) {
          const status = err instanceof SkillUploadError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // DELETE /api/skill-uploads/:name/wiki — unlink the package's wiki
    // page, if any. The wiki page itself is untouched; this only removes
    // the pointer skill-upload-store.ts keeps in the package's manifest.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/wiki$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const skillUploadWikiMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/wiki$/);
        const name = skillUploadWikiMatch[1];
        try {
          const { pkg: summary } = await unlinkSkillUploadWikiAndSync(name);
          server.sendJson(res, summary);
        } catch (err) {
          const status = err instanceof SkillUploadError ? 400 : 500;
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, status);
        }
        return true;
      },
    },
    // POST /api/skill-uploads/:name/run-algorithm — genuinely executes a
    // package's uploaded improvement-algorithm file (.js/.mjs only, same
    // dynamic-import path install-plugin uses) against the live
    // NeuroclawSystem. The function is called as
    // `fn({ system, packageName })` and whatever it returns is sent back
    // verbatim (JSON-stringified) -- unlike install-skill/run-rsi-test,
    // there's no fixed "what running an algorithm means" contract beyond
    // "it's given the live system and can do real things to it", since
    // skill-upload-store.ts's own doc comment describes this slot as an
    // arbitrary recorded recipe (hyperparameters, which variations were
    // kept, ...), not a fixed shape.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/run-algorithm$/.test(pathname) && method === 'POST',
      handle: async ({ server, res, pathname }) => {
        const skillUploadRunAlgorithmMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/run-algorithm$/);
        const name = skillUploadRunAlgorithmMatch[1];
        try {
          const file = readSkillUploadFile(name, 'algorithm');
          if (!file) {
            server.sendJson(res, { error: `"${name}" has no algorithm file to run` }, 400);
            return true;
          }
          const fn = await server.importSkillUploadScript(name, file);
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const result = await fn({ system, packageName: name });
          server.sendJson(res, { ok: true, ranFrom: file.filename, result: result === undefined ? null : result });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // POST /api/skill-uploads/:name/run-rsi-test — genuinely executes a
    // package's uploaded RSI test file (.js/.mjs only) against the live
    // system, same as run-algorithm. The function is called as
    // `fn({ system, packageName })` and its return value is normalized
    // into pass/fail: a plain boolean, or an object with a `passed`
    // field (optionally `message`/`score`). A pass does two real things,
    // not just record a flag:
    //   1. recordSkillUploadRsiPass() -- what the UI shows as "Published"
    //   2. if the package also has a binarySkill/sourceSkill file, installs
    //      it into live memory via the same installSkillProject() path
    //      install-skill uses -- "the test passed" and "the skill is
    //      installed" are the same real action here, not two separate
    //      steps the user has to remember to do in order.
    // A fail does neither -- the package's files (and any previous
    // rsiPassed record) are left exactly as they were.
    {
      match: (pathname, method) => /^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/run-rsi-test$/.test(pathname) && method === 'POST',
      handle: async ({ server, res, pathname }) => {
        const skillUploadRunRsiTestMatch = pathname.match(/^\/api\/skill-uploads\/([A-Za-z0-9_-]+)\/run-rsi-test$/);
        const name = skillUploadRunRsiTestMatch[1];
        try {
          const file = readSkillUploadFile(name, 'rsiTest');
          if (!file) {
            server.sendJson(res, { error: `"${name}" has no rsiTest file to run` }, 400);
            return true;
          }
          const fn = await server.importSkillUploadScript(name, file);
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const raw = await fn({ system, packageName: name });
          const passed = typeof raw === 'boolean' ? raw : !!(raw as { passed?: unknown } | null)?.passed;
          const message = typeof raw === 'object' && raw !== null && typeof (raw as { message?: unknown }).message === 'string'
            ? (raw as { message: string }).message
            : undefined;
          const score = typeof raw === 'object' && raw !== null && typeof (raw as { score?: unknown }).score === 'number'
            ? (raw as { score: number }).score
            : undefined;
          if (!passed) {
            server.sendJson(res, { ok: true, passed: false, message, score, ranFrom: file.filename });
            return true;
          }
          await recordSkillUploadRsiPassAndSync(name, message);
          let installed: { remembered: number; grafted: { added: number; connections: number; neuronCount: number; skipped?: string } } | null = null;
          const skillFile = readSkillUploadFile(name, 'binarySkill') ?? readSkillUploadFile(name, 'sourceSkill');
          if (skillFile) {
            try {
              const neurons = server.parseSkillNeuronsFile(skillFile);
              installed = await server.installSkillProject(name, neurons);
            } catch {
              // The RSI test passed and is recorded regardless -- a
              // malformed/missing skill file just means nothing to install,
              // not a reason to discard a real, already-passed test result.
            }
          }
          server.sendJson(res, { ok: true, passed: true, message, score, ranFrom: file.filename, installed });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
