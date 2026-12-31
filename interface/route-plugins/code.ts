/** Plugin "code-routes". The Code page (/code) and what it asks for. The files and the runs are interface/workbench/code-files.ts. */
import { CodeError, CodeFiles, MAX_FILE_BYTES, runCode, runSwitch, setRunSwitch } from '../workbench/code-files.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { CODE_PAGE } from '../code-page.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';

/** Room for a file's old and new text, written as JSON. */
const MAX_BODY = MAX_FILE_BYTES * 8;

interface Body { action?: string; name?: string; text?: string; was?: string | null; language?: string; input?: string; on?: boolean }

const overview = (files: CodeFiles): object => ({ files: files.list(), deleted: files.deleted(), run: runSwitch() });

const answers = (fn: (c: ServerRouteContext, files: CodeFiles) => Promise<object>) => async (c: ServerRouteContext): Promise<boolean> => {
  if (!isOwnerOrAdmin()) { c.server.sendJson(c.res, { error: 'Only the owner can use the code files.' }, 403); return true; }
  try { c.server.sendJson(c.res, await fn(c, new CodeFiles())); } catch (e) {
    if (e instanceof CodeError) c.server.sendJson(c.res, { error: e.message }, 400);
    else c.server.sendError(c.res, e);
  }
  return true;
};

export const codeRoutes: ServerPlugin = {
  id: 'code-routes',
  description: 'The Code page: write code, keep it and run it in the sandbox.',
  order: 191,
  routes: [
    {
      match: (pathname, method) => pathname === '/code' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => { server.sendHtml(res, CODE_PAGE); return true; },
    },
    // GET /api/code : every file. GET /api/code?name=hello.py : one file's text.
    {
      match: (pathname, method) => pathname === '/api/code' && method === 'GET',
      handle: answers(async (c, files) => { const name = c.url.searchParams.get('name'); return name === null ? overview(files) : { name, text: files.read(name) }; }),
    },
    // POST /api/code { action, name, text, ... } : a change answers with the new overview, a run with what it printed.
    {
      match: (pathname, method) => pathname === '/api/code' && method === 'POST',
      handle: answers(async (c, files) => {
        const b = ((await c.server.parseBody(c.req, MAX_BODY)) ?? {}) as Body;
        const name = String(b.name ?? '');
        switch (b.action) {
          case 'save': return { name: files.save(name, String(b.text ?? ''), b.was), ...overview(files) };
          case 'delete': files.remove(name); return overview(files);
          case 'undo': files.undo(name); return overview(files);
          case 'switch': setRunSwitch(b.on === true); return overview(files);
          case 'run': return { result: await runCode({ name: name || undefined, language: b.language, text: b.text, input: b.input }, { files }) };
          default: throw new CodeError('There is no action like that.');
        }
      }),
    },
  ],
  start: () => undefined,
};
