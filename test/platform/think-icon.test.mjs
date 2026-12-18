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
  const server = readFileSync(path.join(ROOT, 'interface', 'web-server.ts'), 'utf8');
  assert.match(server, /ncThinkSolid\(level, 30\)/);
  assert.match(server, /'\/api\/thinking'/);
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
