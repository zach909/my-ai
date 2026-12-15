/**
 * Mind chat: talk with the AI using a headset instead of a keyboard, and hear it answer out loud.
 * Owner's request, 2026-12-15: "I talk to the brain with my brain, it responds talking, and I talk back using my brain."
 *
 * How a turn goes (honest about what EEG can carry: a choice, not a sentence):
 *   1. The AI speaks its reply, then offers two things you might say next ("Ideas", from /api/chat/ideas, or yes / no).
 *   2. It says: "imagine squeezing your LEFT hand for the first, RIGHT hand for the second". A tone marks the start.
 *   0. (FBCSP decoder) A one-minute warm-up first: it asks you to imagine left, then right, twelve times, and uses those
 *      minutes only to line your head up with the 109 people it learned from (no labels are used). --warmup SECONDS.
 *   3. It reads the decoder's window of EEG after the cue (3.5 s from 0.5 s for FBCSP), and the decoder (decoder.mjs)
 *      picks left or right. Below `--sure` (default 0.7 for FBCSP: about 3 in 4 right on the 109 people, against 2 in
 *      3 when it always answers) it asks again instead of guessing; `--tries` (default 5) unsure tries in a row stop.
 *   4. The chosen line is sent to the AI as your message (POST /api/chat), and the loop starts again.
 *
 * Where the EEG comes from (no third-party code; any of these):
 *   --udp PORT      UDP datagrams of text: each line one sample, comma- or space-separated values, one per channel, in
 *                   the decoder's channel order (or a first line "channels: C3,C4,..." naming them). OpenBCI GUI's
 *                   networking widget and most acquisition programs can send plain UDP lines.
 *   --stdin         the same lines on standard input (pipe from any program)
 *   --replay F.edf  replay a recorded EDF file as if live (the test: a held-out PhysioNet run; its own cues pick the
 *                   answers, and the log shows whether the decoder read them right)
 * Voice: `spd-say` (Debian's speech-dispatcher, part of the OS) when it is installed, otherwise the text is printed.
 *
 *   node training/brain/mind-chat.mjs --decoder decoder.json --replay S004R08.edf --offline
 *   node training/brain/mind-chat.mjs --decoder decoder.json --udp 12345 --server http://127.0.0.1:7861
 * Off by default and opt-in by hand. It never opens a browser.
 */
import { readFileSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import dgram from 'node:dgram';
import { readEDF } from './edf.mjs';
import { decode, warmup } from './decoder.mjs';

/** A rolling buffer of the decoder's channels, filled from any source. */
export class Stream {
  constructor(channels, rate, seconds = 8) { this.channels = channels; this.rate = rate; this.size = Math.round(rate * seconds); this.buf = channels.map(() => new Float32Array(this.size)); this.n = 0; this.order = null; this.waiters = []; }
  /** One text line: "channels: a,b,c" or a sample. */
  line(text) {
    const t = text.trim(); if (!t) return;
    if (/^channels\s*:/i.test(t)) { const names = t.split(':')[1].split(/[,\s]+/).filter(Boolean).map((s) => s.replace(/\./g, '')); this.order = this.channels.map((c) => names.findIndex((x) => x.toLowerCase() === c.toLowerCase())); return; }
    const v = t.split(/[,\s]+/).map(Number); if (v.some((x) => !Number.isFinite(x))) return;
    this.push(this.channels.map((_, i) => v[this.order ? this.order[i] : i] ?? 0));
  }
  push(sample) { const k = this.n % this.size; for (let c = 0; c < this.buf.length; c++) this.buf[c][k] = sample[c]; this.n++; this.waiters = this.waiters.filter((w) => (this.n >= w.at ? (w.resolve(), false) : true)); }
  /** The last `len` samples of every channel. */
  last(len) { return this.buf.map((b) => { const out = new Float32Array(len); for (let i = 0; i < len; i++) out[i] = b[(this.n - len + i + this.size * 4) % this.size]; return out; }); }
  until(count) { return new Promise((resolve) => (this.n >= count ? resolve() : this.waiters.push({ at: count, resolve }))); }
}

export function speaker() {
  const ok = spawnSync('sh', ['-c', 'command -v spd-say'], { encoding: 'utf8' }).status === 0;
  return (text) => { console.log(`AI: ${text}`); if (ok) spawn('spd-say', ['--wait', text], { stdio: 'ignore' }); };
}

async function post(server, path, body) {
  const res = await fetch(new URL(path, server), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** One choice: cue, read the window, decode. Returns { choice: 0|1|null, result }. */
export async function choose(stream, dec, { say, start = dec.window.start, seconds = dec.window.seconds, sure = 0.6, cueAt, align = null } = {}) {
  const rate = stream.rate, len = Math.round(seconds * rate);
  const at = cueAt ?? stream.n;
  await stream.until(at + Math.round(start * rate) + len);
  const end = at + Math.round(start * rate) + len, back = stream.n - end;
  const win = stream.last(len + back).map((x) => x.subarray(0, len));
  const r = decode(dec, win, rate, align);
  const k = dec.classes.indexOf('left') >= 0 ? (r.label === 'left' ? 0 : r.label === 'right' ? 1 : null) : dec.classes.indexOf(r.label);
  if (r.sure < sure) { say?.('I could not tell. Try once more.'); return { choice: null, result: r }; }
  return { choice: k, result: r };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k, f) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : f; };
  const has = (k) => args.includes('--' + k);
  const decFile = opt('decoder');
  if (!decFile || !existsSync(decFile)) { console.error('--decoder decoder.json is required (train one: node training/brain/decoder.mjs train --out decoder.json)'); process.exit(2); }
  const dec = JSON.parse(readFileSync(decFile, 'utf8'));
  const say = has('quiet') ? (t) => console.log(`AI: ${t}`) : speaker();
  const replayLen = opt('replay') ? readEDF(readFileSync(opt('replay'))).duration + 1 : 8;
  const stream = new Stream(dec.channels, dec.rate, replayLen);
  const server = opt('server', 'http://127.0.0.1:7861'), offline = has('offline');
  let replayCues = null;
  if (opt('replay')) {
    // Replay a recording at real speed (or --fast). Its own cues stand in for "imagine now": the honest test.
    const edf = readEDF(readFileSync(opt('replay')));
    const sig = dec.channels.map((c) => edf.signals.find((s) => s.label.replace(/\./g, '').trim().toLowerCase() === c.toLowerCase()));
    if (sig.some((s) => !s)) { console.error('the recording lacks some of the decoder\'s channels'); process.exit(2); }
    replayCues = edf.annotations.filter((a) => ['T1', 'T2'].includes(a.text.trim())).map((a) => ({ at: Math.round(a.onset * dec.rate), truth: a.text.trim() === 'T1' ? 0 : 1 }));
    const total = sig[0].data.length, step = Math.round(dec.rate / 10);
    let i = 0;
    const feed = () => { const end = Math.min(total, i + step); for (; i < end; i++) stream.push(sig.map((s) => s.data[i])); if (i < total) setTimeout(feed, has('fast') ? 0 : 100); };
    feed();
  } else if (opt('udp')) {
    const sock = dgram.createSocket('udp4');
    sock.on('message', (m) => { for (const l of m.toString('utf8').split('\n')) stream.line(l); });
    sock.bind(Number(opt('udp')), '127.0.0.1');
  } else if (has('stdin')) {
    let rest = '';
    process.stdin.on('data', (d) => { const parts = (rest + d.toString('utf8')).split('\n'); rest = parts.pop(); for (const l of parts) stream.line(l); });
  } else { console.error('give an EEG source: --udp PORT, --stdin or --replay FILE.edf'); process.exit(2); }

  // Line this head up with the people the decoder learned from (FBCSP): windows of EEG, labels not used.
  let align = null;
  if (dec.method === 'fbcsp') {
    const len = Math.round((dec.window.start + dec.window.seconds) * dec.rate), skip = Math.round(dec.window.start * dec.rate), wins = [];
    if (replayCues) {
      // Replay: the recording's own cue windows, as the 109-person scores did (their labels are not looked at).
      const edf = readEDF(readFileSync(opt('replay'))), sig = dec.channels.map((c) => edf.signals.find((x) => x.label.replace(/\./g, '').trim().toLowerCase() === c.toLowerCase()));
      for (const c of replayCues) if (c.at + len <= sig[0].data.length) wins.push(sig.map((x) => x.data.subarray(c.at + skip, c.at + len)));
    } else {
      const total = Number(opt('warmup', 60)), rounds = Math.max(4, Math.round(total / 5));
      say(`First a one minute warm up so I can learn your head. Imagine squeezing the hand I name, until I name the next.`);
      for (let i = 0; i < rounds; i++) {
        say(i % 2 ? 'Right.' : 'Left.');
        const at = stream.n; await stream.until(at + len);
        wins.push(stream.last(len).map((x) => x.subarray(skip)));
        await stream.until(at + Math.round(5 * dec.rate));
      }
    }
    if (wins.length >= 4) { align = warmup(dec, wins); console.log(`warm-up: lined up on ${wins.length} windows`); }
    else console.log('warm-up: too little EEG; reading the raw head (expect close to chance)');
  }
  const history = [];
  let reply = 'Hello. I can hear you through your headset. Imagine squeezing your left hand for the first answer, your right hand for the second.';
  let right = 0, asked = 0, unsure = 0, cueIndex = 0;
  const sureAt = Number(opt('sure', dec.method === 'fbcsp' ? 0.7 : 0.6)), tries = Number(opt('tries', 5));
  for (let turn = 0; turn < Number(opt('turns', 6)); turn++) {
    say(reply);
    let options = ['yes', 'no'];
    if (!offline) { try { const r = await post(server, '/api/chat/ideas', { history }); if (Array.isArray(r.ideas) && r.ideas.length >= 2) options = r.ideas.slice(0, 2); } catch { /* yes / no */ } }
    say(`Left hand: ${options[0]}. Right hand: ${options[1]}.`);
    const cue = replayCues ? replayCues[cueIndex++] : null;
    if (replayCues && !cue) break;
    if (!replayCues) console.log('(beep) imagine now');
    const { choice, result } = await choose(stream, dec, { say, sure: sureAt, cueAt: cue?.at, align });
    if (cue) { console.log(`  decoder: ${result.label} (sure ${result.sure}); the recording's cue was ${cue.truth === 0 ? 'left' : 'right'}${choice === null ? ' (not sure enough: asks again)' : ''}`); if (choice !== null) { asked++; if (choice === cue.truth) right++; } }
    if (choice === null) { if (++unsure >= tries) { say('I cannot read you clearly right now. Let us stop here.'); break; } turn--; continue; }
    unsure = 0;
    const msg = options[choice];
    console.log(`you (by thought): ${msg}`);
    history.push({ role: 'user', content: msg });
    if (offline) reply = `You chose ${msg}.`;
    else { try { reply = (await post(server, '/api/chat', { message: msg, history })).response ?? '(no reply)'; } catch (e) { reply = `I could not reach the chat: ${e.message}`; } }
    history.push({ role: 'assistant', content: reply });
  }
  if (asked) console.log(`\nreplay check: of the ${asked} turns it answered, the decoder matched the recording's cue on ${right}`);
  process.exit(0);
}
