/**
 * The hardware switches (models && skills/core/hardware-flags.ts): one setting for CPU, GPU, memory and the Rust kernels.
 * Pins that nothing set means nothing changes, who wins when several are set, and that a real (tiny) model obeys.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { ROOT, api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';
import { takeHardwareFlag } from '../../scripts/hardware-flag.mjs';

ensureBuilt();
const { findChips, findGpus, parseHardware, readHardware } = await import(dist('models && skills/core/hardware-flags.js'));
const AUTO = { cpu: null, gpu: null, npu: null, tpu: null, ram: null, native: null };

test('nothing set: every switch is automatic', () => {
  const r = readHardware({}, {}, 12);
  assert.deepEqual(r.flags, AUTO);
  assert.deepEqual(new Set(Object.values(r.from)), new Set(['automatic']));
});

test('one line sets all of them; more threads than the computer has are cut to what it has', () => {
  assert.deepEqual(parseHardware('cpu=6,gpu=off,npu=off,tpu=1,ram=4096,native=off', 12), { flags: { cpu: 6, gpu: 'off', npu: 'off', tpu: 1, ram: 4096, native: false }, problems: [] });
  assert.deepEqual(parseHardware('CPU=99 gpu=1 ram=off', 12).flags, { cpu: 12, gpu: 1, ram: 0 });
  assert.equal(parseHardware('cpu=99', 64).flags.cpu, 16);
});

test('"amd" is the AMD processor and graphics in one; a later part wins; it is never chosen by itself', () => {
  assert.deepEqual(parseHardware('amd', 12), { flags: { cpu: null, gpu: 'amd' }, problems: [] });
  assert.deepEqual(parseHardware('AMD,cpu=6', 12).flags, { cpu: 6, gpu: 'amd' });
  assert.deepEqual(parseHardware('amd,gpu=off', 12).flags, { cpu: null, gpu: 'off' });
  assert.equal(parseHardware('npu=amd,amd=1', 12).problems.length, 2);
  assert.deepEqual(readHardware({ NEUROCLAW_HARDWARE: 'amd' }, { cpu: '4', gpu: 'off' }, 12).flags, { ...AUTO, gpu: 'amd' });
  assert.equal(readHardware({}, { gpu: 'amd' }, 12).flags.gpu, 'amd', 'from Settings');
});

test('gpu=intel is the Intel card on its own; like amd it is never picked by itself, and "intel" alone is not a switch', () => {
  assert.deepEqual(parseHardware('gpu=intel', 12), { flags: { gpu: 'intel' }, problems: [] });
  assert.deepEqual(parseHardware('GPU=Intel', 12).flags, { gpu: 'intel' });
  assert.deepEqual(parseHardware('amd,gpu=intel', 12).flags, { cpu: null, gpu: 'intel' }, 'a later part wins');
  assert.deepEqual(parseHardware('intel', 12), { flags: {}, problems: ['"intel": the switches are cpu, gpu, npu, tpu, ram, native, or amd'] });
  assert.deepEqual(readHardware({ NEUROCLAW_HARDWARE: 'gpu=intel' }, { cpu: '4', gpu: 'amd' }, 12).flags, { ...AUTO, cpu: 4, gpu: 'intel' });
  assert.equal(readHardware({}, { gpu: 'intel' }, 12).flags.gpu, 'intel', 'from Settings');
});

test('a part that makes no sense is named and left out, and the rest still counts', () => {
  const r = parseHardware('cpu=0,gpu=on,xpu=1,ram,native=off', 12);
  assert.deepEqual(r.flags, { native: false });
  assert.equal(r.problems.length, 4);
});

test('NEUROCLAW_HARDWARE wins over Settings, switch by switch, and cpu=auto undoes a saved number', () => {
  const saved = { cpu: '4', gpu: 'off', ram: 'auto', native: 'nonsense' };
  const r = readHardware({ NEUROCLAW_HARDWARE: 'cpu=2' }, saved, 12);
  assert.deepEqual(r.flags, { ...AUTO, cpu: 2, gpu: 'off' });
  assert.deepEqual(r.from, { cpu: 'NEUROCLAW_HARDWARE', gpu: 'Settings', npu: 'automatic', tpu: 'automatic', ram: 'automatic', native: 'automatic' });
  assert.equal(readHardware({ NEUROCLAW_HARDWARE: 'cpu=auto' }, saved, 12).flags.cpu, null);
});

test('--hardware is taken off the command line in both spellings', () => {
  for (const argv of [['node', 'x', '--hardware=cpu=2,gpu=off', '--quiet'], ['node', 'x', '--hardware', 'cpu=2,gpu=off', '--quiet']]) {
    const env = { NEUROCLAW_HARDWARE: 'cpu=9' };
    takeHardwareFlag(argv, env);
    assert.equal(env.NEUROCLAW_HARDWARE, 'cpu=2,gpu=off');
    assert.deepEqual(argv, ['node', 'x', '--quiet']);
  }
  const none = {};
  assert.equal(takeHardwareFlag(['node', 'x'], none), null);
  assert.deepEqual(none, {});
  assert.throws(() => takeHardwareFlag(['node', 'x', '--hardware'], {}), /needs a value/);
  assert.throws(() => takeHardwareFlag(['node', 'x', '--hardware', '--quiet'], {}), /needs a value/);
});

test('graphics cards are read from Linux\'s own files; a virtual screen is not a card', () => {
  const dir = tempDir('nc-gpu-');
  try {
    mkdirSync(path.join(dir, 'card1', 'device'), { recursive: true });
    mkdirSync(path.join(dir, 'card0'), { recursive: true });
    mkdirSync(path.join(dir, 'card1-HDMI-A-1'), { recursive: true });
    writeFileSync(path.join(dir, 'card1', 'device', 'vendor'), '0x1002\n');
    writeFileSync(path.join(dir, 'card1', 'device', 'device'), '0x15e7\n');
    writeFileSync(path.join(dir, 'card1', 'device', 'uevent'), 'DRIVER=amdgpu\nPCI_CLASS=30000\n');
    writeFileSync(path.join(dir, 'card1', 'device', 'mem_info_vram_total'), String(512 * 2 ** 20));
    assert.deepEqual(findGpus(dir), [{ name: 'AMD graphics (0x15e7)', driver: 'amdgpu', vramMB: 512, builtIn: null }]);
    for (const [format, builtIn] of [[1, false], [2, true], [3, true]]) {
      writeFileSync(path.join(dir, 'card1', 'device', 'gpu_metrics'), Buffer.from([128, 0, format, 2]));
      assert.equal(findGpus(dir)[0].builtIn, builtIn);
    }
    // an Intel card: the i915 driver gives no memory file; a bar1 window means its own memory, none means built in
    mkdirSync(path.join(dir, 'card2', 'device'), { recursive: true });
    writeFileSync(path.join(dir, 'card2', 'device', 'vendor'), '0x8086\n');
    writeFileSync(path.join(dir, 'card2', 'device', 'device'), '0x46a6\n');
    writeFileSync(path.join(dir, 'card2', 'device', 'uevent'), 'DRIVER=i915\n');
    const intel = () => findGpus(dir).find((g) => g.name.startsWith('Intel'));
    assert.deepEqual(intel(), { name: 'Intel graphics (0x46a6)', driver: 'i915', vramMB: null, builtIn: true });
    writeFileSync(path.join(dir, 'card2', 'device', 'resource0_bar1_length'), String(4 * 2 ** 30) + '\n');
    assert.equal(intel().builtIn, null, 'a bar1 window: may be a separate card');
    assert.deepEqual(findGpus(path.join(dir, 'missing')), []);
  } finally { removeDir(dir); }
});

test('NPUs and TPUs are read from Linux\'s own files', () => {
  const dir = tempDir('nc-npu-');
  try {
    mkdirSync(path.join(dir, 'accel', 'accel0', 'device'), { recursive: true });
    writeFileSync(path.join(dir, 'accel', 'accel0', 'device', 'uevent'), 'DRIVER=amdxdna\n');
    mkdirSync(path.join(dir, 'apex', 'apex_0'), { recursive: true });
    assert.deepEqual(findChips('npu', dir), [{ name: 'accel0', driver: 'amdxdna' }]);
    assert.deepEqual(findChips('tpu', dir), [{ name: 'apex_0', driver: 'unknown' }]);
    assert.deepEqual(findChips('npu', path.join(dir, 'missing')), []);
  } finally { removeDir(dir); }
});

test('a real (tiny) model uses the threads and the kernel it is told, with the same numbers', { timeout: 120_000 }, () => {
  const dir = tempDir('nc-hw-');
  try {
    const code = `
      const { tinyModel } = await import(${JSON.stringify(new URL('./tiny-open-model.mjs', import.meta.url).href)});
      const { convertGgufToText } = await import(${JSON.stringify(dist('models && skills/core/open-model/text-weights.js'))});
      const { OpenModel } = await import(${JSON.stringify(dist('models && skills/core/open-model/model.js'))});
      const { existsSync } = await import('node:fs');
      const out = ${JSON.stringify(path.join(dir, 'm'))};
      if (!existsSync(out)) { tinyModel(out + '.gguf'); convertGgufToText(out + '.gguf', out, 'test'); }
      const m = new OpenModel(out, {});
      console.log(JSON.stringify({ threads: m.threads, kernel: m.kernelKind, scores: m.hiddenStates([1, 2, 3]).map((h) => Array.from(h)) }));
      m.close(); process.exit(0);`;
    // a file, not -e: helper threads inherit --input-type and then cannot start
    const script = path.join(dir, 'run.mjs');
    writeFileSync(script, code);
    const run = (env) => {
      const clean = { ...process.env, CORONA_DATA_DIR: dir };
      for (const k of ['NEUROCLAW_HARDWARE', 'NEUROCLAW_OPEN_MODEL_THREADS', 'NEUROCLAW_NATIVE', 'NEUROCLAW_SETTINGS_FILE']) delete clean[k];
      const r = spawnSync(process.execPath, [script], { env: { ...clean, ...env }, encoding: 'utf8', timeout: 30_000 });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout.trim().split('\n').pop());
    };
    const auto = run({});
    assert.equal(auto.threads, Math.min(8, cpus().length), 'nothing set: as before');
    const one = run({ NEUROCLAW_HARDWARE: 'cpu=1,native=off' });
    assert.equal(one.threads, 1);
    assert.doesNotMatch(one.kernel, /native/);
    assert.deepEqual(one.scores, auto.scores);
    assert.equal(run({ NEUROCLAW_HARDWARE: 'cpu=1', NEUROCLAW_OPEN_MODEL_THREADS: '2' }).threads, 2, 'the older variable still wins');
    mkdirSync(path.join(dir, 'config'), { recursive: true });
    writeFileSync(path.join(dir, 'config', 'settings.json'), JSON.stringify({ hardware: { cpu: '1' } }));
    assert.equal(run({}).threads, 1, 'saved in Settings');
  } finally { removeDir(dir); }
});

test('the Python quantizer leaves the GPU out when told, from the flag or from Settings', () => {
  const dir = tempDir('nc-hwpy-');
  try {
    // a stand-in for nvidia-smi: two cards, the second with more free memory
    writeFileSync(path.join(dir, 'nvidia-smi'), '#!/bin/sh\necho "Card A, 4000"\necho "Card B, 8000"\n', { mode: 0o755 });
    const run = (env) => {
      const base = { ...process.env, PATH: `${dir}:${process.env.PATH}`, CORONA_DATA_DIR: dir };
      delete base.NEUROCLAW_HARDWARE;
      const r = spawnSync('python3', ['-c', 'import importlib.util as u, sys\ns = u.spec_from_file_location("hw", "quantize/hardware.py"); m = u.module_from_spec(s); sys.modules["hw"] = m; s.loader.exec_module(m)\nh = m.detect_hardware(); print(h.gpu_name, h.gpu_vram_mb)'], { cwd: ROOT, env: { ...base, ...env }, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    assert.equal(run({}), 'Card B 8000', 'nothing set: as before');
    assert.equal(run({ NEUROCLAW_HARDWARE: 'cpu=2,gpu=0' }), 'Card A 4000');
    assert.equal(run({ NEUROCLAW_HARDWARE: 'gpu=off' }), 'None 0');
    mkdirSync(path.join(dir, 'config'), { recursive: true });
    writeFileSync(path.join(dir, 'config', 'settings.json'), JSON.stringify({ hardware: { gpu: 'off' } }));
    assert.equal(run({}), 'None 0');
    assert.equal(run({ NEUROCLAW_HARDWARE: 'gpu=auto' }), 'Card B 8000', 'the flag wins over Settings');
  } finally { removeDir(dir); }
});

test('the Python quantizer plans for an AMD card only when told: its own memory, or normal memory when built in', () => {
  const dir = tempDir('nc-hwamd-');
  try {
    const card = (n, format, totalMB, usedMB, vendor = '0x1002') => {
      const d = path.join(dir, 'drm', `card${n}`, 'device');
      mkdirSync(d, { recursive: true });
      const files = { vendor: `${vendor}\n`, device: `0x000${n}\n`, mem_info_vram_total: String(totalMB * 2 ** 20), mem_info_vram_used: String(usedMB * 2 ** 20), gpu_metrics: Buffer.from([128, 0, format, 1]) };
      for (const [k, v] of Object.entries(files)) writeFileSync(path.join(d, k), v);
    };
    writeFileSync(path.join(dir, 'nvidia-smi'), '#!/bin/sh\necho "Card A, 4000"\n', { mode: 0o755 });
    const run = (hardware) => {
      const code = `import importlib.util as u, sys
s = u.spec_from_file_location("hw", "quantize/hardware.py"); m = u.module_from_spec(s); sys.modules["hw"] = m; s.loader.exec_module(m)
real = m._amd; m._amd = lambda: real(${JSON.stringify(path.join(dir, 'drm'))})
h = m.detect_hardware(); print(h.gpu_name, h.gpu_vram_mb, h.usable_mb() == int(h.ram_available_mb * 0.6))`;
      const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, CORONA_DATA_DIR: dir, NEUROCLAW_HARDWARE: hardware };
      for (const k of ['NEUROCLAW_SETTINGS_FILE', 'NEUROCLAW_MEM_MB', 'NEUROCLAW_GPU_VRAM_MB']) delete env[k];
      const r = spawnSync('python3', ['-c', code], { cwd: ROOT, env, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    assert.equal(run('amd'), 'None 0 True', 'no AMD card');
    card(0, 1, 24000, 0, '0x10de');
    card(1, 2, 512, 100);
    assert.equal(run('amd'), 'AMD graphics (0x0001) 0 True', 'built in: normal memory');
    card(2, 1, 16000, 1000);
    assert.equal(run('amd'), 'AMD graphics (0x0002) 15000 False', 'the separate card, its free memory');
    assert.equal(run('cpu=2,gpu=amd'), 'AMD graphics (0x0002) 15000 False');
    assert.equal(run('amd,gpu=off'), 'None 0 True');
    assert.equal(run(''), 'Card A 4000 False', 'nothing set: AMD is not looked at');
  } finally { removeDir(dir); }
});

test('over HTTP: the switches save, and the report says what set them and that there is no GPU code', async () => {
  const dataDir = tempDir('nc-hwweb-');
  const srv = await startServer({ dataDir });
  try {
    const saved = await api(srv.url, '/api/app-settings', { method: 'POST', body: { hardware: { cpu: '2', gpu: 'off' } } });
    assert.equal(saved.status, 200, saved.text);
    const r = (await api(srv.url, '/api/hardware')).json;
    assert.equal(r.flags.cpu, Math.min(2, cpus().length));
    assert.equal(r.flags.gpu, 'off');
    assert.equal(r.from.cpu, 'Settings');
    assert.equal(r.from.ram, 'automatic');
    assert.match(r.note, /no GPU, NPU or TPU code/);
    assert.equal((await api(srv.url, '/api/app-settings', { method: 'POST', body: { hardware: { cpu: '7000' } } })).status, 400);
    assert.equal((await api(srv.url, '/api/app-settings', { method: 'POST', body: { hardware: { gpu: 'amd' } } })).status, 200);
    const amd = (await api(srv.url, '/api/hardware')).json;
    assert.equal(amd.flags.gpu, 'amd');
    assert.match(amd.note, /gpu=amd is set/);
  } finally { await srv.stop(); removeDir(dataDir); }
});
