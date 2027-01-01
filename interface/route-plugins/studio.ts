/** Plugin "studio-routes". The Studio: the panel beside the chat, the page /studio, and what both ask for. The store is models && skills/core/studio.ts. */
import { Studio, StudioError, isKind, skippedNote } from '../../models && skills/core/studio.js';
import { WAYS_OUT, exportPiece, importFile } from '../../models && skills/core/studio-files.js';
import type { StudioPiece } from '../../models && skills/core/studio-core.js';
import { STUDIO_CSS, STUDIO_JS } from '../studio-client.js';
import { STUDIO_PAGE } from '../studio-page.js';
import { UPLOAD_HEADER } from '../uploads.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';

const MAX_BODY = 16 * 1024 * 1024;
const MAX_FILE = 32 * 1024 * 1024;

/** A StudioError is the person's to read: 409 with the newer version when someone else was faster, else 400. */
const answers = (fn: (c: ServerRouteContext, store: Studio) => Promise<void>) => async (c: ServerRouteContext): Promise<boolean> => {
  try { await fn(c, new Studio()); } catch (e) {
    if (c.res.headersSent) c.res.destroy();
    else if (e instanceof StudioError) c.server.sendJson(c.res, { error: e.message, ...(e.current ? { current: e.current } : {}) }, e.current ? 409 : 400);
    else c.server.sendError(c.res, e);
  }
  return true;
};
const param = (c: ServerRouteContext, name: string): string => c.url.searchParams.get(name) ?? '';
const full = (store: Studio, p: StudioPiece): object => ({ piece: p, can: store.canUndo(p.id), out: WAYS_OUT[p.kind] });
const overview = (store: Studio): object => ({ pieces: store.list(), deleted: store.deleted() });

interface Body { action?: string; id?: string; kind?: string; name?: string; text?: string; data?: unknown; rev?: number; axis?: string; at?: number; n?: number }

function act(store: Studio, b: Body): object {
  const id = String(b.id ?? '');
  switch (b.action) {
    case 'make': {
      if (!isKind(b.kind)) throw new StudioError('There is no kind like that.');
      if (b.text === undefined) return full(store, store.make(b.kind, String(b.name ?? ''), b.data));
      const r = store.fromWords(b.kind, String(b.name ?? ''), String(b.text), 'you');
      return { ...full(store, r.piece), note: skippedNote(r.skipped).trim() };
    }
    case 'save': return full(store, store.save(id, b.data, { rev: Number(b.rev) }));
    case 'rename': return full(store, store.rename(id, String(b.name ?? '')));
    case 'copy': return full(store, store.copy(id));
    case 'undo': return full(store, store.undo(id));
    case 'redo': return full(store, store.redo(id));
    case 'shift': return full(store, store.shift(id, b.axis === 'col' ? 'col' : 'row', Number(b.at), Number(b.n)));
    case 'add': { const r = store.add(store.get(id).name, String(b.text ?? ''), 'you'); return { ...full(store, r.piece), note: skippedNote(r.skipped).trim() }; }
    case 'write': { const r = store.replace(store.get(id).name, String(b.text ?? ''), 'you'); return { ...full(store, r.piece), note: skippedNote(r.skipped).trim() }; }
    case 'delete': store.remove(id); return overview(store);
    case 'restore': return full(store, store.restore(id));
    default: throw new StudioError('There is no action like that.');
  }
}

const asset = (path: string, type: string, body: string): ServerPlugin['routes'][number] => ({
  match: (pathname, method) => pathname === path && (method === 'GET' || method === 'HEAD'),
  handle: async ({ server, res }) => {
    server.setSecurityHeaders(res);
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache' });
    res.end(body);
    return true;
  },
});

export const studioRoutes: ServerPlugin = {
  id: 'studio-routes',
  description: 'The Studio: writing, sheets, slides, boards, 3D models, calendars, tasks and forms, beside the chat and on a page of its own.',
  order: 192,
  routes: [
    { match: (pathname, method) => pathname === '/studio' && (method === 'GET' || method === 'HEAD'), handle: async ({ server, res }) => { server.sendHtml(res, STUDIO_PAGE); return true; } },
    asset('/studio.js', 'text/javascript', STUDIO_JS),
    asset('/studio.css', 'text/css', STUDIO_CSS),
    { match: (pathname, method) => pathname === '/api/studio' && method === 'GET', handle: answers(async ({ server, res }, store) => server.sendJson(res, overview(store))) },
    { match: (pathname, method) => pathname === '/api/studio' && method === 'POST', handle: answers(async ({ server, req, res }, store) => server.sendJson(res, act(store, ((await server.parseBody(req, MAX_BODY)) as Body | null) ?? {}))) },
    { match: (pathname, method) => pathname === '/api/studio/piece' && method === 'GET', handle: answers(async (c, store) => c.server.sendJson(c.res, full(store, store.get(param(c, 'id'))))) },
    // A piece as a file for another program.
    {
      match: (pathname, method) => pathname === '/api/studio/file' && method === 'GET',
      handle: answers(async (c, store) => {
        const f = exportPiece(store.get(param(c, 'id')), param(c, 'as'), store.calc(), name => store.named(name));
        c.server.setSecurityHeaders(c.res);
        c.res.writeHead(200, { 'Content-Type': f.type, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'Content-Length': f.data.length, 'Cache-Control': 'no-store' });
        c.res.end(f.data);
      }),
    },
    // A file from elsewhere: the body is the file. The header keeps other web pages from sending one (see uploads.ts).
    {
      match: (pathname, method) => pathname === '/api/studio/file' && method === 'POST',
      handle: answers(async (c, store) => {
        if (!c.req.headers[UPLOAD_HEADER]) throw new StudioError('Missing upload header.');
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of c.req) {
          size += (chunk as Buffer).length;
          if (size > MAX_FILE) throw new StudioError('That file is too big (32 MB at most).');
          chunks.push(chunk as Buffer);
        }
        const f = importFile(param(c, 'name'), Buffer.concat(chunks));
        c.server.sendJson(c.res, { ...full(store, store.make(f.kind, f.name, f.data)), note: f.note });
      }),
    },
  ],
  start: () => undefined,
};
