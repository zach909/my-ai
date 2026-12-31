#!/usr/bin/env node
/**
 * Really starts the built iPhone app in Apple's simulator (a Mac with Xcode) and talks to the server inside it:
 *
 *   node scripts/release/smoke-ios.mjs <path to NeuroClaw.app> [screenshot folder]
 *
 * The simulator shares the Mac's own 127.0.0.1, so the app's local address can be asked from here with the secret the
 * app made for itself. The words on the screen are read back from a screenshot with Apple's Vision, because a server
 * that answers says nothing about what a person sees. This is a simulator on a Mac: it says nothing about speed or
 * memory on a real iPhone.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg, tmpdir } from 'node:os';
import path from 'node:path';

const APP = path.resolve(process.argv[2] ?? '');
const SHOTS = path.resolve(process.argv[3] ?? path.join(tmpdir(), 'nc-ios'));
const ID = 'ai.neuroclaw.NeuroClaw';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Apple's own tool can hang for half an hour on a busy Mac, so it gets five minutes.
const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
const notice = (t) => console.log(process.env.GITHUB_ACTIONS ? `::notice title=iPhone app in the simulator::${t}` : t);
const fail = (t) => { throw new Error(t); };

async function until(what, seconds, f) {
  const end = Date.now() + seconds * 1000;
  let last = '';
  while (Date.now() < end) {
    try { const v = await f(); if (v) return v; } catch (e) { last = e.message; }
    await sleep(1000);
  }
  return fail(`${what}: not within ${seconds} s. ${last}`);
}

const READ = `import Vision
import Foundation
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([request])
print((request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " | "))
`;
function screen(udid, name) {
  mkdirSync(SHOTS, { recursive: true });
  const png = path.join(SHOTS, `${name}.png`);
  simctl('io', udid, 'screenshot', png);
  const script = path.join(tmpdir(), 'nc-read-screen.swift');
  writeFileSync(script, READ);
  return execFileSync('xcrun', ['swift', script, png], { encoding: 'utf8' }).trim();
}

const devices = Object.values(JSON.parse(simctl('list', 'devices', 'available', '-j')).devices).flat();
const phone = devices.filter((d) => /^iPhone/.test(d.name)).at(-1) ?? fail('this Xcode has no iPhone simulator');
console.log(`simulator: ${phone.name}`);
if (phone.state !== 'Booted') simctl('boot', phone.udid);
execFileSync('xcrun', ['simctl', 'bootstatus', phone.udid], { stdio: 'ignore', timeout: 900_000 }); // the first start of a simulator is slow

try {
  // A simulator started for the first time does its own work for minutes (indexing, first-run set-up) and leaves nothing
  // for an app: the same app took from 18 to 739 s to start on GitHub's Macs. So wait for the Mac to calm down first.
  const cores = availableParallelism(), settling = Date.now();
  while (loadavg()[0] > cores && Date.now() - settling < 480_000) await sleep(5000);
  const calm = `waited ${Math.round((Date.now() - settling) / 1000)} s for the simulator, load then ${loadavg()[0].toFixed(1)} on ${cores} cores`;
  console.log(calm);
  simctl('install', phone.udid, APP);
  // The app's own settings file. `defaults` asks the system's copy first; the file in the app's folder may be written later.
  const kept = (key) => {
    try { return simctl('spawn', phone.udid, 'defaults', 'read', ID, key).trim(); } catch { /* not there: read the file */ }
    const file = path.join(simctl('get_app_container', phone.udid, ID, 'data').trim(), 'Library/Preferences', `${ID}.plist`);
    return execFileSync('plutil', ['-extract', key, 'raw', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  };
  let base, cookie;
  const ask = (p, init = {}) => fetch(base + p, { ...init, headers: { cookie, ...init.headers }, signal: AbortSignal.timeout(120_000) });
  const open = async (seconds) => {
    const started = Date.now();
    simctl('launch', phone.udid, ID);
    await until(`the server inside the app (${calm})`, seconds, async () => {
      base = `http://127.0.0.1:${kept('phoneServerPort')}`;
      cookie = `nc_phone=${kept('phoneToken')}`;
      const r = await fetch(`${base}/api/status`, { headers: { cookie }, signal: AbortSignal.timeout(5000) });
      const said = await r.text();
      if (!r.ok || JSON.parse(said).running !== true) throw new Error(`/api/status answered ${r.status} ${said.slice(0, 200)}`);
      return true;
    });
    return ((Date.now() - started) / 1000).toFixed(1);
  };

  const first = await open(480);
  if ((await fetch(`${base}/`)).status !== 403) fail('a request without the app\'s secret was answered');
  const home = await (await ask('/')).text();
  if (!/id="input"/.test(home)) fail('the chat page is not the chat page');
  const os = (await (await ask('/api/ai-os')).json()).platform;
  if (os !== 'ios') fail(`the engine thinks it is on ${os}`);

  const chatAt = Date.now();
  const reply = await (await ask('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hi' }) })).json();
  if (typeof reply.response !== 'string' || !reply.response) fail(`no reply: ${JSON.stringify(reply).slice(0, 200)}`);
  const chat = ((Date.now() - chatAt) / 1000).toFixed(1);

  // What is saved stays: change a setting, close the app, open it again.
  const setting = { appearance: { reduceMotion: 'on' } };
  const saved = await ask('/api/app-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(setting) });
  if (!saved.ok) fail(`a setting was not saved: ${saved.status} ${(await saved.text()).slice(0, 200)}`);
  const words = await until('the chat on the screen', 60, () => { const t = screen(phone.udid, 'chat'); return /Type a message|Send/i.test(t) && t; });
  simctl('terminate', phone.udid, ID);
  const again = await open(120);
  const after = (await (await ask('/api/app-settings')).json()).settings?.appearance?.reduceMotion;
  if (after !== 'on') fail('a saved setting was gone after the app was closed and opened');

  notice(`${phone.name}: started in ${first} s, again in ${again} s; "hi" answered in ${chat} s (${calm}) with "${reply.response.replace(/\s+/g, ' ').slice(0, 90)}"; on screen: ${words.slice(0, 300)}`);
} catch (e) {
  let seen = '';
  try { seen = screen(phone.udid, 'failed'); } catch { /* the first error is the one that matters */ }
  let log = '';
  try { log = simctl('spawn', phone.udid, 'log', 'show', '--last', '4m', '--style', 'compact', '--predicate', 'process == "NeuroClaw" AND eventMessage BEGINSWITH "NeuroClaw:"').split('\n').slice(-15).join(' // '); } catch { /* same */ }
  console.log(`${process.env.GITHUB_ACTIONS ? '::error title=iPhone app in the simulator::' : ''}${e.message} On screen: ${seen.slice(0, 400)} Log: ${log.slice(0, 1500)}`);
  process.exitCode = 1;
} finally {
  try { simctl('shutdown', phone.udid); } catch { /* already off */ }
}
