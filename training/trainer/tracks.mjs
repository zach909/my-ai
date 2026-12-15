// What the trainer can teach, and how each thing is judged on data it never trained on.
//
// A track is one skill. Every track splits its examples three ways by a hash of their CONTENT (not their position), so the
// same question can never be in two splits:
//   train  what the model learns from
//   val    what the trainer uses to decide keep-or-roll-back (it sees these scores, so they are slightly optimistic)
//   test   sealed: only reported, never used for any decision, so the number it gives is the honest one
//
// Kinds of track:
//   task   question -> answer, scored by accuracy (exact answer, or the domain's own judge where several answers are right)
//   text   plain prose, scored by loss in nats per byte (lower is better)
//
// Sources: the echo curriculum's ten domains with their own judges (training/echo), arithmetic, the repo's own docs and
// wiki, the cited open corpus (training_data/open_corpus), and topics a researcher drops in the inbox (see inbox()).
// Nothing here reads the chat, and nothing here reads the mesh's next-message guesses (owner's rule: that comparison
// never trains the mesh weights).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { DOMAINS, byId } from '../echo/domains.mjs';
import { makeSample, grade, tasksFor } from '../echo/echo.mjs';
import { makeExample as musicExample, rng as musicRng, LEVELS as MUSIC_LEVELS } from '../music/generate.mjs';
import { makeExample as sensesExample, rng as sensesRng, LEVELS as SENSES_LEVELS, LEVEL_NAMES as SENSES_NAMES, stagesMastered } from '../senses/curriculum.mjs';

const enc = (s) => new Uint8Array(Buffer.from(String(s), 'utf8'));

/** 0..99 from the content: the split never depends on order, seed or the size of the data. */
export function bucket(key) { return createHash('sha256').update(key).digest().readUInt32BE(0) % 100; }
export const splitOf = (key) => { const b = bucket(key); return b < 10 ? 'test' : b < 20 ? 'val' : 'train'; };

// ------------------------------------------------------------------ task tracks
/**
 * Draw `n` distinct examples of one split from a generator `gen(i) -> {input, target, key, judge?}`. Small example spaces
 * run out; then fewer than n come back, which the report shows.
 */
function draw(gen, split, n, fits, maxTries = n * 60) {
  const out = [], seen = new Set();
  for (let i = 0; out.length < n && i < maxTries; i++) {
    const ex = gen(i);
    if (!ex || seen.has(ex.key) || splitOf(ex.key) !== split || !fits(ex.input, ex.target)) continue;
    seen.add(ex.key); out.push(ex);
  }
  return out;
}

/** The echo curriculum: one track per domain, climbing its levels as each is mastered. Raw audio/pixel tasks are left to the
 *  bigger model sizes (they do not fit the small window and are skipped by `fits`). */
function echoTrack(domain) {
  const tasks = tasksFor(domain);
  return {
    id: `echo:${domain.id}`, kind: 'task', source: 'training/echo', levels: domain.levels.length,
    describe: `${domain.id}: repeat it exactly, then follow its rules (${tasks.join(', ')})`,
    gen(level, seed) {
      return (i) => {
        const task = tasks[i % tasks.length];
        const s = makeSample(domain, task, level, seed, Math.floor(i / tasks.length));
        const key = `${domain.id}|${level}|${task}|${Buffer.from(s.input).toString('hex')}`;
        const ruled = task === 'next' || task === 'finish';
        return { input: s.input, target: s.target, key, task,
          judge: ruled ? (ans) => grade(domain, s, ans) : null, maxLen: s.target.length + 8 };
      };
    },
  };
}

/** Arithmetic, written out as text ("37+45=" -> "82"). Level 0 one digit, then two, then three; + - * mixed. */
const arithmetic = {
  id: 'arithmetic', kind: 'task', source: 'generated', levels: 4,
  describe: 'whole-number + - * written as text; held-out pairs were never shown',
  gen(level, seed) {
    const hi = [10, 100, 1000, 10000][level];
    let x = (seed * 2654435761) >>> 0;
    const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
    return () => {
      const op = '+-*'[Math.floor(rnd() * 3)];
      const a = Math.floor(rnd() * hi), b = Math.floor(rnd() * (op === '*' ? Math.min(hi, 100) : hi));
      const r = op === '+' ? a + b : op === '-' ? a - b : a * b;
      const q = `${a}${op}${b}=`;
      return { input: enc(q), target: enc(String(r)), key: `arith|${q}`, task: op };
    };
  },
};

/** Music theory (training/music): keys, signatures, the circle of fifths, relative minors, scales, chords and
 *  progressions, from the owner's circle-of-fifths drawing. Open questions ("what key", "what can come next", "write a
 *  progression") are scored by the rules, not by one stored answer. */
const music = {
  id: 'music:theory', kind: 'task', source: 'training/music', levels: MUSIC_LEVELS,
  describe: 'keys, key signatures, circle of fifths, relative minors, scales, chords, progressions (rule-judged)',
  gen(level, seed) {
    return (i) => {
      const ex = musicExample(level, musicRng(seed * 1_000_003 + i), { mix: true });
      const judge = ex.judge;
      return { input: enc(ex.q), target: enc(ex.a), key: `music|${ex.q}`, task: ex.task,
        judge: (ans) => judge(Buffer.from(ans ?? []).toString('utf8')), maxLen: ex.a.length + 8 };
    };
  },
};

/** The senses curriculum (training/senses, owner's "EEG plan" 2026-12-15): colors, shades, tastes, the loop over all
 *  three, sound, speech sounds, singing. A level is mastered only when EVERY stage in it is at the mastery mark on its
 *  own (`mastered`), not just the average. More held-out questions per split, so each stage's share is big enough to
 *  measure. Off by default: offered only when NEUROCLAW_SENSES=on (run.mjs --senses sets it). */
export const senses = {
  id: 'senses:curriculum', kind: 'task', source: 'training/senses', levels: SENSES_LEVELS, valN: 144, testN: 288,
  describe: `staged senses: ${SENSES_NAMES.join(' -> ')} (every stage must be mastered before the next level)`,
  mastered: (result, level, at) => stagesMastered(result.counts ?? {}, level, at),
  gen(level, seed) {
    return (i) => {
      const ex = sensesExample(level, sensesRng(seed * 1_000_003 + i), i);
      const judge = ex.judge;
      return { input: enc(ex.q), target: enc(ex.a), key: `senses|${ex.q}`, task: ex.task,
        judge: judge ? (ans) => judge(Buffer.from(ans ?? []).toString('utf8')) : null, maxLen: ex.a.length + 8 };
    };
  },
};
export const sensesOn = () => /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_SENSES ?? '');

export const BUILTIN_TASK_TRACKS = [...DOMAINS.map(echoTrack), arithmetic, music];
/** The built-in task tracks, plus the ones behind a flag that is on right now (read at call time, not import time). */
export const builtinTaskTracks = () => [...BUILTIN_TASK_TRACKS, ...(sensesOn() ? [senses] : [])];

/** A question/answer track from the inbox: { q, a } pairs, scored exact. */
function qaTrack(id, pairs, source) {
  const rows = pairs.filter((p) => p && p.q != null && p.a != null).map((p) => ({ input: enc(p.q), target: enc(p.a), key: `${id}|${p.q}`, task: 'qa' }));
  return {
    id, kind: 'task', source, levels: 1, describe: `${rows.length} question/answer pairs`,
    gen() { return (i) => rows[i] ?? null; }, size: rows.length,
  };
}

// ------------------------------------------------------------------ text tracks
/** Cut text into paragraph-ish chunks and split them by content hash. */
function textSplits(id, docs) {
  const parts = { train: [], val: [], test: [] };
  for (const d of docs) {
    for (const chunk of d.split(/\n\s*\n/)) {
      const c = chunk.trim(); if (c.length < 40) continue;
      parts[splitOf(`${id}|${c}`)].push(c);
    }
  }
  const cat = (a) => new Uint8Array(Buffer.from(a.join('\n\n') + '\n\n', 'utf8'));
  return { train: cat(parts.train), val: cat(parts.val), test: cat(parts.test) };
}

function walkFiles(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n), s = statSync(p);
    if (s.isDirectory()) walkFiles(p, exts, out); else if (exts.includes(extname(n))) out.push(p);
  }
  return out;
}

function textTrack(id, describe, source, loadDocs) {
  let cache = null;
  return { id, kind: 'text', source, levels: 1, describe, splits() { return cache ??= textSplits(id, loadDocs()); } };
}

export function builtinTextTracks(root, { maxBookBytes = 400_000 } = {}) {
  const read = (f) => readFileSync(f, 'utf8');
  return [
    textTrack('text:repo-docs', "the project's own docs and wiki", 'docs/, wiki/',
      () => [...walkFiles(join(root, 'docs'), ['.md']), ...walkFiles(join(root, 'wiki'), ['.md'])].map(read)),
    textTrack('text:encyclopedia', 'encyclopedia articles from the cited open corpus', 'training_data/open_corpus/wikipedia_full',
      () => walkFiles(join(root, 'training_data/open_corpus/wikipedia_full'), ['.txt']).map(read)),
    textTrack('text:books', 'public-domain books from the cited open corpus (a slice of each)', 'training_data/open_corpus/gutenberg',
      () => walkFiles(join(root, 'training_data/open_corpus/gutenberg'), ['.txt']).map((f) => {
        const t = read(f), mid = Math.floor(t.length / 2); return t.slice(Math.max(0, mid - maxBookBytes / 2), mid + maxBookBytes / 2);
      })),
  ];
}

// ------------------------------------------------------------------ the inbox (topics from the researcher, or a person)
/**
 * Every file in `dir` becomes a track, so the researcher (or anyone) can hand the trainer something to learn without
 * touching code:
 *   <name>.txt / <name>.md      prose about a topic                     -> text track  "topic:<name>"
 *   <name>.json                 { topic?, source?, text?, qa?: [{q,a}] } -> text and/or task tracks
 *   <name>.jsonl                one { q, a } per line                    -> task track  "qa:<name>"
 * Only text goes in. The trainer never fetches anything itself.
 */
export function inboxTracks(dir) {
  const tracks = [];
  if (!existsSync(dir)) return tracks;
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f), ext = extname(f), name = basename(f, ext).replace(/[^\w.-]+/g, '-').slice(0, 60);
    try {
      if (ext === '.txt' || ext === '.md') {
        const t = readFileSync(p, 'utf8');
        tracks.push(textTrack(`topic:${name}`, `inbox topic ${name}`, `inbox/${f}`, () => [t]));
      } else if (ext === '.jsonl') {
        const rows = readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        tracks.push(qaTrack(`qa:${name}`, rows, `inbox/${f}`));
      } else if (ext === '.json') {
        const j = JSON.parse(readFileSync(p, 'utf8'));
        const src = j.source ? `inbox/${f} (${String(j.source).slice(0, 120)})` : `inbox/${f}`;
        if (j.text) tracks.push(textTrack(`topic:${name}`, j.topic ? `topic: ${String(j.topic).slice(0, 80)}` : `inbox topic ${name}`, src, () => [String(j.text)]));
        if (Array.isArray(j.qa) && j.qa.length) tracks.push(qaTrack(`qa:${name}`, j.qa, src));
      }
    } catch (e) {
      tracks.push({ id: `broken:${name}`, kind: 'broken', source: `inbox/${f}`, levels: 0, describe: `could not read: ${e.message}` });
    }
  }
  return tracks;
}

/** The examples of one split of a task track at one level. */
export function taskExamples(track, level, split, n, fits) {
  return draw(track.gen(level, 1), split, n, fits);
}

/** A training stream for a task track: endless distinct train-split examples. */
export function* trainStream(track, level, fits, seed = 1) {
  const gen = track.gen(level, seed);
  let any = false;
  for (let round = 0; ; round++) {
    for (let i = 0; i < (track.size ?? 1e9); i++) {
      const ex = gen(i + round * 7919);
      if (!ex) break;
      if (splitOf(ex.key) !== 'train' || !fits(ex.input, ex.target)) continue;
      any = true; yield ex;
    }
    if (!any) return;
  }
}

export { byId };
