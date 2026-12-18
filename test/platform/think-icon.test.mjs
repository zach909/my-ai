// The thinking icons: one for each Bun command in the terminal (scripts/think-icon.mjs), the ring icon in the chat
// (interface/thinking-icon.ts) and the top bar icon's thinking frames (scripts/tray/icon.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { THINK_ICONS, iconFor, frameLine } from '../../scripts/think-icon.mjs';
import { THINK_FRAMES, drawIcon, ringOutline } from '../../scripts/tray/icon.mjs';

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
  assert.match(server, /ncThinkIcon\(26\)/);
  assert.match(server, /'\/api\/thinking'/);
  assert.match(readFileSync(path.join(ROOT, 'interface', 'pill-page.ts'), 'utf8'), /ncThinkIcon\(18\)/);
});
