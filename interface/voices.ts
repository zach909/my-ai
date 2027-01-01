/**
 * The voices of the text to voice net skill, as the person keeps them: which one speaks, the ones they made, and whether
 * replies are read aloud in the chat and in the popup (both off until turned on). Kept in `voices.json`.
 *
 * The sound is made on this computer by core/voice-box.ts; how unknown words are read is the learned part
 * (core/reading-net.ts), switched with the other net skills as "reader".
 */
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { aiSkillOn } from '../models && skills/core/ai-skill-switch.js';
import { writeJsonAtomic } from '../models && skills/core/atomic-write.js';
import { baseDir } from '../models && skills/core/user-context.js';
import { DEFAULT_VOICE, VOICES, dialsOf, findVoice, speak, wavOf, type Voice, type VoiceDials } from '../models && skills/core/voice-box.js';

const MAX_OWN = 100;
export type ReadPlace = 'chat' | 'popup';
interface Data { chosen: string; chat: boolean; popup: boolean; own: Voice[] }
export class VoicesError extends Error {}

const file = (): string => path.join(baseDir(), 'voices.json');
function load(): Data {
  let d: Partial<Data> = {};
  try { d = (JSON.parse(readFileSync(file(), 'utf8')) ?? {}) as Partial<Data>; } catch { /* none kept yet */ }
  const own = (Array.isArray(d.own) ? d.own : []).filter(v => v && typeof v.id === 'string' && typeof v.name === 'string')
    .map(v => ({ id: v.id, name: v.name, about: 'Made by you', group: 'Yours', dials: dialsOf(v.dials) }));
  return { chosen: typeof d.chosen === 'string' ? d.chosen : DEFAULT_VOICE, chat: d.chat === true, popup: d.popup === true, own };
}

export const voiceById = (id: string): Voice | null => load().own.find(v => v.id === id) ?? findVoice(id);
export function chosenVoice(): Voice { return voiceById(load().chosen) ?? findVoice(DEFAULT_VOICE)!; }
export const readsAloud = (where: ReadPlace): boolean => load()[where];

export function voicesStatus(): { chosen: Voice; chat: boolean; popup: boolean; voices: Voice[] } {
  const d = load();
  return { chosen: chosenVoice(), chat: d.chat, popup: d.popup, voices: [...d.own, ...VOICES] };
}

/** One change: { voice } picks, { save: { id?, name, dials } } keeps and picks one of your own, { forget } drops it, { chat } and { popup } are the read-aloud switches. */
export function changeVoices(b: Record<string, unknown>): void {
  const d = load();
  if (typeof b.voice === 'string') {
    if (!d.own.some(v => v.id === b.voice) && !findVoice(b.voice)) throw new VoicesError('There is no such voice.');
    d.chosen = b.voice;
  } else if (b.save && typeof b.save === 'object') {
    const s = b.save as Record<string, unknown>, name = String(s.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) throw new VoicesError('Give the voice a name.');
    const same = d.own.find(v => v.name.toLowerCase() === name.toLowerCase());
    if (!same && VOICES.some(v => v.name.toLowerCase() === name.toLowerCase())) throw new VoicesError(`${name} is a built-in voice. Pick another name.`);
    if (!same && d.own.length >= MAX_OWN) throw new VoicesError(`You have ${MAX_OWN} voices. Delete one first.`);
    if (same) { same.dials = dialsOf(s.dials); d.chosen = same.id; }
    else { const v = { id: `own-${randomBytes(6).toString('hex')}`, name, about: 'Made by you', group: 'Yours', dials: dialsOf(s.dials) }; d.own.unshift(v); d.chosen = v.id; }
  } else if (typeof b.forget === 'string') {
    if (!d.own.some(v => v.id === b.forget)) throw new VoicesError('Only voices you made can be deleted.');
    d.own = d.own.filter(v => v.id !== b.forget);
    if (d.chosen === b.forget) d.chosen = DEFAULT_VOICE;
  } else if (typeof b.chat === 'boolean') d.chat = b.chat;
  else if (typeof b.popup === 'boolean') d.popup = b.popup;
  else throw new VoicesError('Send { voice }, { save }, { forget }, { chat } or { popup }.');
  writeJsonAtomic(file(), { version: 1, ...d, own: d.own.map(({ id, name, dials }) => ({ id, name, dials })) });
}

/** A text as a WAV file in a voice (the chosen one unless given), or null when there is nothing to say. */
export function sayWav(text: string, opts: { dials?: VoiceDials; sampleRate?: number; maxSeconds?: number } = {}): Buffer | null {
  const samples = speak(text, opts.dials ?? chosenVoice().dials, { rate: opts.sampleRate, maxSeconds: opts.maxSeconds, net: aiSkillOn('reader') });
  return samples && wavOf(samples, opts.sampleRate);
}

/**
 * The page side: ncSpeak.say(text, extra) plays a text (extra: { voice }, { dials } or { where } for the read-aloud
 * switches), a new one stops the last; stop(); on() is true while it speaks. say() gives null when reading aloud is off.
 * ncSpeak.loud, when set, is told how loud what plays is, a digit per 100 ms, and '' when it stops. Spliced into page templates, so it holds no
 * backticks, no backslashes and no dollar-brace.
 */
export const SPEAK_CLIENT_JS = `
var ncSpeak = (function () {
  var audio = null, url = '', turn = 0, waiting = false, halt = null, heard = false;
  function loud(digits) { heard = !!digits; if (api.loud) api.loud(digits); }
  /* A WAV (16 bits, one channel, 44 bytes of header) as one digit per 100 ms. */
  function loudness(bytes) {
    var v = new DataView(bytes), step = Math.round(v.getUint32(24, true) / 10), n = Math.floor((bytes.byteLength - 44) / 2), out = [], top = 1;
    for (var i = 0; i < n; i += step) {
      var sum = 0, end = Math.min(n, i + step);
      for (var k = i; k < end; k += 4) { var s = v.getInt16(44 + k * 2, true); sum += s * s; }
      out.push(Math.sqrt(sum / ((end - i) / 4))); top = Math.max(top, out[out.length - 1]);
    }
    return out.map(function (x) { return Math.min(9, Math.round(9 * Math.sqrt(x / top))); }).join('');
  }
  /* Over the chat, a button to stop it. */
  function button(on) {
    if (!on) { if (halt) halt.remove(); halt = null; return; }
    halt = document.createElement('button'); halt.type = 'button'; halt.className = 'nc-btn'; halt.id = 'nc-speak-stop'; halt.textContent = 'Stop reading'; halt.onclick = stop;
    halt.style.cssText = 'position:fixed;left:50%;bottom:104px;transform:translateX(-50%);z-index:50'; document.body.appendChild(halt);
  }
  function stop() { turn++; if (heard) loud(''); button(false); waiting = false; if (audio) { audio.pause(); audio = null; } if (url) { URL.revokeObjectURL(url); url = ''; } }
  function say(text, extra) {
    stop(); var mine = turn, body = { text: String(text || '') }; for (var k in extra || {}) body[k] = extra[k];
    waiting = true;
    return fetch('/api/voices/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      if (r.status === 204) return null;
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || 'It could not be said.'); });
      return r.blob();
    }).then(function (b) {
      if (mine !== turn) return false;
      waiting = false; if (!b) return null;
      url = URL.createObjectURL(b); audio = new Audio(url); if (body.where === 'chat') button(true);
      return new Promise(function (done, fail) {
        /* With no way to play sound (no device, no player) some windows neither start nor say so. */
        var at = 0, stuck = setInterval(function () {
          if (mine !== turn || !audio) { clearInterval(stuck); return; }
          if (audio.currentTime > at) { at = audio.currentTime; return; }
          clearInterval(stuck); stop(); fail(new Error('This window could not play the sound.'));
        }, 5000);
        audio.onplaying = function () { audio && (audio.onplaying = null); if (api.loud) b.arrayBuffer().then(function (bytes) { if (mine === turn) loud(loudness(bytes)); }).catch(function () { /* it plays all the same */ }); };
        audio.onended = function () { if (mine === turn) stop(); done(true); };
        audio.onpause = function () { if (mine !== turn) done(false); };
        audio.onerror = function () { if (mine === turn) { stop(); fail(new Error('This window could not play the sound.')); } };
        audio.play().catch(function (e) { if (mine === turn) { stop(); fail(e); } else done(false); });
      });
    }).catch(function (e) { if (mine === turn) waiting = false; throw e; });
  }
  var api = { say: say, stop: stop, on: function () { return waiting || !!audio; }, loud: null };
  return api;
})();`;
