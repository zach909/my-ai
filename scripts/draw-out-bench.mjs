/**
 * Does Kimi still know the older part of a chat when it was drawn back out of it (open-model/draw-out.ts), and what does
 * it cost? The same made-up chats (draw-out-chats.mjs), asked about the same way every time, with the old part:
 *
 *   all      word for word (what there is to know; the most it can get right)
 *   today    as the chat does it now: only the newest 12 turns
 *   compact  as the agent's compaction does it (workbench/compaction.ts), given as many characters as `drawn` took
 *   drawn    drawn back out of Kimi, only what it wrote
 *   checked  the same with the messages that did not come out put beside it (wholeDrawing): what the app does
 *   words    the person's own old messages word for word, without the replies: no network needed
 *   again    drawn out twice: the second time from the first
 *
 *   node scripts/build-backend.mjs
 *   CORONA_DATA_DIR=... node scripts/draw-out-bench.mjs [model folder] [--chats 1,2] [--ways drawn,today] [--out file.jsonl]
 *
 * Temperature 0, command code in and out, as in the app.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHATS } from './draw-out-chats.mjs';

const dist = (f) => import(pathToFileURL(path.resolve(import.meta.dirname, '..', 'dist', f)).href);
const { KimiLinearModel } = await dist('models && skills/core/open-model/kimi-model.js');
const { CommandGate, SAY, commandTurns, readProgram } = await dist('models && skills/core/open-model/command-io.js');
const { DRAWN_ASK, DRAWN_PIECES, DRAW_ASK, oldTurns, wholeDrawing } = await dist('models && skills/core/open-model/draw-out.js');
const { compact } = await dist('interface/workbench/compaction.js');

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const first = process.argv[2]?.startsWith('--') ? undefined : process.argv[2];
const dir = first ?? path.join(process.env.CORONA_DATA_DIR ?? path.join(os.homedir(), '.neuroclaw'), 'open-models', 'moonlight-16b');
const chats = arg('chats')?.split(',').map(Number) ?? CHATS.map((_, i) => i);
const ways = arg('ways')?.split(',') ?? ['all', 'drawn', 'checked', 'words', 'today', 'compact'];
// A run that was cut off goes on where it was: what is in --out already is not done again.
const before = arg('out') && existsSync(arg('out')) ? readFileSync(arg('out'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const log = (o) => { if (arg('out')) appendFileSync(arg('out'), JSON.stringify(o) + '\n'); };

const SYSTEM = { role: 'system', content: 'You are NeuroClaw, a personal AI that runs locally on its owner\'s own computer. You are helpful, direct and honest; if you do not know something, say so instead of guessing.\nWhat you say is plain text unless the person asks for code or a format.' };
const NOT_SAID = /not (been )?(mention|said|specif|told|provid|given|discuss|decid|stat|know|sure|have|includ)|n't (been )?(mention|said|sa[iy]|specif|told|tell|provid|given|discuss|decid|stat|know|have|includ)|no (mention|information|record)|unknown/i;
const right = (a, said) => (a.never ? NOT_SAID.test(said) : a.want.every((w) => w.test(said)) && !(a.not ?? []).some((n) => n.test(said)));

const kimi = new KimiLinearModel(dir, {});
const ids = (turns) => kimi.chatIds(commandTurns(turns));
const gated = () => ({ gate: new CommandGate([SAY]) });
/** What Kimi holds now: a conversation read once, that every question and the drawing out go on from. */
let held = { ids: [], seq: null };
/** Reads `want`, unless Kimi holds its beginning already. Milliseconds. */
function hold(want) {
  if (held.seq && held.ids.every((v, i) => v === want[i])) return 0;
  const t0 = Date.now(), seq = kimi.newSequence();
  kimi.prefillSequence(seq, want);
  held = { ids: want, seq };
  return Date.now() - t0;
}
/** Kimi, but every new conversation starts from a copy of the held one. */
const from = Object.assign(Object.create(kimi), {
  newSequence: () => {
    const c = kimi.config, n = held.ids.length;
    return {
      cached: held.ids.slice(),
      kda: held.seq.kda.map((k) => k && { state: k.state.slice(), convHist: k.convHist.slice() }),
      mla: held.seq.mla.map((m) => m && { lat: m.lat.slice(0, n * c.kvLora), rot: m.rot.slice(0, n * c.qkRope) }),
    };
  },
});
const write = (prompts, maxTokens) => from.generateMany(prompts, prompts.map(() => ({ maxTokens, temperature: 0, gated: gated() })));

/** Every question about `turns`, asked on its own. The answers are written together (batch-decode.ts). */
function answers(turns, asks) {
  const all = asks.map((a) => ids([...turns, { role: 'user', content: a.q }]));
  let same = 0;
  while (all.every((x) => x[same] === all[0][same])) same++;
  const readMs = hold(all[0].slice(0, same)), t0 = Date.now();
  return { said: write(all, 80).map((r) => readProgram(r.text).text.trim()), pieces: same, readMs, ms: Date.now() - t0 };
}
/** Kimi has read `turns` (the last one its own): it writes out what it holds, as KimiLinearModel.readOn does. */
function drawOut(turns) {
  const all = ids(turns), end = kimi.pieces.idOf('<|im_end|>'), chat = all.slice(0, all.lastIndexOf(end));
  const readMs = hold(chat), ask = ids([{ role: 'system', content: '' }, { role: 'user', content: DRAW_ASK }]), t0 = Date.now();
  const [r] = write([[...chat, ...ask.slice(ask.indexOf(end))]], DRAWN_PIECES);
  return { text: readProgram(r.text).text.trim(), stoppedBy: r.stoppedBy, pieces: r.newTokens, read: chat.length, readMs, ms: Date.now() - t0 };
}
const back = (text) => [{ role: 'user', content: DRAWN_ASK }, { role: 'assistant', content: text }];

const total = {};
for (const c of chats) {
  const { name, turns, asks } = CHATS[c], old = oldTurns(turns), tail = turns.slice(old);
  let drawn = before.find((x) => x.chat === name && x.drawn)?.drawn ?? null, again = before.find((x) => x.chat === name && x.again)?.again ?? null;
  if (!drawn && ways.some((w) => ['drawn', 'checked', 'again', 'compact'].includes(w))) {
    drawn = drawOut([SYSTEM, ...turns]);
    console.log(`\n== ${name}: read in ${(drawn.readMs / 1000).toFixed(0)} s, drawn out in ${(drawn.ms / 1000).toFixed(0)} s (${drawn.pieces} pieces, ${drawn.stoppedBy})\n${drawn.text}\n`);
    log({ chat: name, drawn });
  }
  for (const way of ways) {
    if (way === 'drawn' && ways.includes('again') && !again) {
      again = drawOut([SYSTEM, ...back(drawn.text), ...tail]);
      console.log(`-- drawn out again (${again.pieces} pieces, ${again.stoppedBy})\n${again.text}\n`);
      log({ chat: name, again });
    }
    const done = before.find((x) => x.chat === name && x.way === way && x.pieces);
    if (done) {
      const mine = before.filter((x) => x.chat === name && x.way === way && x.q), t = (total[way] ??= { good: 0, asked: 0, pieces: 0 });
      t.good += mine.filter((x) => x.ok).length; t.asked += mine.length; t.pieces += done.pieces;
      continue;
    }
    const history = way === 'all' ? turns : way === 'today' ? turns.slice(-12)
      : way === 'checked' ? [...back(wholeDrawing(turns.slice(0, old), drawn.text)), ...tail]
      : way === 'words' ? [...back(`You said, in this order:\n${turns.slice(0, old).filter((t) => t.role === 'user').map((t) => `- ${t.content}`).join('\n')}`), ...tail]
      : way === 'drawn' ? [...back(drawn.text), ...tail] : way === 'again' ? [...back(again.text), ...tail]
        // The first message is never folded, and the summary goes in as an instruction: as context-cleaner.ts does it.
        : compact(turns, { budgetChars: 1, threshold: 1, keepRecent: tail.length, summaryChars: drawn.text.length }).messages.map(({ role, content }) => ({ role, content }));
    let good = 0;
    const r = answers([SYSTEM, ...history], asks), pieces = r.pieces;
    asks.forEach((a, i) => {
      const ok = right(a, r.said[i]);
      good += ok;
      console.log(`${way.padEnd(8)}${ok ? 'right' : 'WRONG'}  ${a.q}  ->  ${r.said[i].replace(/\s+/g, ' ').slice(0, 220)}`);
      log({ chat: name, way, q: a.q, by: a.by ?? 'person', ok, said: r.said[i] });
    });
    log({ chat: name, way, pieces, readMs: r.readMs, answersMs: r.ms });
    const t = (total[way] ??= { good: 0, asked: 0, pieces: 0 });
    t.good += good; t.asked += asks.length; t.pieces += pieces;
    console.log(`${way}: ${good} of ${asks.length}, ${pieces} pieces\n`);
  }
}
console.log(total);
kimi.close();
