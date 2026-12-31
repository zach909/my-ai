/**
 * Zach's 13 commands (Dec 25), as tools the AI can run. Each has its own drawn icon (core/bun-commands.ts,
 * command-icons.ts) and its own neurons (plugins/runtime-commands.ts, docs/RUNTIME_COMMANDS.md).
 *
 *   core runtime      load_executable  initialize_engine  parse_and_transpile  manage_memory  handle_system_calls
 *                     resolve_modules
 *   text box, files   open_binary_stream  render_viewport  move_cursor  scroll_page  search_pattern  toggle_view_mode
 *                     overwrite_and_save
 *
 * Off by default (AGENTS.md: more tools is more for a small model to read): NEUROCLAW_RUNTIME_COMMANDS=on.
 * Reading a file, writing one and opening a connection ask the same permissions as read_file, edit_file and web_fetch.
 * Nothing here runs the programs or code it is given. Node built-ins and this repository only.
 */
import { closeSync, constants, openSync, realpathSync, writeSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { connect, isIP } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { bytesFrom, hexOffset, sharedByteFiles, MAX_OVERWRITE, MAX_PATTERN, MAX_ROWS, VIEW_MODES, type ByteView, type ViewMode } from '../../models && skills/core/byte-view.js';
import { sharedRuntimeEngine } from '../../models && skills/core/runtime-engine.js';
import type { ProgramInfo } from '../../models && skills/core/program-file.js';
import { guarded, isPrivateAddress, READ_FILE, resolvePath, targetOf, ToolError, type AgentTool, type ToolContext } from './agent-tools.js';
import { assertEgress } from './netguard.js';
import { redactSecrets } from './passwords.js';
import type { ToolSpec } from './tool-protocol.js';

export const runtimeCommandsOn = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_RUNTIME_COMMANDS ?? '').trim());

type Props = ToolSpec['parameters']['properties'];
const obj = (properties: Props, required: string[] = []): ToolSpec['parameters'] => ({ type: 'object', properties, required });
const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const whole = (v: unknown, name: string): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new ToolError(`${name} must be a whole number.`);
  return n;
};
const size = (n: number): string => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const ms = (n: number): string => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`;

/** A path as the rules see it, when the workspace itself is reached through a link too. */
function targetFor(ctx: ToolContext, real: string): string {
  try { return targetOf(realpathSync(ctx.root), real); } catch { return targetOf(ctx.root, real); }
}
const reading = (ctx: ToolContext, abs: string, fn: () => Promise<string>) => guarded(ctx, { tool: 'read', target: targetOf(ctx.root, abs) }, fn);
/** The engine's own work: it holds a bounded amount of memory and changes nothing outside itself. */
const inEngine = (ctx: ToolContext, target: string, fn: () => Promise<string>) => guarded(ctx, { tool: 'runtime', target }, fn);

// ── core runtime ──

function programText(i: ProgramInfo): string {
  const head = `${i.format} ${i.kind}${i.bits ? `, ${i.bits}-bit` : ''}, ${i.machine}`;
  const parts = i.segments.map(s => `  ${s.flags}  file ${hexOffset(s.offset)} -> memory ${hexOffset(s.address)}  ${size(s.fileSize)}${s.flags.includes('x') ? '  (machine code)' : ''}`);
  return [head, i.entry ? `Starts at address ${hexOffset(i.entry)}.` : '', parts.length ? `Loaded parts:\n${parts.join('\n')}` : ''].filter(Boolean).join('\n');
}

export const LOAD_EXECUTABLE: AgentTool = {
  name: 'load_executable', permission: 'runtime',
  description: 'Load Executable: read a compiled program from disk into memory and say what it is (machine, start address, machine-code parts). It is not run. Free it with manage_memory.',
  parameters: obj({ path: { type: 'string', description: 'The program file' } }, ['path']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path);
    return reading(ctx, abs, async () => {
      const r = await sharedRuntimeEngine().call('load', { path: abs });
      return `Loaded ${targetOf(ctx.root, abs)} into memory as block ${r.block}: ${size(r.bytes)} in ${ms(r.ms)}.\n${programText(r.info)}\nsha256 ${r.sha256}`;
    });
  },
};

export const INITIALIZE_ENGINE: AgentTool = {
  name: 'initialize_engine', permission: 'runtime',
  description: 'Initialize Engine: start the JavaScript engine (JavaScriptCore, in Bun) with its memory allocator and event loop, or stop it, or see how it is.',
  parameters: obj({ action: { type: 'string', enum: ['start', 'status', 'stop'], description: 'start when left out' } }),
  async run(a, ctx) {
    const action = str(a.action) || 'start';
    if (!['start', 'status', 'stop'].includes(action)) return '[not done] action is start, status or stop.';
    return inEngine(ctx, action, async () => {
      const engine = sharedRuntimeEngine();
      if (action === 'stop') return engine.stop() ? 'The engine is stopped and its memory is given back.' : 'The engine was not running.';
      if (action === 'status' && !engine.running) return 'The engine is not running. It starts by itself when a command needs it.';
      const was = engine.running;
      const i = await engine.call('info');
      return `${was ? 'The engine is running' : `The engine started in ${ms(engine.startMs)}`}: ${i.engine} in ${i.runtime} (process ${i.pid}), allocator ${i.allocator}, event loop answering.\nUsing ${size(i.rss)} of memory, ${size(i.heapUsed)} of it JavaScript objects.`;
    });
  },
};

export const PARSE_AND_TRANSPILE: AgentTool = {
  name: 'parse_and_transpile', permission: 'runtime',
  description: 'Parse & Transpile: read JavaScript or TypeScript (a file or the code itself), check it, and turn it into plain JavaScript and bytecode. Errors come back with their line. The code is not run.',
  parameters: obj({ path: { type: 'string', description: 'The file' }, code: { type: 'string', description: 'The code, instead of a file' }, loader: { type: 'string', enum: ['ts', 'tsx', 'js', 'jsx'], description: 'Its language; from the file name, or ts' } }),
  async run(a, ctx) {
    if (!!str(a.path) === !!str(a.code)) return '[not done] Give either path or code.';
    const loader = ['ts', 'tsx', 'js', 'jsx'].includes(str(a.loader)) ? str(a.loader) : undefined;
    const abs = str(a.path) ? resolvePath(ctx.root, a.path) : undefined;
    const go = async () => {
      const r = await sharedRuntimeEngine().call('transpile', { path: abs, code: abs ? undefined : str(a.code), loader });
      return `Parsed ${size(r.bytesIn)} of ${r.loader} in ${ms(r.transpileMs)}: no errors. Bytecode: ${size(r.bytecode)} in ${ms(r.bytecodeMs)}.\n\n${r.js}`;
    };
    return abs ? reading(ctx, abs, go) : inEngine(ctx, 'code', go);
  },
};

export const MANAGE_MEMORY: AgentTool = {
  name: 'manage_memory', permission: 'runtime',
  description: 'Manage Memory: see how much memory is used and which blocks are held, allocate a block, free one, or collect garbage, in the runtime engine.',
  parameters: obj({ action: { type: 'string', enum: ['status', 'allocate', 'free', 'collect'] }, megabytes: { type: 'integer', description: 'For allocate: how big, 1 to 256' }, block: { type: 'integer', description: 'For free: the block number' } }, ['action']),
  async run(a, ctx) {
    const action = str(a.action);
    if (!['status', 'allocate', 'free', 'collect'].includes(action)) return '[not done] action is status, allocate, free or collect.';
    const mb = whole(a.megabytes, 'megabytes'), block = whole(a.block, 'block');
    if (action === 'allocate' && (mb === undefined || mb < 1 || mb > 256)) return '[not done] Give megabytes, 1 to 256.';
    if (action === 'free' && block === undefined) return '[not done] Give the block number to free.';
    return inEngine(ctx, action, async () => {
      const engine = sharedRuntimeEngine();
      const r = action === 'status' ? await engine.call('memory') : action === 'allocate' ? await engine.call('allocate', { bytes: mb! * 1024 * 1024 }) : action === 'free' ? await engine.call('free', { block }) : await engine.call('collect');
      const first = action === 'allocate' ? `Allocated block ${r.block}.` : action === 'free' ? `Freed block ${block}.` : action === 'collect' ? `Collected garbage: ${size(r.before)} before, ${size(r.rss)} now.` : '';
      const blocks = (r.blocks as Array<{ id: number; what: string; bytes: number }>).map(b => `  ${b.id}. ${b.what}, ${size(b.bytes)}`);
      return [first, `The engine uses ${size(r.rss)} (${size(r.heapUsed)} JavaScript objects). The computer has ${size(r.free)} free of ${size(r.total)}.`, blocks.length ? `Blocks held (${size(r.held)}):\n${blocks.join('\n')}` : 'No blocks held.'].filter(Boolean).join('\n');
    });
  },
};

/** Text that is safe to print on somebody's terminal: no control codes that could move the cursor or change settings. */
const plainText = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');

/** Open a connection to a public address, time it, close it. No data is sent. */
async function reach(host: string, port: number): Promise<string> {
  assertEgress(`https://${isIP(host) === 6 ? `[${host}]` : host}:${port}`, 'handle_system_calls');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map(r => r.address);
  if (!ips.length) throw new ToolError(`Could not find ${host}.`);
  if (ips.some(isPrivateAddress)) throw new ToolError('Addresses on this computer or the local network are not reached.');
  const t0 = performance.now();
  // The address that was checked is the one connected to.
  await new Promise<void>((resolve, reject) => {
    const s = connect({ host: ips[0], port, timeout: 10_000 });
    s.once('connect', () => { s.destroy(); resolve(); });
    s.once('timeout', () => { s.destroy(); reject(new ToolError(`${host}:${port} did not answer in 10 s.`)); });
    s.once('error', e => { s.destroy(); reject(new ToolError(`Could not connect to ${host}:${port}: ${e.message}`)); });
  });
  return `Connected to ${host}:${port} (${ips[0]}) in ${ms(performance.now() - t0)}, then closed it. No data was sent.`;
}

export const HANDLE_SYSTEM_CALLS: AgentTool = {
  name: 'handle_system_calls', permission: 'runtime',
  description: 'Handle System Calls: ask the operating system directly. call=system says what this computer is, file reads a text file, network tries a connection to a public host and port, terminal prints text on the terminal NeuroClaw was started in.',
  parameters: obj({
    call: { type: 'string', enum: ['system', 'file', 'network', 'terminal'] }, path: { type: 'string', description: 'For file' },
    host: { type: 'string', description: 'For network' }, port: { type: 'integer', description: 'For network; 443 when left out' }, text: { type: 'string', description: 'For terminal' },
  }, ['call']),
  async run(a, ctx) {
    switch (str(a.call)) {
      case 'system': return inEngine(ctx, 'system', async () => `${os.type()} ${os.release()} on ${os.arch()}, ${os.cpus().length} processor threads (${os.cpus()[0]?.model.trim() ?? 'unknown'}), load ${os.loadavg().map(n => n.toFixed(2)).join(' ')}, up ${Math.round(os.uptime() / 60)} minutes.`);
      case 'file': return str(a.path) ? READ_FILE.run({ path: a.path }, ctx) : '[not done] Give the path of the file.';
      case 'network': {
        const host = str(a.host).trim().replace(/^\[|\]$/g, ''), port = whole(a.port, 'port') ?? 443;
        if (!(isIP(host) || /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i.test(host)) || port < 1 || port > 65535) return '[not done] Give a host name, like example.com, and a port from 1 to 65535.';
        return guarded(ctx, { tool: 'fetch', target: `https://${isIP(host) === 6 ? `[${host}]` : host}:${port}` }, () => reach(host, port));
      }
      case 'terminal': {
        const text = plainText(str(a.text)).slice(0, 4000);
        if (!text.trim()) return '[not done] Give the text to print.';
        return guarded(ctx, { tool: 'terminal-output', target: text.slice(0, 200) }, () => {
          // The terminal itself, not standard output, which other programs may be reading.
          let fd: number;
          try { fd = openSync('/dev/tty', constants.O_WRONLY | constants.O_NOCTTY); } catch { throw new ToolError('NeuroClaw was not started in a terminal, so there is none to print on.'); }
          try { writeSync(fd, `${text}\n`); } finally { closeSync(fd); }
          return `Printed ${text.length} characters on the terminal.`;
        });
      }
      default: return '[not done] call is system, file, network or terminal.';
    }
  },
};

export const RESOLVE_MODULES: AgentTool = {
  name: 'resolve_modules', permission: 'runtime',
  description: 'Resolve Modules: find where imports lead. Give a script to follow everything it imports, or the name of one module. Says which are built in, installed packages (with version), own files, or missing. Nothing is installed.',
  parameters: obj({ path: { type: 'string', description: 'A script whose imports to follow' }, name: { type: 'string', description: 'One module name, instead of a script' }, from: { type: 'string', description: 'With name: the folder to look from; the workspace when left out' } }),
  async run(a, ctx) {
    const name = str(a.name).trim();
    if (!!str(a.path) === !!name) return '[not done] Give either path or name.';
    const abs = resolvePath(ctx.root, name ? str(a.from) || ctx.root : a.path);
    return reading(ctx, abs, async () => {
      const rel = path.relative(ctx.root, abs);
      const inside = !rel.startsWith('..') && !path.isAbsolute(rel);
      const r = await sharedRuntimeEngine().call('resolve', name ? { name, from: abs } : { path: abs, root: inside ? ctx.root : path.dirname(abs) });
      const list = (r.modules as Array<{ name: string; kind: string; path?: string; version?: string }>).map(m => `  ${m.kind.padEnd(8)}  ${m.name}${m.version ? ` ${m.version}` : ''}${m.path ? `  -> ${targetFor(ctx, m.path)}` : ''}`);
      const missing = list.filter(l => l.startsWith('  missing')).length;
      return `${list.length ? list.join('\n') : 'It imports nothing.'}\n${r.files ? `Followed ${r.files} file(s). ` : ''}${list.length} module(s), ${missing} missing, ${r.cached} answered from the cache.${r.cut ? ' There are more; it stopped at the limit.' : ''}`;
    });
  },
};

// ── text box and file navigation ──

const FILE_ARG: Props = { file: { type: 'integer', description: 'The number open_binary_stream gave; not needed when one file is open' } };
/** Do something with an open file, asking the read rules about it each time, then show the text box. */
async function viewing(ctx: ToolContext, id: unknown, fn: (v: ByteView) => Promise<string | void> | string | void): Promise<string> {
  const files = sharedByteFiles();
  const v = files.get(id);
  return guarded(ctx, { tool: 'read', target: targetFor(ctx, v.path) }, async () => {
    const note = await fn(v);
    return `${note ? `${note}\n` : ''}${await files.render(v)}`;
  });
}
const modeOf = (v: unknown): ViewMode | undefined => {
  if (!str(v)) return undefined;
  const m = VIEW_MODES.find(x => x === str(v).toLowerCase());
  if (!m) throw new ToolError(`mode is ${VIEW_MODES.join(', ')}.`);
  return m;
};

export const OPEN_BINARY_STREAM: AgentTool = {
  name: 'open_binary_stream', permission: 'runtime',
  description: 'Open Binary Stream: open any file, program or data file as raw bytes in the text box. Gives it a number for the other file commands. Files of any size open at once.',
  parameters: obj({ path: { type: 'string', description: 'The file' }, mode: { type: 'string', enum: [...VIEW_MODES], description: 'hex when left out' } }, ['path']),
  async run(a, ctx) {
    const abs = resolvePath(ctx.root, a.path), mode = modeOf(a.mode);
    return reading(ctx, abs, async () => { const files = sharedByteFiles(); return files.render(await files.open(abs, mode)); });
  },
};

export const RENDER_VIEWPORT: AgentTool = {
  name: 'render_viewport', permission: 'runtime',
  description: 'Render Viewport: show the part of the open file that is in the text box now. Only those bytes are read.',
  parameters: obj({ ...FILE_ARG, rows: { type: 'integer', description: `How many rows the box has, 1 to ${MAX_ROWS}` } }),
  async run(a, ctx) { const rows = whole(a.rows, 'rows'); return viewing(ctx, a.file, v => { if (rows !== undefined) v.rows = Math.min(MAX_ROWS, Math.max(1, rows)); }); },
};

export const MOVE_CURSOR: AgentTool = {
  name: 'move_cursor', permission: 'runtime',
  description: 'Move Cursor / Seek Offset: jump to a byte (4096, 0x1000, or -1 for the last), a line, or a memory address of a program; or move by a number of bytes. Give exactly one.',
  parameters: obj({ ...FILE_ARG, offset: { type: 'string', description: 'Byte in the file' }, line: { type: 'integer', description: 'Line number, from 1' }, address: { type: 'string', description: 'Memory address in a Linux program' }, by: { type: 'string', description: 'Bytes to move, like 16 or -16' } }),
  async run(a, ctx) { return viewing(ctx, a.file, v => sharedByteFiles().seek(v, a)); },
};

export const SCROLL_PAGE: AgentTool = {
  name: 'scroll_page', permission: 'runtime',
  description: 'Scroll & Page: move the text box over the file without moving the cursor. direction up or down goes by rows or pages, left or right by columns.',
  parameters: obj({ ...FILE_ARG, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'integer', description: 'How many; 1 when left out' }, unit: { type: 'string', enum: ['page', 'row'], description: 'For up and down; page when left out' } }, ['direction']),
  async run(a, ctx) {
    const n = whole(a.amount, 'amount') ?? 1, dir = str(a.direction), unit = str(a.unit) || 'page';
    if (n < 1 || !['up', 'down', 'left', 'right'].includes(dir) || !['page', 'row'].includes(unit)) return '[not done] Give direction up, down, left or right, and an amount from 1.';
    const step = dir === 'up' || dir === 'left' ? -n : n;
    return viewing(ctx, a.file, v => sharedByteFiles().scroll(v, dir === 'left' || dir === 'right' ? { columns: step } : unit === 'row' ? { rows: step } : { pages: step }));
  },
};

export const SEARCH_PATTERN: AgentTool = {
  name: 'search_pattern', permission: 'runtime',
  description: 'Search Pattern: find text, or bytes in hex like "7f 45 4c 46", from the cursor forward or backward. The cursor goes to the match; the same search again finds the next.',
  parameters: obj({ ...FILE_ARG, text: { type: 'string' }, hex: { type: 'string' }, direction: { type: 'string', enum: ['forward', 'backward'], description: 'forward when left out' } }),
  async run(a, ctx) {
    const what = bytesFrom(a.text, a.hex, MAX_PATTERN), dir = str(a.direction) || 'forward';
    if (!['forward', 'backward'].includes(dir)) return '[not done] direction is forward or backward.';
    return viewing(ctx, a.file, async v => {
      const at = await sharedByteFiles().search(v, what, dir === 'backward');
      return at === null ? `Not found ${dir} from byte ${v.cursor}. The cursor stayed.` : `Found at byte ${at} (${hexOffset(at)}).`;
    });
  },
};

export const TOGGLE_VIEW_MODE: AgentTool = {
  name: 'toggle_view_mode', permission: 'runtime',
  description: 'Toggle View Mode: show the file as raw text, hex, or binary (zeros and ones). Without a mode it goes to the next one.',
  parameters: obj({ ...FILE_ARG, mode: { type: 'string', enum: [...VIEW_MODES] } }),
  async run(a, ctx) { const mode = modeOf(a.mode); return viewing(ctx, a.file, v => { sharedByteFiles().toggle(v, mode); }); },
};

export const OVERWRITE_AND_SAVE: AgentTool = {
  name: 'overwrite_and_save', permission: 'edit',
  description: 'Overwrite & Save: replace the bytes at the cursor with text or hex and save the file. The file keeps its size. Asks first. The old bytes come back in the answer, so it can be undone.',
  parameters: obj({ ...FILE_ARG, text: { type: 'string' }, hex: { type: 'string' } }),
  async run(a, ctx) {
    const files = sharedByteFiles(), v = files.get(a.file), bytes = bytesFrom(a.text, a.hex, MAX_OVERWRITE), at = v.cursor;
    return guarded(ctx, { tool: 'edit', target: targetFor(ctx, v.path), input: { at, bytes: bytes.length } }, async () => {
      // Asking can take minutes; the place that was agreed to is the place that is written.
      if (v.cursor !== at) throw new ToolError('The cursor moved while this was waiting, so nothing was written.');
      const r = await files.overwrite(v, bytes);
      const old = r.before.subarray(0, 256).toString('hex').replace(/(..)(?=.)/g, '$1 ');
      return `Wrote ${bytes.length} byte(s) at byte ${r.at} and saved. Before: ${old}${r.before.length > 256 ? ' ...' : ''}\n${await files.render(v)}`;
    });
  },
};

/** All 13, in Zach's order. */
export const RUNTIME_COMMANDS: AgentTool[] = [
  LOAD_EXECUTABLE, INITIALIZE_ENGINE, PARSE_AND_TRANSPILE, MANAGE_MEMORY, HANDLE_SYSTEM_CALLS, RESOLVE_MODULES,
  OPEN_BINARY_STREAM, RENDER_VIEWPORT, MOVE_CURSOR, SCROLL_PAGE, SEARCH_PATTERN, TOGGLE_VIEW_MODE, OVERWRITE_AND_SAVE,
];

// ── the neurons hear what the AI runs ──

/** One finished command, as its neurons are told about it (plugins/runtime-commands.ts listens). */
export interface RuntimeCommandDone { tool: string; args: Record<string, unknown>; ok: boolean; text: string; startedAt: number; endedAt: number }
const listeners = new Set<(e: RuntimeCommandDone) => void>();
export function onRuntimeCommand(fn: (e: RuntimeCommandDone) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

/** The commands for the agent, when switched on: each one's neurons are told what it was asked and what came back. */
export const runtimeTools = (env: NodeJS.ProcessEnv = process.env): AgentTool[] => (runtimeCommandsOn(env) ? RUNTIME_COMMANDS.map(t => ({
  ...t,
  async run(a, ctx) {
    const startedAt = Date.now();
    let text = '', ok = false;
    try { text = await t.run(a, ctx); ok = !text.startsWith('[not done]'); return text; }
    catch (e) { text = (e as Error).message; throw e; }
    finally { for (const fn of listeners) { try { fn({ tool: t.name, args: a, ok, text: redactSecrets(text), startedAt, endedAt: Date.now() }); } catch { /* a listener never fails a command */ } } }
  },
})) : []);
