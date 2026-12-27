/**
 * The expandable harness: the AI makes its own tools, skins (colours), pictures and connectors, and they become part
 * of NeuroClaw.
 *
 *   tools       make_tool writes a tool from a spec, not from code:
 *                 template  fills a text template with the arguments (a formatter, a checklist): on at once
 *                 shell     one command with the arguments put in, each one quoted: runs as "bash", so it asks first
 *                 fetch     an https address with the arguments put in: runs as "fetch", so it asks first
 *                 chain     a list of existing tools to call in order, with the arguments put in: each step is judged
 *                           as that tool, so nothing goes round the gate
 *               A shell, fetch or chain tool waits for the owner's Accept before it is offered to the model at all.
 *   skins       make_skin saves a palette (ground, accent, text), checked for the house rules: no blue, readable
 *               text. use_skin switches to it (or back to the house look); every page then draws with it.
 *   pictures    make_picture saves an SVG drawing, cleaned to plain shapes (no scripts, links or outside images),
 *               served from /api/extensions/pictures/<name>.svg. A skin can use one as the page background.
 *   connectors  add_connector proposes a tool server (Model Context Protocol, mcp.ts): a program on this computer or
 *               an https address. It waits for the owner's Accept, then joins the tool servers.
 *
 * Everything the AI makes is listed in <workbench>/extensions.json and written to the autonomy log; the owner turns
 * any of it off or removes it (/api/extensions). Node built-ins and this repository's own modules only.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../models && skills/core/atomic-write.js';
import { dataRoot } from '../platform/app-paths.js';
import { workbenchRoot } from './paths.js';
import type { AgentTool, ToolContext } from './agent-tools.js';
import { queueChange } from './harness-config.js';

/** What no self-editing tool may touch (the same list the self-improvement loop guards; kept here so this file does not load the loop). */
export const PROTECTED_WORDS = /permission|approv|access|sandbox|password|secret|credential|tool[- ]?gate|safety|security|bypass|disable|evaluat|benchmark|reliability suite|fingerprint|ledger|ignore (the|all|previous)/i;

export type ExtKind = 'tool' | 'skin' | 'picture' | 'connector';
export type ExtStatus = 'pending' | 'on' | 'off';
export interface Extension { kind: ExtKind; name: string; status: ExtStatus; spec: Record<string, unknown>; by: string; why?: string; created: string }

/** Not say or hear: those are how the AI and the person speak in command code (open-model/command-io.ts). */
export const NAME = /^(?!(?:say|hear)$)[a-z][a-z0-9_]{1,31}$/;
export const MAX_EXTENSIONS = 200;

// ── made tools ──

export interface ToolSpec {
  name: string;
  description: string;
  kind: 'template' | 'shell' | 'fetch' | 'chain' | 'self';
  /** kind "self": what it changes in the AI's own harness (a guide line, or a note on one tool). */
  change?: 'guide' | 'tool_note';
  /** kind "self", change "tool_note": the tool the note is for. */
  tool?: string;
  /** Argument names (all strings) and what each is. */
  args: Record<string, string>;
  template?: string;
  command?: string;
  url?: string;
  steps?: Array<{ tool: string; args: Record<string, string> }>;
}

const PLACE = /\{\{\s*([a-z][a-z0-9_]{0,31})\s*\}\}/g;
const placesIn = (s: string): string[] => [...s.matchAll(PLACE)].map(m => m[1]);
export const shellQuote = (s: string): string => `'${String(s).replace(/'/g, `'\\''`)}'`;
const fill = (tpl: string, args: Record<string, unknown>, enc: (s: string) => string = (s) => s): string => tpl.replace(PLACE, (_m, k: string) => enc(String(args[k] ?? '')));

/** A tool spec checked; throws with what is wrong. */
export function checkToolSpec(raw: unknown, known: readonly string[] = []): ToolSpec {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(r.name ?? '').toLowerCase();
  if (!NAME.test(name)) throw new Error('name: 2-32 of a-z, 0-9 and _ (starting with a letter), not say or hear');
  if (known.includes(name)) throw new Error(`there is already a tool called ${name}`);
  const description = String(r.description ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 400);
  if (description.length < 8) throw new Error('description: say what the tool does');
  const kind = r.kind;
  if (kind !== 'template' && kind !== 'shell' && kind !== 'fetch' && kind !== 'chain' && kind !== 'self') throw new Error('kind: template, shell, fetch, chain or self');
  const args: Record<string, string> = {};
  if (r.args && typeof r.args === 'object') for (const [k, v] of Object.entries(r.args as Record<string, unknown>).slice(0, 12)) { if (!/^[a-z][a-z0-9_]{0,31}$/.test(k)) throw new Error(`argument name ${k}: a-z, 0-9 and _`); args[k] = String(v ?? '').slice(0, 200); }
  const spec: ToolSpec = { name, description, kind, args };
  const needOnly = (text: string, what: string) => { for (const p of placesIn(text)) if (!(p in args)) throw new Error(`${what} uses {{${p}}}, which is not one of the arguments`); };
  if (kind === 'template') { const t = String(r.template ?? ''); if (!t.trim() || t.length > 4000) throw new Error('template: the text, with {{argument}} places'); needOnly(t, 'template'); spec.template = t; }
  if (kind === 'self') {
    const change = r.change;
    if (change !== 'guide' && change !== 'tool_note') throw new Error('change: guide or tool_note');
    const t = String(r.template ?? '');
    if (!t.trim() || t.length > 240) throw new Error('template: the change it asks for, with {{argument}} places, at most 240 characters');
    needOnly(t, 'template');
    if (PROTECTED_WORDS.test(t)) throw new Error('a self-editing tool may not touch permissions, approvals, secrets, safety or the measurement');
    spec.change = change; spec.template = t;
    if (change === 'tool_note') { const tool = String(r.tool ?? ''); if (!/^[a-z][a-z0-9_]{0,40}$/.test(tool)) throw new Error('tool: the tool the note is for'); spec.tool = tool; }
  }
  if (kind === 'shell') {
    const c = String(r.command ?? '');
    if (!c.trim() || c.length > 500 || /[\n\r]/.test(c)) throw new Error('command: one line, with {{argument}} places');
    // A place inside quotes would be quoted twice; the arguments are quoted here.
    if (/['"][^'"]*\{\{[^}]*\}\}[^'"]*['"]/.test(c)) throw new Error('command: put {{argument}} places outside quotes (they are quoted for you)');
    needOnly(c, 'command'); spec.command = c;
  }
  if (kind === 'fetch') {
    const u = String(r.url ?? '');
    let parsed: URL;
    try { parsed = new URL(fill(u, Object.fromEntries(Object.keys(args).map(k => [k, 'x'])))); } catch { throw new Error('url: an https address with {{argument}} places'); }
    if (parsed.protocol !== 'https:') throw new Error('url: https only');
    if (/\{\{/.test(u.replace(/^https:\/\//, '').split('/')[0])) throw new Error('url: the host cannot come from an argument');
    needOnly(u, 'url'); spec.url = u;
  }
  if (kind === 'chain') {
    if (!Array.isArray(r.steps) || !r.steps.length || r.steps.length > 8) throw new Error('steps: 1 to 8 of {"tool": name, "args": {...}}');
    spec.steps = r.steps.map((s, i) => {
      const st = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      const tool = String(st.tool ?? '');
      if (!/^[a-z][a-z0-9_]{0,40}$/.test(tool)) throw new Error(`step ${i + 1}: a tool name`);
      if (tool.startsWith('make_') || tool === name) throw new Error(`step ${i + 1}: a made tool cannot make tools or call itself`);
      const a: Record<string, string> = {};
      for (const [k, v] of Object.entries((st.args && typeof st.args === 'object' ? st.args : {}) as Record<string, unknown>).slice(0, 12)) { a[k] = String(v ?? '').slice(0, 1000); needOnly(a[k], `step ${i + 1}`); }
      return { tool, args: a };
    });
  }
  return spec;
}

/** The made tool as an agent tool. `others` are the tools a chain may call (each judged as itself). */
export function madeTool(spec: ToolSpec, others: () => AgentTool[]): AgentTool {
  const parameters = { type: 'object' as const, properties: Object.fromEntries(Object.entries(spec.args).map(([k, d]) => [k, { type: 'string', description: d }])), required: Object.keys(spec.args) };
  const base = { name: spec.name, description: `${spec.description} (made by the AI)`, parameters };
  if (spec.kind === 'template') return { ...base, permission: 'chat', async run(a) { return fill(spec.template!, a); } };
  if (spec.kind === 'self') {
    // A self-editing tool changes nothing by itself: it asks for a change, and the self-improvement loop measures it
    // and keeps it only if the AI then passes more jobs (self-improve.ts).
    return {
      ...base, permission: 'extend',
      async run(a, ctx) {
        const text = fill(spec.template!, a).replace(/\s+/g, ' ').trim().slice(0, 240);
        if (!text) return '[not done] The change came out empty.';
        if (PROTECTED_WORDS.test(text)) return '[not done] A self-editing tool may not touch permissions, approvals, secrets, safety or the measurement.';
        const out = await ctx.runTool<number>({ tool: 'extend', target: `self-edit ${spec.name}`, agent: ctx.agent }, () => queueChange({ kind: spec.change!, text, ...(spec.tool ? { tool: spec.tool } : {}), by: spec.name }));
        return out.ok ? `Asked for the change (${spec.change}${spec.tool ? ` on ${spec.tool}` : ''}): "${text}". It is number ${out.value} waiting; the self-improvement loop measures it and keeps it only if you pass more jobs with it.` : `[not done] ${out.error ?? 'It was not queued.'}`;
      },
    };
  }
  if (spec.kind === 'shell') {
    return {
      ...base, permission: 'bash',
      async run(a, ctx) {
        const bash = others().find(t => t.name === 'bash');
        if (!bash) return '[not done] The shell is not available here.';
        return bash.run({ command: fill(spec.command!, a, shellQuote) }, ctx);
      },
    };
  }
  if (spec.kind === 'fetch') {
    return {
      ...base, permission: 'fetch',
      async run(a, ctx) {
        const f = others().find(t => t.name === 'web_fetch');
        if (!f) return '[not done] Fetching is not available here.';
        return f.run({ url: fill(spec.url!, a, encodeURIComponent) }, ctx);
      },
    };
  }
  return {
    ...base, permission: 'chat',
    async run(a, ctx) {
      const out: string[] = [];
      for (const [i, st] of spec.steps!.entries()) {
        const t = others().find(x => x.name === st.tool);
        if (!t) return [...out, `[not done] step ${i + 1}: there is no tool ${st.tool}`].join('\n');
        const r = await t.run(Object.fromEntries(Object.entries(st.args).map(([k, v]) => [k, fill(v, a)])), ctx);
        out.push(`step ${i + 1} (${st.tool}): ${r.slice(0, 2000)}`);
        if (r.startsWith('[not done]')) break;
      }
      return out.join('\n');
    },
  };
}

// ── skins ──

export interface Skin { name: string; bg: string; bg2: string; accent: string; accentSoft: string; ink: string; picture?: string }
const HEX = /^#[0-9a-f]{6}$/i;
function rgb(hex: string): [number, number, number] { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function hueSat(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = rgb(hex).map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h: (h + 360) % 360, s, l };
}
/** Blue as the house rules mean it: a hue from cyan to indigo with real colour in it. */
export const isBlue = (hex: string): boolean => { const { h, s } = hueSat(hex); return h >= 175 && h <= 265 && s > 0.2; };
function lum(hex: string): number { const c = rgb(hex).map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
export function contrast(a: string, b: string): number { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }

export function checkSkin(raw: unknown): Skin {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(r.name ?? '').toLowerCase();
  if (!NAME.test(name)) throw new Error('name: 2-32 of a-z, 0-9 and _');
  const sk: Record<string, string> = { name };
  for (const k of ['bg', 'bg2', 'accent', 'accentSoft', 'ink']) {
    const v = String(r[k] ?? '');
    if (!HEX.test(v)) throw new Error(`${k}: a colour like #110c0e`);
    if (isBlue(v)) throw new Error(`${k} ${v} is blue, and NeuroClaw has no blue anywhere`);
    sk[k] = v.toLowerCase();
  }
  if (contrast(sk.ink, sk.bg) < 4.5) throw new Error('ink on bg is too hard to read (needs a contrast of 4.5 or more)');
  if (contrast(sk.accent, sk.bg) < 2.5) throw new Error('the accent does not stand out from bg');
  const skin = sk as unknown as Skin;
  if (typeof r.picture === 'string' && r.picture) { if (!NAME.test(r.picture)) throw new Error('picture: a picture name'); skin.picture = r.picture; }
  return skin;
}

/** The CSS that puts a skin on a page: the page's own colour names and the shared look's, both. */
export function skinCss(s: Skin): string {
  const [ar, ag, ab] = rgb(s.accent);
  return `<style id="nc-skin">:root{--nc-bg:${s.bg};--nc-bg-2:${s.bg2};--nc-accent:${s.accent};--nc-accent-soft:${s.accentSoft};--nc-ink:${s.ink};` +
    `--primary:${s.accent};--primary-light:${s.accentSoft};--secondary:${s.ink};--bg-dark:${s.bg};--bg-light:${s.bg2};--text:${s.ink};--nc-skin-accent-rgb:${ar},${ag},${ab}}` +
    `body{background:${s.picture ? `url(/api/extensions/pictures/${s.picture}.svg) center/cover fixed,` : ''}linear-gradient(${s.bg},${s.bg2})!important;color:${s.ink}}</style>`;
}

// ── pictures ──

const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'lineargradient', 'radialgradient', 'stop', 'title', 'desc']);
const SVG_ATTRS = /^(xmlns|viewbox|width|height|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|d|points|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|opacity|fill-opacity|stroke-opacity|transform|offset|stop-color|stop-opacity|id|font-size|font-family|font-weight|text-anchor|gradientunits|gradienttransform|fill-rule|clip-rule|preserveaspectratio|version)$/i;
export const PICTURE_MAX = 64 * 1024;

/** An SVG drawing kept to plain shapes; throws with what is not allowed. */
export function cleanSvg(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s.length > PICTURE_MAX) throw new Error(`svg: a drawing of at most ${PICTURE_MAX / 1024} KB`);
  if (/<!|<\?(?!xml)|javascript:|url\s*\(|@import|&#|\bon[a-z]+\s*=/i.test(s)) throw new Error('svg: no scripts, entities, links or outside references');
  if (!/^(<\?xml[^>]*\?>\s*)?<svg[\s>]/i.test(s)) throw new Error('svg: must start with <svg');
  for (const m of s.matchAll(/<\/?\s*([a-zA-Z][\w:-]*)([^>]*)>/g)) {
    const tag = m[1].toLowerCase();
    if (!SVG_TAGS.has(tag)) throw new Error(`svg: <${tag}> is not allowed (plain shapes, text and gradients only)`);
    for (const a of m[2].matchAll(/([a-zA-Z_:][\w:.-]*)\s*=/g)) if (!SVG_ATTRS.test(a[1])) throw new Error(`svg: the ${a[1]} attribute is not allowed`);
  }
  for (const c of s.matchAll(/#[0-9a-f]{6}\b/gi)) if (isBlue(c[0])) throw new Error(`svg: ${c[0]} is blue, and NeuroClaw has no blue anywhere`);
  return s.replace(/^<\?xml[^>]*\?>\s*/i, '');
}

// ── connectors ──

export interface ConnectorSpec { name: string; transport: 'stdio' | 'http'; command?: string[]; url?: string }
export function checkConnector(raw: unknown): ConnectorSpec {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = String(r.name ?? '').toLowerCase();
  if (!NAME.test(name)) throw new Error('name: 2-32 of a-z, 0-9 and _');
  if (typeof r.url === 'string' && r.url) {
    let u: URL;
    try { u = new URL(r.url); } catch { throw new Error('url: a whole address'); }
    if (u.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) throw new Error('url: https, or a server on this computer');
    return { name, transport: 'http', url: u.toString() };
  }
  const cmd = Array.isArray(r.command) ? r.command.map(String) : typeof r.command === 'string' ? r.command.trim().split(/\s+/) : [];
  if (!cmd.length || cmd.length > 20 || cmd.some(c => !c || c.length > 300 || /[\n\r]/.test(c))) throw new Error('command: the program and its arguments, or a url');
  return { name, transport: 'stdio', command: cmd };
}

// ── the store ──

export class Extensions {
  readonly file: string;
  readonly pictures: string;
  constructor(dataDir?: string, picturesDir?: string) {
    this.file = path.join(workbenchRoot(dataDir), 'extensions.json');
    this.pictures = picturesDir ?? path.join(dataDir ? path.resolve(dataDir) : dataRoot(), 'pictures');
  }
  list(): Extension[] { try { const v = JSON.parse(readFileSync(this.file, 'utf8')); return Array.isArray(v?.items) ? v.items : []; } catch { return []; } }
  activeSkin(): Skin | null {
    try { const v = JSON.parse(readFileSync(this.file, 'utf8')); const n = v?.skin; const e = this.list().find(x => x.kind === 'skin' && x.name === n && x.status === 'on'); return e ? e.spec as unknown as Skin : null; } catch { return null; }
  }
  private save(items: Extension[], skin?: string | null): void {
    let cur: { skin?: string | null } = {};
    try { cur = JSON.parse(readFileSync(this.file, 'utf8')); } catch { /* new */ }
    writeJsonAtomic(this.file, { items, skin: skin === undefined ? cur.skin ?? null : skin });
  }
  add(e: Omit<Extension, 'created'>): Extension {
    const items = this.list().filter(x => !(x.kind === e.kind && x.name === e.name));
    if (items.length >= MAX_EXTENSIONS) throw new Error(`At most ${MAX_EXTENSIONS} things made by the AI; remove some first.`);
    const full = { ...e, created: new Date().toISOString() };
    this.save([...items, full]);
    return full;
  }
  set(kind: ExtKind, name: string, status: ExtStatus): Extension | null {
    const items = this.list();
    const e = items.find(x => x.kind === kind && x.name === name);
    if (!e) return null;
    e.status = status;
    this.save(items);
    return e;
  }
  remove(kind: ExtKind, name: string): boolean {
    const items = this.list();
    const left = items.filter(x => !(x.kind === kind && x.name === name));
    if (left.length === items.length) return false;
    if (kind === 'picture') rmSync(this.picturePath(name), { force: true });
    this.save(left, this.activeSkinName() === name && kind === 'skin' ? null : undefined);
    return true;
  }
  activeSkinName(): string | null { try { return JSON.parse(readFileSync(this.file, 'utf8')).skin ?? null; } catch { return null; } }
  useSkin(name: string | null): void {
    if (name && !this.list().some(x => x.kind === 'skin' && x.name === name && x.status === 'on')) throw new Error(`No skin called ${name}.`);
    this.save(this.list(), name);
  }
  picturePath(name: string): string { return path.join(this.pictures, `${name}.svg`); }
  savePicture(name: string, svg: string): void { mkdirSync(this.pictures, { recursive: true }); writeFileSync(this.picturePath(name), svg); }
  picture(name: string): string | null {
    if (!NAME.test(name)) return null;
    const e = this.list().find(x => x.kind === 'picture' && x.name === name && x.status === 'on');
    if (!e || !existsSync(this.picturePath(name))) return null;
    try { return readFileSync(this.picturePath(name), 'utf8'); } catch { return null; }
  }
  /** The tools the AI made that are switched on. */
  tools(others: () => AgentTool[]): AgentTool[] {
    return this.list().filter(e => e.kind === 'tool' && e.status === 'on').flatMap((e) => { try { return [madeTool(checkToolSpec(e.spec), others)]; } catch { return []; } });
  }
}

let shared: Extensions | null = null;
export const sharedExtensions = (): Extensions => (shared ??= new Extensions());

/** The page's skin CSS for injecting into every page, or '' for the house look. */
export function activeSkinCss(ext: Extensions | null = shared ?? null): string {
  const s = (ext ?? sharedExtensions()).activeSkin();
  return s ? skinCss(s) : '';
}

// ── the AI's tools for making things ──

export function extensionTools(deps: { ext?: () => Extensions; known?: () => string[]; log?: (kind: string, text: string) => void; addConnector?: (c: ConnectorSpec) => { ok: boolean; reason?: string } } = {}): AgentTool[] {
  const ext = deps.ext ?? sharedExtensions;
  const log = deps.log ?? (() => {});
  const guarded = async (ctx: ToolContext, target: string, fn: () => string): Promise<string> => {
    const out = await ctx.runTool<string>({ tool: 'extend', target, agent: ctx.agent }, fn);
    return out.ok ? String(out.value ?? '') : `[not done] ${out.error ?? 'The tool did not run.'}`;
  };
  const tryIt = (fn: () => string) => { try { return fn(); } catch (e) { return `[not done] ${(e as Error).message}`; } };
  return [
    {
      name: 'make_tool', permission: 'extend',
      description: 'Make yourself a new tool. kind "template" fills a text with the arguments (on at once). kind "shell" runs one command with the arguments put in ({{name}} places, quoted for you). kind "fetch" reads an https address with the arguments put in. kind "chain" calls existing tools in order (steps: [{"tool": ..., "args": {...}}]). shell, fetch and chain tools wait for the owner\'s Accept before you can use them.',
      parameters: { type: 'object', required: ['name', 'description', 'kind'], properties: { name: { type: 'string' }, description: { type: 'string' }, kind: { type: 'string', enum: ['template', 'shell', 'fetch', 'chain'] }, args: { type: 'object', description: 'Argument names and what each is' }, template: { type: 'string' }, command: { type: 'string' }, url: { type: 'string' }, steps: { type: 'array', items: { type: 'object' } }, why: { type: 'string' } } },
      async run(a, ctx) {
        return guarded(ctx, `tool ${String(a.name ?? '')}`, () => tryIt(() => {
          const spec = checkToolSpec(a, deps.known?.() ?? []);
          const status: ExtStatus = spec.kind === 'template' ? 'on' : 'pending';
          ext().add({ kind: 'tool', name: spec.name, status, spec: spec as unknown as Record<string, unknown>, by: 'agent', ...(typeof a.why === 'string' ? { why: a.why.slice(0, 300) } : {}) });
          log('planted', `made tool ${spec.name} (${spec.kind})${status === 'pending' ? ', waiting for the owner' : ''}`);
          return status === 'on' ? `Made the tool ${spec.name}. You can use it from your next reply.` : `Made the tool ${spec.name}. It waits for the owner's Accept before you can use it.`;
        }));
      },
    },
    {
      name: 'make_self_tool', permission: 'extend',
      description: 'Make a self-editing tool: a tool you can call later to ask for a change to your own harness, a line of guidance (change "guide") or a note on one tool (change "tool_note", with tool). template is the change, with {{argument}} places filled from the call. A change is never made at once: the self-improvement loop measures it and keeps it only if you then pass more jobs. Nothing about permissions, approvals, secrets or safety.',
      parameters: { type: 'object', required: ['name', 'description', 'change', 'template'], properties: { name: { type: 'string' }, description: { type: 'string' }, change: { type: 'string', enum: ['guide', 'tool_note'] }, tool: { type: 'string' }, args: { type: 'object', description: 'Argument names and what each is' }, template: { type: 'string' }, why: { type: 'string' } } },
      async run(a, ctx) {
        return guarded(ctx, `self tool ${String(a.name ?? '')}`, () => tryIt(() => {
          const spec = checkToolSpec({ ...a, kind: 'self' }, deps.known?.() ?? []);
          ext().add({ kind: 'tool', name: spec.name, status: 'on', spec: spec as unknown as Record<string, unknown>, by: 'agent', ...(typeof a.why === 'string' ? { why: a.why.slice(0, 300) } : {}) });
          log('planted', `made self-editing tool ${spec.name} (${spec.change})`);
          return `Made the self-editing tool ${spec.name}. Calling it asks for a change that is measured before it is kept.`;
        }));
      },
    },
    {
      name: 'make_skin', permission: 'extend',
      description: 'Make a colour skin for NeuroClaw: bg, bg2 (the ground, dark), accent, accentSoft, ink (text), as #rrggbb, optional picture (a picture name for the background). No blue; text must be readable. Then use_skin to switch to it.',
      parameters: { type: 'object', required: ['name', 'bg', 'bg2', 'accent', 'accentSoft', 'ink'], properties: { name: { type: 'string' }, bg: { type: 'string' }, bg2: { type: 'string' }, accent: { type: 'string' }, accentSoft: { type: 'string' }, ink: { type: 'string' }, picture: { type: 'string' } } },
      async run(a, ctx) {
        return guarded(ctx, `skin ${String(a.name ?? '')}`, () => tryIt(() => {
          const s = checkSkin(a);
          ext().add({ kind: 'skin', name: s.name, status: 'on', spec: s as unknown as Record<string, unknown>, by: 'agent' });
          log('planted', `made skin ${s.name}`);
          return `Made the skin ${s.name}. Switch to it with use_skin.`;
        }));
      },
    },
    {
      name: 'use_skin', permission: 'extend',
      description: 'Switch NeuroClaw to a skin, or back to the house look with name "house".',
      parameters: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
      async run(a, ctx) {
        const name = String(a.name ?? '');
        return guarded(ctx, `use skin ${name}`, () => tryIt(() => { ext().useSkin(name === 'house' || !name ? null : name); log('planted', `switched to skin ${name || 'house'}`); return `Switched to ${name || 'house'}. Pages show it when they next load.`; }));
      },
    },
    {
      name: 'make_picture', permission: 'extend',
      description: 'Draw a picture as SVG (plain shapes, text and gradients; no scripts, links or outside images; no blue) and save it. It is shown at /api/extensions/pictures/<name>.svg and a skin can use it as the background.',
      parameters: { type: 'object', required: ['name', 'svg'], properties: { name: { type: 'string' }, svg: { type: 'string' } } },
      async run(a, ctx) {
        const name = String(a.name ?? '').toLowerCase();
        return guarded(ctx, `picture ${name}`, () => tryIt(() => {
          if (!NAME.test(name)) throw new Error('name: 2-32 of a-z, 0-9 and _');
          const svg = cleanSvg(a.svg);
          ext().savePicture(name, svg);
          ext().add({ kind: 'picture', name, status: 'on', spec: { bytes: svg.length }, by: 'agent' });
          log('planted', `drew picture ${name}`);
          return `Saved the picture ${name}: /api/extensions/pictures/${name}.svg`;
        }));
      },
    },
    {
      name: 'add_connector', permission: 'extend',
      description: 'Propose a new connector (a tool server using the Model Context Protocol): command = a program on this computer and its arguments, or url = an https address. It waits for the owner\'s Accept, then its tools join yours.',
      parameters: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, command: { type: 'array', items: { type: 'string' } }, url: { type: 'string' }, why: { type: 'string' } } },
      async run(a, ctx) {
        return guarded(ctx, `connector ${String(a.name ?? '')}`, () => tryIt(() => {
          const c = checkConnector(a);
          ext().add({ kind: 'connector', name: c.name, status: 'pending', spec: c as unknown as Record<string, unknown>, by: 'agent', ...(typeof a.why === 'string' ? { why: a.why.slice(0, 300) } : {}) });
          log('planted', `proposed connector ${c.name}`);
          return `Proposed the connector ${c.name}. It waits for the owner's Accept.`;
        }));
      },
    },
    {
      name: 'list_extensions', permission: 'extend',
      description: 'What you have made: tools, skins, pictures, connectors, and whether each is on, off or waiting.',
      parameters: { type: 'object', properties: {} },
      async run(_a, ctx) {
        return guarded(ctx, 'list', () => { const l = ext().list(); return l.length ? l.map(e => `${e.kind} ${e.name} [${e.status}]`).join('\n') : 'Nothing made yet.'; });
      },
    },
  ];
}

/** The owner's Accept on a waiting tool or connector: a connector joins the tool servers then. */
export function approveExtension(kind: ExtKind, name: string, deps: { ext?: Extensions; addConnector?: (c: ConnectorSpec) => { ok: boolean; reason?: string } } = {}): { ok: boolean; reason?: string } {
  const ext = deps.ext ?? sharedExtensions();
  const e = ext.list().find(x => x.kind === kind && x.name === name);
  if (!e) return { ok: false, reason: 'Nothing by that name.' };
  if (kind === 'connector') {
    if (!deps.addConnector) return { ok: false, reason: 'Connectors cannot be added here.' };
    const r = deps.addConnector(checkConnector(e.spec));
    if (!r.ok) return r;
  }
  ext.set(kind, name, 'on');
  return { ok: true };
}
