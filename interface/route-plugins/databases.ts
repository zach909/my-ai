/** Plugin "databases-routes". The Databases page (/database) and what it asks for. The store is models && skills/core/databases.ts. */
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { Databases, DatabaseError, MAPPER, databaseName, type CellInput } from '../../models && skills/core/databases.js';
import { dataFile } from '../../models && skills/core/user-context.js';
import { DATABASE_PAGE } from '../database-page.js';
import { UPLOAD_HEADER } from '../uploads.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';

/** A CSV sent as JSON text, and a whole database file. */
const MAX_CSV = 32 * 1024 * 1024;
const MAX_FILE = 512 * 1024 * 1024;

/** Runs a handler; a DatabaseError is the person's to read (400), anything else is a server error. */
const answers = (fn: (c: ServerRouteContext, store: Databases) => Promise<void>) => async (c: ServerRouteContext): Promise<boolean> => {
  try { await fn(c, new Databases()); } catch (e) {
    if (c.res.headersSent) c.res.destroy();
    else if (e instanceof DatabaseError) c.server.sendJson(c.res, { error: e.message }, 400);
    else c.server.sendError(c.res, e);
  }
  return true;
};
const param = (c: ServerRouteContext, name: string): string => c.url.searchParams.get(name) ?? '';
const attachment = (name: string): string => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;

/** Every database with its tables. One that cannot be read says why instead of hiding the rest. */
async function overview(store: Databases): Promise<object> {
  const databases: object[] = [];
  for (const d of store.list()) {
    try { databases.push({ ...d, tables: await store.tables(d.name) }); } catch (e) { databases.push({ ...d, tables: [], error: (e as Error).message }); }
  }
  return { databases, deleted: store.deleted() };
}

interface Body {
  action?: string; db?: string; table?: string; columns?: Array<{ name: string; type?: string }>; column?: string; type?: string;
  row?: Record<string, CellInput>; id?: number | string; ids?: Array<number | string>; sql?: string; csv?: string;
}

async function act(store: Databases, b: Body): Promise<Record<string, unknown>> {
  const db = String(b.db ?? ''); const table = String(b.table ?? '');
  switch (b.action) {
    case 'create': return { name: await store.create(db) };
    case 'delete': await store.remove(db); return {};
    case 'undo': await store.undo(db); return {};
    case 'redo': await store.redo(db); return {};
    case 'create-table': await store.createTable(db, table, Array.isArray(b.columns) ? b.columns : []); return {};
    case 'drop-table': await store.dropTable(db, table); return {};
    case 'add-column': await store.addColumn(db, table, String(b.column ?? ''), b.type); return {};
    case 'add-row': return { added: await store.insert(db, table, [b.row ?? {}]) };
    case 'edit-row': await store.update(db, table, b.id ?? '', b.row ?? {}); return {};
    case 'delete-rows': return { deleted: await store.deleteRows(db, table, Array.isArray(b.ids) ? b.ids : []) };
    case 'import': return { ...await store.importCsv(db, table, String(b.csv ?? '')) };
    case 'query': return { ...await store.query(db, String(b.sql ?? '')) };
    case 'change': return { ...await store.change(db, String(b.sql ?? '')) };
    default: throw new DatabaseError('There is no action like that.');
  }
}

export const databasesRoutes: ServerPlugin = {
  id: 'databases-routes',
  description: 'The Databases page: tables of the person\'s own data, which the AI can use too.',
  order: 191,
  routes: [
    {
      match: (pathname, method) => pathname === '/database' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => { server.sendHtml(res, DATABASE_PAGE); return true; },
    },
    {
      match: (pathname, method) => pathname === '/api/databases' && method === 'GET',
      handle: answers(async ({ server, res }, store) => server.sendJson(res, await overview(store))),
    },
    // Every change, and SQL: { action, db, table, ... }. Changes answer with the new overview, so the page never shows an old one.
    {
      match: (pathname, method) => pathname === '/api/databases' && method === 'POST',
      handle: answers(async ({ server, req, res }, store) => {
        const body = (await server.parseBody(req, MAX_CSV)) as Body | null;
        const result = await act(store, body ?? {});
        server.sendJson(res, { result, ...(body?.action === 'query' ? {} : await overview(store)) });
      }),
    },
    {
      match: (pathname, method) => pathname === '/api/databases/rows' && method === 'GET',
      handle: answers(async (c, store) => {
        c.server.sendJson(c.res, await store.rows(param(c, 'db'), param(c, 'table'), {
          search: param(c, 'search'), offset: Number(param(c, 'offset')), limit: Number(param(c, 'limit')) || 100, sort: param(c, 'sort') || undefined, desc: param(c, 'desc') === '1',
        }));
      }),
    },
    {
      match: (pathname, method) => pathname === '/api/databases/export' && method === 'GET',
      handle: answers(async (c, store) => {
        const csv = await store.exportCsv(param(c, 'db'), param(c, 'table'));
        c.server.setSecurityHeaders(c.res);
        c.res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': attachment(`${param(c, 'table')}.csv`), 'Cache-Control': 'no-store' });
        c.res.end(csv);
      }),
    },
    // The database itself, to keep or to open in another program.
    {
      match: (pathname, method) => pathname === '/api/databases/file' && method === 'GET',
      handle: answers(async (c, store) => {
        if (databaseName(param(c, 'db')) === MAPPER) throw new DatabaseError('The mapper\'s database is not a file to take out. Export its tables instead.');
        const file = store.path(param(c, 'db'));
        c.server.setSecurityHeaders(c.res);
        c.res.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3', 'Content-Disposition': attachment(path.basename(file)), 'Content-Length': statSync(file).size, 'Cache-Control': 'no-store' });
        await pipeline(createReadStream(file), c.res);
      }),
    },
    // A SQLite file from elsewhere: the body is the file. The header keeps other web pages from sending one (see uploads.ts).
    {
      match: (pathname, method) => pathname === '/api/databases/file' && method === 'POST',
      handle: answers(async (c, store) => {
        if (!c.req.headers[UPLOAD_HEADER]) throw new DatabaseError('Missing upload header.');
        const name = databaseName(param(c, 'db'));
        const dir = dataFile('databases');
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        const temp = path.join(dir, `.upload-${randomBytes(6).toString('hex')}`);
        try {
          let size = 0;
          const cap = new Transform({ transform(chunk: Buffer, _e, done) { size += chunk.length; done(size > MAX_FILE ? new DatabaseError('That file is too big (512 MB at most).') : null, chunk); } });
          await pipeline(c.req, cap, createWriteStream(temp, { mode: 0o600 }));
          await store.adopt(name, temp);
        } finally { rmSync(temp, { force: true }); }
        c.server.sendJson(c.res, { result: { name }, ...await overview(store) });
      }),
    },
  ],
  start: () => undefined,
};
