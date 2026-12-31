// The thinking icons: one for each Bun command in the terminal (scripts/think-icon.mjs), the ring icon in the chat
// (interface/thinking-icon.ts) and the top bar icon's thinking frames (scripts/tray/icon.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { THINK_ICONS, iconFor, frameLine } from '../../scripts/think-icon.mjs';
import { SOLIDS as TRAY_SOLIDS, THINK_FRAMES, drawIcon, ringOutline, solidEdges } from '../../scripts/tray/icon.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('every open-model.mjs command has its own icon', () => {
  const src = readFileSync(path.join(ROOT, 'scripts', 'open-model.mjs'), 'utf8');
  const cmds = [...new Set([...src.matchAll(/cmd === '([a-z-]+)'/g)].map((m) => m[1]))];
  assert.ok(cmds.length > 15, `found ${cmds.length} commands`);
  for (const c of cmds) assert.ok(THINK_ICONS[c], `no icon for ${c}`);
  for (const c of ['kimi-doc', 'zip-kimi', 'zip-live']) assert.ok(THINK_ICONS[c], `no icon for ${c}`);
});

test('no two commands share a picture, and each icon keeps one width', () => {
  const seen = new Map();
  for (const [name, icon] of Object.entries(THINK_ICONS)) {
    const key = icon.frames.join('|');
    assert.ok(!seen.has(key), `${name} looks the same as ${seen.get(key)}`);
    seen.set(key, name);
    const w = [...icon.frames[0]].length;
    for (const f of icon.frames) assert.equal([...f].length, w, `${name}: "${f}" is a different width`);
    assert.ok(icon.ms >= 60 && icon.verb);
  }
});

test('unknown commands still think, and the line has no colour without colour', () => {
  assert.match(iconFor('mystery').verb, /mystery/);
  assert.equal(iconFor('--GET'), THINK_ICONS.get);
  const plain = frameLine(THINK_ICONS.chat, 1, 5, { colour: false });
  assert.equal(plain, '( · ) thinking of a reply  5s');
  // silver (256-colour 250) and dim only: no orange, no blue
  assert.match(frameLine(THINK_ICONS.chat, 0, 0), /\x1b\[38;5;250m/);
});

test('no icon when the output is not a terminal', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { startThinking } = await import(${JSON.stringify(path.join(ROOT, 'scripts', 'think-icon.mjs'))});
    const t = await startThinking('get');
    console.log(t.on ? 'on' : 'off');
  `], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), 'off');
  assert.doesNotMatch(r.stdout + r.stderr, /\x1b\[/);
});

test('the top bar icon plays thinking frames in silver and white only', () => {
  const outline = ringOutline(path.join(ROOT, 'public', 'icon.svg'));
  const frames = Array.from({ length: THINK_FRAMES }, (_, f) => Buffer.from(drawIcon(22, outline, { state: 'thinking', frame: f })));
  assert.ok(!frames[0].equals(frames[THINK_FRAMES / 2]), 'the frames move');
  assert.ok(!frames[0].equals(Buffer.from(drawIcon(22, outline, { state: 'ready' }))), 'thinking looks different from ready');
  for (const px of frames) for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    assert.ok(Math.abs(px[i] - px[i + 1]) <= 1 && Math.abs(px[i + 1] - px[i + 2]) <= 1, 'grey only');
  }
});

test('the chat page and the popup show the ring thinking icon', async () => {
  const { thinkingIconSvg, THINKING_ICON_CSS } = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'thinking-icon.js')}`).href);
  const svg = thinkingIconSvg(26);
  assert.doesNotMatch(svg, /"/, 'single quotes only, so it sits in a page script');
  assert.match(svg, /nc-think-ring/);
  assert.match(THINKING_ICON_CSS, /prefers-reduced-motion/);
  assert.doesNotMatch(THINKING_ICON_CSS + svg, /#4a7dff|orange|coral/i);
  const { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'chat-kit.js')}`).href);
  assert.match(CHAT_KIT_CLIENT_JS, /function ncThinkIcon/);
  assert.match(CHAT_KIT_CSS, /\.nc-think-spark/);
  const server = readFileSync(path.join(ROOT, 'interface', 'chat-page.ts'), 'utf8');
  assert.match(server, /ncThinkSolid\(level, 30\)/);
  assert.match(readFileSync(path.join(ROOT, 'interface', 'route-plugins', 'status.ts'), 'utf8'), /'\/api\/thinking'/);
  assert.match(readFileSync(path.join(ROOT, 'interface', 'pill-page.ts'), 'utf8'), /ncThinkSolid\(ncThinkLevel/);
});

test('18 solids, more faces for more thinking power', async () => {
  const { SOLIDS, solidLevel, THINKING_SOLID_JS } = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'thinking-icon.js')}`).href);
  // the 5 Platonic and 13 Archimedean solids, with their real corner and edge counts
  const want = [
    ['tetrahedron', 4, 4], ['cube', 6, 8], ['octahedron', 8, 6], ['truncated tetrahedron', 8, 12], ['dodecahedron', 12, 20],
    ['cuboctahedron', 14, 12], ['truncated cube', 14, 24], ['truncated octahedron', 14, 24], ['icosahedron', 20, 12],
    ['rhombicuboctahedron', 26, 24], ['truncated cuboctahedron', 26, 48], ['icosidodecahedron', 32, 30],
    ['truncated dodecahedron', 32, 60], ['truncated icosahedron', 32, 60], ['snub cube', 38, 24],
    ['rhombicosidodecahedron', 62, 60], ['truncated icosidodecahedron', 62, 120], ['snub dodecahedron', 92, 60],
  ];
  assert.deepEqual(SOLIDS.map((s) => [s.name, s.faces, s.vertices.length]), want);
  for (const s of SOLIDS) {
    assert.equal(s.vertices.length - s.edges.length + s.faces, 2, `${s.name}: corners - edges + faces is not 2`);
    for (const v of s.vertices) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-6, `${s.name}: a corner off the sphere`);
  }
  for (let i = 1; i < SOLIDS.length; i++) assert.ok(SOLIDS[i].faces >= SOLIDS[i - 1].faces, 'more faces further up');
  // the top bar reads the same solids
  assert.equal(TRAY_SOLIDS.length, 18);
  assert.deepEqual(TRAY_SOLIDS.map((s) => s.edges.length), SOLIDS.map((s) => s.edges.length));
  assert.deepEqual([0, 5, 6, 50, 94, 95, 100].map((n) => solidLevel(n)), [0, 0, 1, 8, 16, 16, 17]);
  assert.equal(solidLevel(100, true), 0, 'Instant is the tetrahedron');
  assert.equal(solidLevel(null), 8, 'no dial: the default 50, the icosahedron');
  assert.match(THINKING_SOLID_JS, /function ncThinkSolid/);
  assert.match(THINKING_SOLID_JS, /svg\.ncHive = /, 'hive agents add small solids');
  assert.match(THINKING_SOLID_JS, /function hTree/, 'laid out on an H-tree');
  assert.doesNotMatch(THINKING_SOLID_JS, /\\/, 'no backslashes: it sits inside page templates');
});

test('the top bar turns a different solid for each power, and the loop has no jump', () => {
  const outline = ringOutline(path.join(ROOT, 'public', 'icon.svg'));
  const pics = [0, 2, 8, 13, 17].map((l) => Buffer.from(drawIcon(22, outline, { state: 'thinking', frame: 1, solid: l })));
  for (let i = 0; i < pics.length; i++) for (let j = i + 1; j < pics.length; j++) assert.ok(!pics[i].equals(pics[j]), `${i} and ${j} look the same`);
  const key = (es) => es.map(([a, b, c, d]) => [[a, b], [c, d]].map((p) => p.map((x) => x.toFixed(3)).join(',')).sort().join(';')).sort().join('|');
  for (let l = 0; l < 18; l++) assert.equal(key(solidEdges(l, THINK_FRAMES)), key(solidEdges(l, 0)), `solid ${l} jumps at the loop`);
});

// "the things that pop up while it is thinking: play the agent commands" (Zach, Dec 19): the command log knows
// which commands are running right now, and the pop-ups' client code plays them in.
test('the command log shows a command as running until it is recorded, and the pop-ups play them', async () => {
  const BC = await import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'bun-commands.js')}`).href);
  const log = new BC.BunCommandLog();
  const id = log.begin({ plugin: 'agent', command: 'bash', input: { command: 'ls', token: 'x' } });
  const other = log.begin({ command: 'web_search', input: { query: 'bun' } });
  assert.deepEqual(log.running().map((c) => c.command), ['bash', 'web_search']);
  assert.match(log.running()[0].input, /\[left out\]/, 'secret-looking inputs stay out while running too');
  log.record({ command: 'bash', input: { command: 'ls' }, output: 'a.txt', ok: true, ms: 4, id });
  assert.deepEqual(log.running().map((c) => c.command), ['web_search']);
  assert.equal(log.size, 1);
  log.end(other);
  assert.equal(log.running().length, 0);
  const { CHAT_KIT_CLIENT_JS } = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'chat-kit.js')}`).href);
  assert.match(CHAT_KIT_CLIENT_JS, /function ncThinkCommands/);
  assert.match(CHAT_KIT_CLIENT_JS, /\/api\/bun-commands\?n=64&since=/);
  new Function(CHAT_KIT_CLIENT_JS); // it parses
  const { pillPage } = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'pill-page.js')}`).href);
  assert.match(pillPage(), /ncThinkCommands\(/);
});

// "make icons for comands" (Zach, Dec 19): every agent tool has a drawn icon of its own and an emoji of its own.
test('every agent tool has its own drawn icon, and every icon it names exists', async () => {
  const BC = await import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'bun-commands.js')}`).href);
  const CI = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'command-icons.js')}`).href);
  const wb = (f) => import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'workbench', f)}`).href);
  const names = new Set();
  const take = (v) => { for (const t of v ?? []) if (t && typeof t.name === 'string' && typeof t.run === 'function') names.add(t.name); };
  take((await wb('agent-tools.js')).BUILTIN_TOOLS);
  take((await wb('context-cleaner.js')).CONTEXT_TOOLS);
  take((await wb('chat-tools.js')).CHAT_TOOLS);
  take((await wb('background-agents.js')).BACKGROUND_TOOLS);
  take((await wb('skill-files.js')).skillFileTools(() => [{ id: 'x', name: 'x', description: '', file: '', source: 'project' }]));
  take((await wb('runtime-tools.js')).RUNTIME_COMMANDS);
  take((await wb('code-tools.js')).CODE_TOOLS);
  take((await wb('store-tools.js')).STORE_TOOLS);
  take((await wb('loop-tools.js')).loopTools());
  for (const [f, fn] of [['autonomy.js', 'autonomyTools'], ['extensions.js', 'extensionTools'], ['kos-tools.js', 'kosTools'], ['passwords.js', 'passwordTools'], ['music-tool.js', 'musicTools'], ['wake-hooks.js', 'wakeHookTools'], ['automations.js', 'automationTools']]) take((await wb(f))[fn]());
  take((await wb('user-tools.js')).userTools({ mode: 'on', door: async () => ({ status: 200, text: '{}' }) }));
  // the browser's tools too, whether or not they are switched on for chat (owner, Dec 26: "Browser icon")
  const browser = (await wb('browser-bridge.js')).browserTools();
  take(browser);
  for (const t of browser) assert.equal(BC.commandGlyph(t.name).base, 'browser', `${t.name} does not show the browser icon`);
  for (const [f, fn] of [['autonomy.js', 'autonomyTools'], ['extensions.js', 'extensionTools'], ['kos-tools.js', 'kosTools'], ['passwords.js', 'passwordTools'], ['music-tool.js', 'musicTools'], ['database-tool.js', 'databaseTools'], ['code-tool.js', 'codeTools'], ['wake-hooks.js', 'wakeHookTools']]) take((await wb(f))[fn]());
  assert.ok(names.size > 40, `found ${names.size} tools`);
  const seen = new Map();
  for (const n of names) {
    assert.ok(BC.COMMAND_GLYPHS[n], `no drawn icon for ${n}`);
    assert.notEqual(BC.commandIcon(n), '❯', `no emoji for ${n}`);
    const g = BC.commandGlyph(n);
    const key = `${g.base}/${g.badge}`;
    assert.ok(!seen.has(key), `${n} looks the same as ${seen.get(key)}`);
    seen.set(key, n);
  }
  for (const [n, [base, badge]] of Object.entries(BC.COMMAND_GLYPHS)) {
    assert.ok(CI.GLYPH_BASES[base], `${n}: no picture called ${base}`);
    if (badge) assert.ok(CI.GLYPH_BADGES[badge], `${n}: no badge called ${badge}`);
  }
  // Unknown names still get the nearest picture.
  assert.deepEqual(BC.commandGlyph('mcp-github/create_issue'), { base: 'command', badge: 'plus' });
  assert.equal(BC.commandGlyph('my_plugin.delete_note').badge, 'x');
  assert.equal(BC.commandGlyph('run_tests').base, 'flask');
  assert.match(CI.commandIconSvg(BC.commandGlyph('write_file')), /<svg[^>]*nc-cmd-glyph[\s\S]*nc-glyph-badge/);
});

// "the thinking icon rolls along for each command... bob at a line, shoot out, do the line, then move to the next
// one; no texting word by word, letter by letter, just command by command" (Zach, Dec 19).
test('the thinking icon rolls down the commands one line at a time, and a command keeps one line', async () => {
  const { CHAT_KIT_CLIENT_JS, CHAT_KIT_CSS } = await import(new URL(`file://${path.join(ROOT, 'dist', 'interface', 'chat-kit.js')}`).href);
  assert.match(CHAT_KIT_CLIENT_JS, /function ncRollCursor/);
  // both views use it: the command lines and the rolling thinking view
  assert.equal((CHAT_KIT_CLIENT_JS.match(/ncRollCursor\((outer|body),/g) || []).length, 2);
  for (const cls of ['nc-roll-cursor', 'is-bob', 'is-shoot', 'nc-line-wait', 'nc-line-draw', 'ncLineDraw', 'ncRollBob']) assert.ok(CHAT_KIT_CSS.includes(cls), `no ${cls} style`);
  assert.doesNotMatch(CHAT_KIT_CLIENT_JS.slice(CHAT_KIT_CLIENT_JS.indexOf('function ncRollCursor')), /\.slice\(0, ?(i|n|count)\)/, 'whole lines, never letter by letter');
  const BC = await import(new URL(`file://${path.join(ROOT, 'dist', 'models && skills', 'core', 'bun-commands.js')}`).href);
  const log = new BC.BunCommandLog();
  const id = log.begin({ command: 'bash', input: { command: 'ls' } });
  assert.equal(log.record({ command: 'bash', ok: true, id }).id, id, 'finished command keeps the number it ran under');
  const other = log.record({ command: 'grep' });
  assert.equal(typeof other.id, 'number');
  assert.notEqual(other.id, id);
});
