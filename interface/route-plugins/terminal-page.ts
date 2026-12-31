/** Plugin "terminal-page-routes". The Terminal page (/terminal): the person's own shells on this computer (interface/terminal-sessions.ts). */
import { isAutonomous, isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { sharedSettings } from '../platform/settings-store.js';
import { TERMINAL_PAGE } from '../terminal-page.js';
import { TerminalError, TerminalSessions } from '../terminal-sessions.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';

/** How long a read waits for something new. The app window cannot stream, so the page asks again and again. */
const WAIT_MS = 20_000;
const MAX_PASTE = 4 * 1024 * 1024;

const terminals = new TerminalSessions();
const isOn = (): boolean => sharedSettings().load().terminal.on;

/**
 * Who may use it: the owner or an admin, at this computer, asking by one of its own names. The name matters because a web
 * page elsewhere can point its own address at 127.0.0.1 and would then count as this machine; its name gives it away.
 */
function refusal(c: ServerRouteContext): string | null {
  if (!isOwnerOrAdmin() || isAutonomous()) return 'Only the owner or an admin can use the terminal.';
  if (!c.fromThisMachine(c.req) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(c.req.headers.host ?? '')) return 'The terminal only works on the computer NeuroClaw runs on.';
  return null;
}

/** Runs a handler for someone who may use the terminal. A TerminalError is the person's to read. */
const guarded = (fn: (c: ServerRouteContext) => Promise<unknown>) => async (c: ServerRouteContext): Promise<boolean> => {
  const why = refusal(c);
  if (why) { c.sendJson(c.res, { error: why }, 403); return true; }
  try { c.sendJson(c.res, await fn(c)); } catch (e) {
    if (e instanceof TerminalError) c.sendJson(c.res, { error: e.message }, 400); else c.server.sendError(c.res, e);
  }
  return true;
};
const overview = (): object => ({ on: isOn(), terminals: terminals.list() });

export const terminalPageRoutes: ServerPlugin = {
  id: 'terminal-page-routes',
  description: 'The Terminal page: a terminal on this computer for the person. Off until turned on there.',
  order: 187,
  routes: [
    {
      match: (pathname, method) => pathname === '/terminal' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => { server.sendHtml(res, TERMINAL_PAGE); return true; },
    },
    {
      match: (pathname, method) => pathname === '/api/terminal' && method === 'GET',
      handle: guarded(async () => overview()),
    },
    // { action: "on" | "off" }, { action: "open", cols, rows }, { action: "type", id, text }, { action: "resize", id, cols, rows }, { action: "close", id }
    {
      match: (pathname, method) => pathname === '/api/terminal' && method === 'POST',
      handle: guarded(async (c) => {
        const b = (await c.parseBody(c.req, MAX_PASTE) ?? {}) as Record<string, unknown>;
        if (b.action === 'on' || b.action === 'off') {
          sharedSettings().update({ terminal: { on: b.action === 'on' } });
          if (b.action === 'off') terminals.closeAll();
          return overview();
        }
        if (!isOn()) throw new TerminalError('The terminal is off. Turn it on first.');
        switch (b.action) {
          case 'open': return { terminal: terminals.open(b.cols, b.rows) };
          case 'type': terminals.write(b.id, Buffer.from(String(b.text ?? ''), 'utf8')); return {};
          case 'resize': terminals.resize(b.id, b.cols, b.rows); return {};
          case 'close': terminals.close(b.id); return overview();
          default: throw new TerminalError('action must be on, off, open, type, resize or close.');
        }
      }),
    },
    // What a terminal said from byte `from` on, as base64. Waits for something new when there is nothing yet.
    {
      match: (pathname, method) => pathname === '/api/terminal/read' && method === 'GET',
      handle: guarded(async (c) => {
        if (!isOn()) throw new TerminalError('The terminal is off. Turn it on first.');
        const gone = new AbortController();
        c.res.once('close', () => gone.abort());
        const out = await terminals.read(c.url.searchParams.get('id'), Number(c.url.searchParams.get('from')), WAIT_MS, gone.signal);
        return { ...out, data: out.data.toString('base64') };
      }),
    },
  ],
  start: () => undefined,
  stop: () => terminals.closeAll(),
};
