/**
 * Tools for everything a person can do in the app: `app_actions` finds an action, `app_do` does it.
 *
 * Two tools instead of one for each of the 178 actions (user-actions.ts), because every tool is text the model reads
 * before each answer, and a small model on a CPU pays for that in minutes.
 *
 * `app_do` calls the same route as the button, as the person the AI is answering (WebServer.callRoute), so it can never do
 * more than they could. Looking is allowed. A change uses the permission `app`, which asks the person first; its target is
 * the action and its arguments, so a rule can name one: `app(chats.rename*)`.
 *
 * NEUROCLAW_USER_TOOLS: `look` (the default) offers only what looks, `on` offers the changes too, `off` neither. All of it
 * needs the agent tool harness (NEUROCLAW_AGENT_TOOLS, on by default) and the app's server.
 */
import { USER_ACTIONS, whoUses, type ActionArg, type UserAction } from './user-actions.js';
import { ToolError, guarded, type AgentTool } from './agent-tools.js';

export type AppDoor = (method: string, target: string, body?: unknown) => Promise<{ status: number; text: string }>;

let door: AppDoor | null = null;
/** The server gives its routes when it starts and takes them away when it stops. */
export function setAppDoor(d: AppDoor | null): void { door = d; }

export type UserToolsMode = 'off' | 'look' | 'on';
export function userToolsMode(env: NodeJS.ProcessEnv = process.env): UserToolsMode {
  const v = (env.NEUROCLAW_USER_TOOLS ?? '').trim().toLowerCase();
  if (/^(1|on|true|yes)$/.test(v)) return 'on';
  return /^(0|off|false|no)$/.test(v) ? 'off' : 'look';
}

/** How long a slow action is waited for before it is left to finish by itself. */
const SLOW_WAIT_MS = 8000;
const MAX_ANSWER = 20_000;

const usage = (a: UserAction): string =>
  `${a.id}${a.args.length ? ` (${a.args.map(x => `${x.name}${x.required ? '' : '?'}: ${x.about}`).join('; ')})` : ''} - ${a.does}${a.changes ? ' [asks the person]' : ''}`;

/** The actions whose name or words match, best first. */
export function findActions(query: string, list: UserAction[]): UserAction[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1).map(w => (w.length > 3 ? w.replace(/s$/, '') : w));
  if (!words.length) return [];
  const score = (a: UserAction): number => {
    const id = a.id.toLowerCase(), does = a.does.toLowerCase();
    return words.reduce((n, w) => n + (id.includes(w) ? 3 : 0) + (does.includes(w) ? 2 : 0), 0);
  };
  return list.map(a => ({ a, s: score(a) })).filter(x => x.s > 0).sort((x, y) => y.s - x.s).map(x => x.a);
}

function readArg(arg: ActionArg, v: unknown): unknown {
  let x = v;
  if (arg.type !== 'string' && typeof x === 'string') {
    if (arg.type === 'number' && x.trim() !== '') x = Number(x);
    else if (arg.type === 'boolean') x = x === 'true' ? true : x === 'false' ? false : x;
    else if (arg.type === 'list' || arg.type === 'object') { try { x = JSON.parse(x); } catch { /* said below */ } }
  }
  if (arg.type === 'string' && (typeof x === 'number' || typeof x === 'boolean')) x = String(x);
  const ok = arg.type === 'list' ? Array.isArray(x)
    : arg.type === 'object' ? !!x && typeof x === 'object' && !Array.isArray(x)
    : arg.type === 'number' ? typeof x === 'number' && Number.isFinite(x)
    : typeof x === arg.type;
  if (!ok) throw new ToolError(`${arg.name} should be a ${arg.type === 'string' ? 'text' : arg.type} (${arg.about}).`);
  return x;
}

/** One part of a route. Dots alone would climb out of the route, so they are refused. */
function part(name: string, v: unknown): string {
  const s = String(v);
  if (!s || s === '.' || s === '..') throw new ToolError(`${name} is not valid.`);
  return encodeURIComponent(s);
}

/** The request the page would send for this action. */
export function requestFor(a: UserAction, given: Record<string, unknown>): { target: string; body?: Record<string, unknown> } {
  const unknown = Object.keys(given).filter(k => !a.args.some(x => x.name === k));
  if (unknown.length) throw new ToolError(`${a.id} does not take ${unknown.join(', ')}. ${usage(a)}`);
  const args: Record<string, unknown> = {};
  for (const x of a.args) {
    const v = given[x.name];
    if (v === undefined || v === null || v === '') { if (x.required) throw new ToolError(`${x.name} is missing. ${usage(a)}`); continue; }
    args[x.name] = readArg(x, v);
  }
  const path = a.path.replace(/:([A-Za-z]+)(\*?)/g, (_m, name: string, many: string) => {
    const v = args[name];
    delete args[name];
    return many ? String(v).split('/').map(s => part(name, s)).join('/') : part(name, v);
  });
  const whose = whoUses(path);
  if (whose?.by === 'person') throw new ToolError(`Only the person can do that: ${whose.why}.`);
  if (a.method === 'GET' || a.method === 'DELETE') {
    const q = new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)]));
    return { target: q.size ? `${path}?${q}` : path };
  }
  let body: Record<string, unknown>;
  try { body = a.body ? a.body(args) : args; } catch (e) { throw new ToolError((e as Error).message); }
  return { target: path, body: { ...body, ...a.fixed } };
}

function answerText(a: UserAction, r: { status: number; text: string }): string {
  let data: unknown = null;
  try { data = JSON.parse(r.text); } catch { /* shown as it is */ }
  const error = (data as { error?: unknown } | null)?.error;
  if (r.status >= 400) throw new ToolError(typeof error === 'string' ? error : `The app answered ${r.status}.`);
  // A hidden chat is out of the chat list, so its text does not come to the AI by its id either.
  if ((data as { chat?: { hidden?: boolean } } | null)?.chat?.hidden && a.id === 'chats.read') throw new ToolError('That chat is hidden. Only the person can open it.');
  const text = data === null ? r.text : JSON.stringify(data, (_k, v) => (v === null ? undefined : v));
  return `${a.changes ? 'Done. ' : ''}${text.slice(0, MAX_ANSWER)}${text.length > MAX_ANSWER ? `\n[cut at ${MAX_ANSWER} of ${text.length} characters]` : ''}`;
}

const short = (v: unknown): string => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 120 ? `${s.slice(0, 120)}...` : s; };

export function userTools(opts: { mode?: UserToolsMode; door?: AppDoor | null; slowWaitMs?: number } = {}): AgentTool[] {
  const mode = opts.mode ?? userToolsMode();
  const call = opts.door === undefined ? door : opts.door;
  if (mode === 'off' || !call) return [];
  const list = USER_ACTIONS.filter(a => mode === 'on' || !a.changes);
  const areas = [...new Set(list.map(a => a.id.split('.')[0]))].join(', ');
  return [
    {
      name: 'app_actions', permission: 'app-look',
      description: `Find what you can do in the NeuroClaw app itself, the way the person does with its buttons. Areas: ${areas}. Then use app_do.`,
      parameters: { type: 'object', properties: { search: { type: 'string', description: 'An area, or words like "rename chat"' } }, required: ['search'] },
      async run(args, ctx) {
        const search = String(args.search ?? '').trim();
        return guarded(ctx, { tool: 'app-look', target: 'actions' }, () => {
          const area = list.filter(a => a.id.split('.')[0] === search.toLowerCase());
          const hits = area.length ? area : findActions(search, list).slice(0, 12);
          return hits.length ? hits.map(usage).join('\n') : `Nothing matches "${search}". Areas: ${areas}.`;
        });
      },
    },
    {
      name: 'app_do', permission: mode === 'on' ? 'app' : 'app-look',
      description: `Do one action app_actions found${mode === 'on' ? '. Anything that changes something asks the person first' : ' (looking only)'}.`,
      parameters: { type: 'object', properties: { action: { type: 'string', description: 'Like chats.list' }, args: { type: 'object', description: 'What it needs, like {"id": "..."}' } }, required: ['action'] },
      async run(args, ctx) {
        const id = String(args.action ?? '').trim();
        const a = list.find(x => x.id === id);
        if (!a) {
          if (USER_ACTIONS.some(x => x.id === id)) return `[not done] ${id} changes something, and that is switched off (NEUROCLAW_USER_TOOLS=on).`;
          const why = id.startsWith('/api/') ? whoUses(id) : null;
          if (why?.by === 'person') return `[not done] Only the person can do that: ${why.why}.`;
          const near = findActions(id, list).slice(0, 5);
          return `[not done] There is no action "${id}".${near.length ? ` Did you mean:\n${near.map(usage).join('\n')}` : ' Look with app_actions.'}`;
        }
        let given = args.args ?? {};
        if (typeof given === 'string') { try { given = JSON.parse(given); } catch { return '[not done] args is an object, like {"id": "..."}.'; } }
        if (typeof given !== 'object' || given === null || Array.isArray(given)) return '[not done] args is an object, like {"id": "..."}.';
        let req: ReturnType<typeof requestFor>;
        try { req = requestFor(a, given as Record<string, unknown>); } catch (e) { return `[not done] ${(e as Error).message}`; }
        const said = Object.entries(given as Record<string, unknown>).map(([k, v]) => `${k}=${short(v)}`).join(', ');
        return guarded(ctx, { tool: a.changes ? 'app' : 'app-look', target: said ? `${a.id} ${said}` : a.id, input: given }, async () => {
          const answer = call(a.method, req.target, req.body);
          if (!a.slow) return answerText(a, await answer);
          // It may need the model this very reply is using, so waiting for the end of it could wait forever.
          let timer: ReturnType<typeof setTimeout> | undefined;
          const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), opts.slowWaitMs ?? SLOW_WAIT_MS); });
          const first = await Promise.race([answer, late]).finally(() => clearTimeout(timer));
          if (first) return answerText(a, first);
          answer.catch((e: Error) => console.warn(`[app_do] ${a.id}: ${e.message}`));
          return `Started. ${a.does}: it goes on by itself and is not finished yet, so do not say it is done.`;
        });
      },
    },
  ];
}
