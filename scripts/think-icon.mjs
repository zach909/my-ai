/**
 * think-icon.mjs -- a small "AI is thinking" icon in the terminal, a different one for each Bun command
 * (owner, 2026-12-18: "make a icons of ai will thinking", "make one for each bun command").
 *
 *   import { startThinking } from './think-icon.mjs';
 *   const think = startThinking('get');   // shows  ⣀ getting the AI  12s  on the last line while it works
 *   ...
 *   think.stop();                         // also stops by itself when the process exits
 *
 * The icon is drawn from its own worker thread with direct writes to the terminal, so it keeps moving while the
 * model's forward passes hold the main thread (most commands here are synchronous number crunching). Every line the
 * command prints (console.* and process.stdout/stderr.write) first wipes the icon, prints, and the icon comes back
 * under it; while the command is in the middle of a line (a reply streaming in, a prompt), the icon waits.
 *
 * Shown only on a terminal: not in a pipe, a log file, CI or `--quiet` runs (no terminal there).
 * NEUROCLAW_THINK_ICON=0 turns it off. NO_COLOR drops the colour. Palette (AGENTS.md, VISUAL STYLE): silver and
 * dimmed white only, no orange, no blue. Node built-ins only.
 */
import { writeSync } from 'node:fs';
import { format } from 'node:util';

/**
 * One icon per command: the frames it cycles, how fast (ms a frame), and what it says beside them.
 * Each picture is about what that command does. Every frame of one icon has the same width.
 */
export const THINK_ICONS = {
  // looking around: a quarter-lit circle turning
  status: { frames: ['◐', '◓', '◑', '◒'], ms: 140, verb: 'checking the AI' },
  hardware: { frames: ['╺[▪]╸', '╸[▫]╺'], ms: 200, verb: 'looking at this computer' },
  // downloading: dots falling into a filling tray
  fetch: { frames: ['⡀', '⣀', '⣄', '⣤', '⣦', '⣶', '⣷', '⣿'], ms: 120, verb: 'downloading the model' },
  get: { frames: ['⠁', '⠂', '⠄', '⡀', '⣀', '⣄', '⣤', '⣦', '⣶', '⣷', '⣿', '⣀'], ms: 110, verb: 'getting the AI' },
  receive: { frames: ['  ⇣', ' ⇣ ', '⇣  ', ' ⇣ '], ms: 160, verb: 'receiving shared skills' },
  // converting / packing: a star turning like a gear
  convert: { frames: ['✶', '✷', '✸', '✹', '✺', '✹', '✸', '✷'], ms: 110, verb: 'converting to text weights' },
  pack: { frames: ['▖ ', '▘ ', ' ▝', ' ▗', '▄▄', '██', '▀▀', '  '], ms: 130, verb: 'packing release parts' },
  // Kimi's islands: a circle filling one quarter at a time
  kimi: { frames: ['◴', '◷', '◶', '◵'], ms: 140, verb: 'reading Kimi into islands' },
  // talking: a dot walking inside a speech bubble
  chat: { frames: ['(·  )', '( · )', '(  ·)', '( · )'], ms: 180, verb: 'thinking of a reply' },
  // measuring: a meter rising and falling
  bench: { frames: ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█', '▇', '▆', '▅', '▄', '▃', '▂'], ms: 80, verb: 'timing the model' },
  // pacing: a stopwatch hand going round
  pace: { frames: ['⏱·', '⏱:', '⏱⁝', '⏱⁞'], ms: 120, verb: 'timing each Neurons setting' },
  score: { frames: ['▁▃', '▂▅', '▃▇', '▅█', '▇▅', '█▃', '▅▂', '▃▁'], ms: 110, verb: 'scoring the text' },
  // sending: an arrow leaving
  share: { frames: ['·  ', '·→ ', '· →', '·  '], ms: 170, verb: 'sharing a skill' },
  // growing a skill: a signal running along three neurons
  skill: { frames: ['Y···', '·N··', '··N·', '···Y'], ms: 150, verb: 'growing a net skill' },
  // Kimi's reply path as a network (net.txt): a signal passing through a small web of nodes
  net: { frames: ['●╶┬╴○', '○╶┼╴○', '○╶┴╴●', '○╶┼╴○'], ms: 140, verb: 'building Kimi\'s network' },
  // remembering: a note slotted into a row and kept
  memory: { frames: ['▫▫▫', '▪▫▫', '▪▪▫', '▪▪▪', '▪▪▫', '▪▫▫'], ms: 160, verb: 'looking through its memory' },
  // thinking before answering: a thought going round before it is said
  'thinking-skill': { frames: ['◌ ·', '◍ ·', '● ·', '● ›'], ms: 170, verb: 'learning when to think first' },
  // translating: a word passing between two sides
  'translator-skills': { frames: ['«· »', '«·›»', '« ·»', '«‹·»'], ms: 160, verb: 'teaching the translators' },
  skills: { frames: ['○ ○ ○', '● ○ ○', '● ● ○', '● ● ●'], ms: 160, verb: 'listing net skills' },
  // the memory skill: a note being taken into the box where notes are kept
  memory: { frames: ['▫ ▭', ' ▫▭', '  ▣', '  ▭'], ms: 180, verb: 'looking through its memory' },
  'thinking-skill': { frames: ['○   ', '○ · ', '○ ··', '○ · '], ms: 190, verb: 'teaching when to think first' },
  'translator-skills': { frames: ['a→□', 'a⇢□', 'b→□', 'b⇢□'], ms: 170, verb: 'teaching the translators' },
  'train-island': { frames: ['◜', '◝', '◞', '◟'], ms: 110, verb: 'training an island' },
  'research-skill': { frames: ['⌕  ', ' ⌕ ', '  ⌕', ' ⌕ '], ms: 170, verb: 'teaching when to look things up' },
  'loop-neurons': { frames: ['yes··', '·no··', '··no·', '··yes'], ms: 130, verb: 'teaching the command neurons' },
  loops: { frames: ['↻1 ·2', '·1 ↻2', '↺1 ·2', '·1 ↺2'], ms: 160, verb: 'going round the commands' },
  'feature-skills': { frames: ['◆─◇─◇', '◇─◆─◇', '◇─◇─◆', '◇─◆─◇'], ms: 130, verb: 'teaching the features' },
  'loop-skill': { frames: ['↻', '↺'], ms: 260, verb: 'teaching the loop skill' },
  meanings: { frames: ['◇', '◈', '◆', '◈'], ms: 160, verb: 'finding shared meanings' },
  'neuron-code': { frames: ['⟨ ⟩', '⟨/⟩', '⟨ ⟩', '⟨·⟩'], ms: 200, verb: 'writing neuron code' },
  'island-switch': { frames: ['◯', '◉'], ms: 220, verb: 'switching an island' },
  'skill-switch': { frames: ['○', '●'], ms: 220, verb: 'switching a skill' },
  'ai-skills': { frames: ['○ ○', '● ○', '● ●', '○ ●'], ms: 200, verb: 'looking at every AI' },
  memory: { frames: ['▫▫▫', '▪▫▫', '▪▪▫', '▪▪▪'], ms: 200, verb: 'remembering' },
  'thinking-skill': { frames: ['◔', '◑', '◕', '●'], ms: 220, verb: 'teaching when to think first' },
  'translator-skills': { frames: ['a→▢', 'a↔▢', 'a←▢'], ms: 200, verb: 'teaching the translators' },
  'ai-connect': { frames: ['○  ●', '○─ ●', '○──●'], ms: 170, verb: 'connecting an AI to Kimi' },
  eyes: { frames: ['◡ ◡', '◠ ◠', '◉ ◉', '◠ ◠'], ms: 220, verb: 'fetching the eyes' },
  see: { frames: ['◉  ', ' ◉ ', '  ◉', ' ◉ '], ms: 180, verb: 'looking at the picture' },
  'sight-learn': { frames: ['◉→·', '◉→a', '◉→b', '◉→c'], ms: 200, verb: 'learning words for what the eyes see' },
  // the other Bun scripts
  'kimi-doc': { frames: ['✎   ', '✎·  ', '✎·· ', '✎···'], ms: 200, verb: 'Kimi is writing the document' },
  'zip-kimi': { frames: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'], ms: 90, verb: 'getting Kimi for the zip loop' },
  'zip-live': { frames: ['[   ]', '[=  ]', '[== ]', '[===]', '[ ==]', '[  =]'], ms: 140, verb: 'waiting for the reply' },
};

/** The fallback for a command with no picture of its own: the app's ring as a turning dot. */
export const DEFAULT_ICON = { frames: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'], ms: 90, verb: 'thinking' };

/** The icon for a command name (case and a leading "--" ignored). Pure, so it can be tested. */
export function iconFor(command) {
  const key = String(command || '').toLowerCase().replace(/^-+/, '');
  return THINK_ICONS[key] ?? { ...DEFAULT_ICON, verb: key ? `${key}: thinking` : DEFAULT_ICON.verb };
}

/** One drawn frame: the icon in silver, then what it is doing and the seconds so far, dimmed. Pure. */
export function frameLine(icon, i, seconds, { colour = true } = {}) {
  const f = icon.frames[i % icon.frames.length];
  const t = seconds >= 2 ? `  ${seconds}s` : '';
  return colour ? `\x1b[38;5;250m${f}\x1b[0m \x1b[2m${icon.verb}${t}\x1b[0m` : `${f} ${icon.verb}${t}`;
}

const NONE = { stop() {}, on: false };

/**
 * Start the icon for `command`. Returns { stop(), on }. Does nothing (on: false) when stderr is not a terminal,
 * NEUROCLAW_THINK_ICON=0, or the worker thread cannot start.
 */
export async function startThinking(command, { env = process.env, stream = process.stderr, verb } = {}) {
  if (env.NEUROCLAW_THINK_ICON === '0' || !stream.isTTY || env.CI) return NONE;
  let Worker;
  try { ({ Worker } = await import('node:worker_threads')); } catch { return NONE; }
  const icon = { ...iconFor(command), ...(verb ? { verb } : {}) };
  // [0] lock (0 free, 1 held)  [1] mid-line, so wait  [2] stop  [3] a frame is on screen
  const state = new Int32Array(new SharedArrayBuffer(16));
  const fd = stream.fd ?? 2;
  let worker;
  try {
    worker = new Worker(new URL('./think-icon-worker.mjs', import.meta.url), {
      workerData: { state, fd, frames: icon.frames, ms: icon.ms, verb: icon.verb, colour: !env.NO_COLOR, delay: 300 },
    });
    worker.unref();
    worker.on('error', () => {});
  } catch { return NONE; }

  const lock = () => { while (Atomics.compareExchange(state, 0, 0, 1) !== 0) { /* the worker holds it for one short write */ } };
  const unlock = () => Atomics.store(state, 0, 0);
  const wipe = () => { if (Atomics.load(state, 3)) { try { writeSync(fd, '\r\x1b[2K'); } catch { /* gone */ } Atomics.store(state, 3, 0); } };

  // Everything the command prints goes through here: wipe the icon, print, note whether a line is still open.
  const saved = { out: process.stdout.write, err: process.stderr.write, log: console.log, info: console.info, warn: console.warn, error: console.error };
  const put = (target, text) => {
    if (!text) return;
    lock();
    try {
      wipe();
      try { writeSync(target.fd ?? (target === process.stderr ? 2 : 1), text); } catch { /* a closed terminal */ }
      Atomics.store(state, 1, text.endsWith('\n') ? 0 : 1);
    } finally { unlock(); }
  };
  const wrap = (target) => function write(chunk, enc, cb) {
    const done = typeof enc === 'function' ? enc : cb;
    if (!target.isTTY) return (target === process.stdout ? saved.out : saved.err).call(target, chunk, enc, cb);
    put(target, typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(typeof enc === 'string' ? enc : 'utf8'));
    if (typeof done === 'function') done();
    return true;
  };
  process.stdout.write = wrap(process.stdout);
  process.stderr.write = wrap(process.stderr);
  // Bun's console does not go through process.stdout.write, so console.* is routed here too.
  console.log = (...a) => process.stdout.write(`${format(...a)}\n`);
  console.info = console.log;
  console.warn = (...a) => process.stderr.write(`${format(...a)}\n`);
  console.error = console.warn;

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    Atomics.store(state, 2, 1);
    lock();
    try { wipe(); } finally { unlock(); }
    process.stdout.write = saved.out; process.stderr.write = saved.err;
    console.log = saved.log; console.info = saved.info; console.warn = saved.warn; console.error = saved.error;
    try { worker.terminate(); } catch { /* gone */ }
  };
  process.once('exit', stop);
  return { stop, on: true };
}
