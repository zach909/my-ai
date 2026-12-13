/**
 * KOS in the agent tool harness: the tools that let the model work with KOS (kernal-os), each through the door KOS
 * and NeuroClaw already have for it, never around one.
 *
 *   kos_apps    the KOS apps NeuroClaw knows (kos:// addresses) and which version of the system this computer runs
 *   kos_open    open a KOS app by its address (kos://firefox, kos://kernel ...): interface/platform/kos-apps.ts openApp
 *   kos_layer   one request on one AI OS layer (os, app, gui, skill): interface/platform/ai-os-layers.ts runLayer
 *   kos_plan    write a plan for KOS's Agent Bridge app: at most eight read-only service steps, which the owner opens
 *               in Agent Bridge and which each run only after the owner's password, in KOS's own prompt
 *   kos_cli     one read-only `kos` command that asks no password (help, autonomy list, scan file ...)
 *
 * The rules this keeps, because they are KOS's rules:
 *   - KOS apps and layers run through the plugin registry, so the agent's tool gate (danger protocol, Computer Access
 *     switches, approvals) applies to every one, exactly as for POST /api/ai-os/apps and /api/ai-os/layer. Kernel
 *     commands are refused in the extension version of KOS.
 *   - An outside agent cannot act inside KOS. It can only hand over an Agent Bridge plan; KOS checks it again
 *     (apps/agent-bridge/pack_system.py check_plan, mirrored in checkKosPlan below so a bad plan is caught here
 *     first), asks the owner's password for every step, and shows the answers only to the owner: the agent gets
 *     nothing back.
 *   - `kos` commands that need the password only take it typed on a terminal, so kos_cli offers only the ones that
 *     ask none, runs them with no terminal and no input, and never passes a password.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { checkOpen, openApp, sharedKosApps, type KosApp, type KosEdition } from '../platform/kos-apps.js';
import { AI_OS_LAYERS, resolveLayerId, runLayer } from '../platform/ai-os-layers.js';
import { dataRoot } from '../platform/app-paths.js';
import { splitArgs } from './text-utils.js';
import type { AgentTool, ToolContext } from './agent-tools.js';
import type { ToolRequest } from './workbench.js';

// ── Agent Bridge plans (the same rules as KOS's apps/agent-bridge/pack_system.py) ──

/** The read-only services a plan may use, and the whole-number range of each argument. */
export const KOS_PLAN_STEPS: Readonly<Record<string, Readonly<Record<string, readonly [number, number]>>>> = {
  'system.report': {}, 'security.check': {}, 'packages.list': {}, 'audit.verify': {}, 'norestart.status': {}, 'activity.feed': { n: [1, 200] },
};
export const KOS_PLAN_MAX_STEPS = 8;
export const KOS_PLAN_MAX_BYTES = 20_000;
const PLAN_TEXT = /^[^\x00-\x1f\x7f‎‏‪-‮⁦-⁩]{1,80}$/;

export interface KosPlan { agent: string; title: string; steps: Array<{ service: string; args: Record<string, number> }> }

/** A plan, checked the way Agent Bridge checks it. Throws with the reason Agent Bridge would give. */
export function checkKosPlan(doc: unknown): KosPlan {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('a plan is an object with agent, title and steps only');
  const o = doc as Record<string, unknown>;
  if (Object.keys(o).some(k => !['agent', 'title', 'steps'].includes(k))) throw new Error('a plan is an object with agent, title and steps only');
  const title = o.title, agent = o.agent ?? 'NeuroClaw';
  if (typeof title !== 'string' || !PLAN_TEXT.test(title)) throw new Error('title: 1 to 80 plain characters');
  if (typeof agent !== 'string' || !PLAN_TEXT.test(agent)) throw new Error('agent: 1 to 80 plain characters');
  const steps = o.steps;
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > KOS_PLAN_MAX_STEPS) throw new Error(`steps: 1 to ${KOS_PLAN_MAX_STEPS}`);
  const out: KosPlan['steps'] = [];
  steps.forEach((st, i) => {
    const n = i + 1;
    if (!st || typeof st !== 'object' || Array.isArray(st) || Object.keys(st).some(k => k !== 'service' && k !== 'args')) throw new Error(`step ${n}: an object with service and args only`);
    const s = st as Record<string, unknown>;
    const name = s.service, args = s.args ?? {};
    if (typeof name !== 'string' || !(name in KOS_PLAN_STEPS)) throw new Error(`step ${n}: ${JSON.stringify(String(name).slice(0, 40))} is not a read-only service a plan may use (${Object.keys(KOS_PLAN_STEPS).join(', ')})`);
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => !(k in KOS_PLAN_STEPS[name]))) throw new Error(`step ${n}: arguments not allowed for ${name}`);
    for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
      const [lo, hi] = KOS_PLAN_STEPS[name][k];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new Error(`step ${n}: ${k} must be a whole number from ${lo} to ${hi}`);
    }
    out.push({ service: name, args: { ...(args as Record<string, number>) } });
  });
  return { agent, title, steps: out };
}

/** Where plans are written: NEUROCLAW_KOS_PLAN_DIR, else kos-plans in NeuroClaw's data folder. */
export const kosPlanDir = (env: NodeJS.ProcessEnv = process.env): string => path.resolve(env.NEUROCLAW_KOS_PLAN_DIR?.trim() || path.join(dataRoot(), 'kos-plans'));

// ── the kos command line ──

/** Read-only `kos` commands that ask no password (checked against kos/cli.py). Each entry is the words it starts with. */
export const KOS_CLI_READONLY: readonly string[][] = [
  ['help'], ['autonomy', 'list'], ['autonomy', 'actions'], ['adminslot', 'status'], ['scan', 'protected'], ['scan', 'jobs'], ['scan', 'file'], ['chip'],
];
const KOS_ARG = /^[A-Za-z0-9._/@:+=-][A-Za-z0-9._/@:+=~ -]{0,300}$/;

/** How to run `kos` on this computer: NEUROCLAW_KOS_DIR (a kernal-os checkout), ~/kernal-os, or `kos` on PATH. Null when none. */
export function findKos(env: NodeJS.ProcessEnv = process.env): { cmd: string; args: string[]; cwd?: string } | null {
  const home = env.HOME ?? '';
  for (const dir of [env.NEUROCLAW_KOS_DIR?.trim(), home && path.join(home, 'kernal-os')]) {
    if (dir && existsSync(path.join(dir, 'kos', '__main__.py'))) return { cmd: 'python3', args: ['-m', 'kos'], cwd: path.resolve(dir) };
  }
  for (const p of (env.PATH ?? '').split(path.delimiter)) {
    const f = p && path.join(p, 'kos');
    try { if (f && statSync(f).isFile()) return { cmd: f, args: [] }; } catch { /* next */ }
  }
  return null;
}

/** The words of an allowed command, or the reason it is not one. */
export function kosCliWords(command: string): { words: string[] } | { error: string } {
  const words = splitArgs(command.trim().replace(/^kos\s+/, ''));
  if (!words.length) return { error: 'No command given.' };
  if (words.some(w => !KOS_ARG.test(w))) return { error: 'That command has characters kos_cli does not pass on.' };
  const ok = KOS_CLI_READONLY.some(prefix => prefix.every((p, i) => words[i] === p));
  if (!ok) return { error: `kos_cli only runs commands that ask no password and change nothing: ${KOS_CLI_READONLY.map(p => p.join(' ')).join(', ')}. Anything else needs the owner at a terminal (KOS only takes the password typed there).` };
  return { words };
}

function runKos(kos: { cmd: string; args: string[]; cwd?: string }, words: string[], timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve) => {
    // stdin is closed, so a command that unexpectedly wants a password fails at once instead of waiting.
    const child = spawn(kos.cmd, [...kos.args, ...words], { cwd: kos.cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TERM: 'dumb' } });
    let out = '';
    const add = (b: Buffer) => { if (out.length < 20_000) out += b.toString('utf8'); };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); resolve(`Could not start kos: ${e.message}`); });
    child.on('close', (code) => { clearTimeout(timer); resolve(`${out.slice(0, 20_000).trimEnd()}\n[exit code ${code}]`.trim()); });
  });
}

// ── the tools ──

async function guarded(ctx: ToolContext, req: ToolRequest, fn: () => Promise<string> | string): Promise<string> {
  const out = await ctx.runTool<string>({ ...req, agent: req.agent ?? ctx.agent }, fn);
  const notes = out.notes.length ? `\n\n${out.notes.join('\n')}` : '';
  return out.ok ? `${out.value ?? ''}${notes}` : `[not done] ${out.error ?? 'The tool did not run.'}${notes}`;
}

/** What the KOS tools reach; the server's shared store by default, a test passes its own. */
export interface KosDeps {
  apps(): readonly KosApp[];
  edition(): KosEdition;
  kos(): { cmd: string; args: string[]; cwd?: string } | null;
  planDir(): string;
}
export const defaultKosDeps = (): KosDeps => ({
  apps: () => sharedKosApps().list(), edition: () => sharedKosApps().edition(), kos: () => findKos(), planDir: () => kosPlanDir(),
});

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));

export function kosTools(deps: KosDeps = defaultKosDeps()): AgentTool[] {
  const runner = (ctx: ToolContext) => async (tool: string, request: string) => {
    if (!ctx.plugins) return { status: 'unavailable' as const, text: 'NeuroClaw\'s plugins are not reachable here.' };
    const r = await ctx.plugins.run(tool, request);
    return { status: r.status as 'ran', text: r.text };
  };
  const tools: AgentTool[] = [
    {
      name: 'kos_apps', permission: 'kos',
      description: 'List the KOS apps (kos:// addresses) and whether this computer runs the extension or system version of KOS.',
      parameters: { type: 'object', properties: {} },
      async run(_a, ctx) {
        return guarded(ctx, { tool: 'kos', target: 'apps' }, () => {
          const edition = deps.edition();
          const lines = deps.apps().map(a => `kos://${a.id}  ${a.name}  (${a.scope}${checkOpen(a, edition).ok ? '' : ', not openable here'})`);
          return [`KOS version on this computer: ${edition}`, ...lines, 'Any program on this computer can also be opened by name: kos://NAME.'].join('\n');
        });
      },
    },
    {
      name: 'kos_open', permission: 'kos',
      description: 'Open a KOS app by its address, like kos://firefox or kos://kernel. Each of its steps goes through NeuroClaw\'s tool gate.',
      parameters: { type: 'object', properties: { address: { type: 'string', description: 'kos://NAME' } }, required: ['address'] },
      async run(a, ctx) {
        const address = str(a.address).trim();
        return guarded(ctx, { tool: 'kos', target: `open ${address}` }, async () => {
          const r = await openApp(address, { apps: deps.apps(), edition: deps.edition(), run: runner(ctx) });
          return [`[${r.status}] ${r.text}`, ...r.steps.map(s => `- ${s.layer}: ${s.request} -> [${s.status}] ${s.text.slice(0, 400)}`)].join('\n');
        });
      },
    },
    {
      name: 'kos_layer', permission: 'kos',
      description: `One request on one AI OS layer: ${AI_OS_LAYERS.map(l => `${l.id} (${l.label})`).join(', ')}. Goes through NeuroClaw's tool gate; risky ones wait for the owner.`,
      parameters: { type: 'object', properties: { layer: { type: 'string', enum: [...AI_OS_LAYERS.map(l => l.id), 'kernel'] }, request: { type: 'string', description: 'What to do, in plain words or a command' } }, required: ['layer', 'request'] },
      async run(a, ctx) {
        const layer = str(a.layer), request = str(a.request);
        return guarded(ctx, { tool: 'kos', target: `layer ${layer}` }, async () => {
          if (resolveLayerId(layer) === 'os' && deps.edition() !== 'system') return '[refused] Kernel commands are closed in the extension version of KOS. The owner can switch this computer to the system version.';
          const r = await runLayer(layer, request, runner(ctx));
          return `[${r.status}] ${r.text}`;
        });
      },
    },
    {
      name: 'kos_plan', permission: 'kos',
      description: `Write a plan for KOS's Agent Bridge app: 1 to ${KOS_PLAN_MAX_STEPS} read-only steps from ${Object.keys(KOS_PLAN_STEPS).join(', ')} (activity.feed takes n from 1 to 200). The owner opens it in Agent Bridge and every step runs only with their password; you get no results back.`,
      parameters: {
        type: 'object', required: ['title', 'steps'],
        properties: {
          title: { type: 'string', description: 'What the plan is for, at most 80 characters' },
          steps: { type: 'array', description: 'Steps like {"service": "security.check"} or {"service": "activity.feed", "args": {"n": 10}}', items: { type: 'object' } },
        },
      },
      async run(a, ctx) {
        let plan: KosPlan;
        try { plan = checkKosPlan({ agent: 'NeuroClaw', title: str(a.title).slice(0, 80), steps: a.steps }); } catch (e) { return `[not done] Agent Bridge would refuse this plan: ${(e as Error).message}`; }
        const text = JSON.stringify(plan, null, 2);
        if (Buffer.byteLength(text) > KOS_PLAN_MAX_BYTES) return `[not done] A plan is at most ${KOS_PLAN_MAX_BYTES} bytes.`;
        const dir = deps.planDir();
        const slug = plan.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'plan';
        const file = path.join(dir, `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${slug}.json`);
        return guarded(ctx, { tool: 'kos', target: `plan ${file}` }, () => {
          mkdirSync(dir, { recursive: true });
          writeFileAtomic(file, text + '\n');
          return [`Wrote the plan to ${file}.`, `For the owner: open Agent Bridge in KOS, press o and give that path. Each of the ${plan.steps.length} step(s) asks the password; the answers are shown only to the owner.`].join('\n');
        });
      },
    },
  ];
  if (deps.kos()) {
    tools.push({
      name: 'kos_cli', permission: 'kos',
      description: `Run one read-only kos command that asks no password: ${KOS_CLI_READONLY.map(p => p.join(' ')).join(', ')} (scan file takes a path).`,
      parameters: { type: 'object', properties: { command: { type: 'string', description: 'For example "autonomy list" or "scan file ~/Downloads/x.zip"' } }, required: ['command'] },
      async run(a, ctx) {
        const w = kosCliWords(str(a.command));
        if ('error' in w) return `[not done] ${w.error}`;
        const kos = deps.kos();
        if (!kos) return '[not done] KOS is not installed here (set NEUROCLAW_KOS_DIR to a kernal-os folder).';
        return guarded(ctx, { tool: 'kos', target: `cli ${w.words.join(' ')}` }, () => runKos(kos, w.words));
      },
    });
  }
  return tools;
}
