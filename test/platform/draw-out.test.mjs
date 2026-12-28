/**
 * Drawing the old part of a chat back out of the model instead of compacting it (open-model/draw-out.ts): when it is
 * worth it, what goes in afterwards, and that nothing else changes. That Kimi's own state is left alone is tested on
 * the tiny Kimi in small-kimi.test.mjs; how much it still knows is measured on the real one (docs/DRAW_OUT.md).
 *
 * Needs the built dist/ (node scripts/build-backend.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dist, ensureBuilt } from './helpers.mjs';

ensureBuilt();
const D = await import(dist('models && skills/core/open-model/draw-out.js'));
const { turnsFromHistory } = await import(dist('models && skills/core/open-model/open-brain.js'));
const { cleanTurns } = await import(dist('interface/workbench/context-cleaner.js'));

const SYSTEM = { role: 'system', content: 'Be kind.' };
const chat = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `turn ${i}` }));
const words = (turns) => turns.reduce((n, t) => n + t.content.split(' ').length, 0);

test('off unless it is switched on, and then a chat is no longer cut at 12 turns or folded into a summary', () => {
  assert.equal(D.drawOutOn({}), false);
  assert.equal(D.drawOutOn({ NEUROCLAW_DRAW_OUT: 'on' }), true);
  const history = chat(30).map((t) => `${t.role}: ${t.content}`);
  assert.equal(turnsFromHistory(history).length, 12);
  process.env.NEUROCLAW_DRAW_OUT = 'on';
  try { assert.equal(turnsFromHistory(history).length, 30); } finally { delete process.env.NEUROCLAW_DRAW_OUT; }
  const long = chat(30).map((t) => ({ ...t, content: `${t.content} ${'word '.repeat(200)}` }));
  assert.ok(cleanTurns(long, { budgetChars: 4000 }).report.folded > 0);
  assert.equal(cleanTurns(long, { budgetChars: 4000, fold: false }).turns.length, 30);
});

test('it is drawn out only when that is less work than keeping it', () => {
  const speeds = { readMs: 50, writeMs: 300 };
  const easy = { ...speeds, old: 800, rest: 400, growth: 100, room: 3400, rereads: 0, drawn: 200 };
  assert.equal(D.worthDrawing(easy).worth, false, 'a chat that is still held and fits costs nothing to keep');
  assert.equal(D.worthDrawing({ ...easy, rereads: 0.8 }).worth, true, 'one that is read again most of the time does');
  assert.equal(D.worthDrawing({ ...easy, old: 2600 }).worth, true, 'so does one that is about to stop fitting');
  assert.equal(D.worthDrawing({ ...easy, old: 150, rereads: 1 }).worth, false, 'what comes out would be longer');
  assert.equal(D.worthDrawing({ ...easy, rereads: 0.8, writeMs: 60_000 }).worth, false, 'nor when writing is that slow');
});

test('what came out stands for exactly the turns it came from', () => {
  const all = chat(10), covers = D.oldTurns(all);
  assert.equal(covers, 6, 'the newest four stay word for word');
  assert.equal(D.oldTurns(chat(4)), 0);
  assert.equal(D.oldTurns([...chat(6), { role: 'assistant', content: '', toolCalls: [{ name: 'a', arguments: {} }] }, { role: 'tool', content: 'b' }, { role: 'assistant', content: 'c' }]) % 2, 0, 'never between a command and its result');
  const d = new D.DrawnOut();
  assert.equal(d.apply([SYSTEM, ...all]).covers, 0);
  d.keep([SYSTEM, ...all], covers, 'the notes');
  const longer = [{ role: 'system', content: 'Other instructions.' }, ...all, { role: 'user', content: 'and now?' }];
  const r = d.apply(longer);
  assert.equal(r.covers, 6);
  assert.deepEqual(r.turns, [longer[0], { role: 'user', content: D.DRAWN_ASK }, { role: 'assistant', content: 'the notes' }, ...longer.slice(7)]);
  // Another chat, or an edited old message, gets its own words.
  const edited = longer.map((t, i) => (i === 2 ? { ...t, content: 'something else' } : t));
  assert.equal(d.apply(edited).turns, edited);
  // Drawn again later: the one that stands for the most is used.
  d.keep(longer, 8, 'newer notes');
  assert.equal(d.apply(longer).text, 'newer notes');
  for (let i = 0; i < 100; i++) d.keep([{ role: 'user', content: `${i}` }, { role: 'assistant', content: 'x' }], 2, 'n');
  assert.equal(d.size, 64);
});

test('a chat that could not be drawn out in time loses its oldest exchanges, never the instructions, the notes or the new message', () => {
  const all = [SYSTEM, ...chat(9)];
  assert.deepEqual(D.fitTurns(all, 1000, words), all);
  const cut = D.fitTurns(all, 9, words);
  assert.deepEqual(cut, [SYSTEM, ...all.slice(-3)]);
  assert.equal(cut[1].role, 'user');
  const notes = [SYSTEM, { role: 'user', content: D.DRAWN_ASK }, { role: 'assistant', content: 'the notes' }, ...chat(9)];
  assert.deepEqual(D.fitTurns(notes, 1, words, true), [...notes.slice(0, 3), notes.at(-1)]);
});

test('what the person said that did not come out goes back in beside it, word for word', () => {
  const said = (...m) => m.flatMap((content) => [{ role: 'user', content }, { role: 'assistant', content: 'Good, 99 of them.' }]);
  const turns = said('We have 9 days, from May 6.', 'Ilse has a bad knee, so not more than 8 kilometers a day.', 'What should we pack?', 'I cannot eat shellfish.', 'Fine, thanks!');
  const text = 'You go with Ilse for nine days, starting on May 6.';
  assert.deepEqual(D.leftOut(turns, text), ['Ilse has a bad knee, so not more than 8 kilometers a day.', 'I cannot eat shellfish.']);
  assert.ok(D.wholeDrawing(turns, text).startsWith(text) && D.wholeDrawing(turns, text).endsWith('- I cannot eat shellfish.'));
  assert.equal(D.leftOut(said('The function is called confirm_sale.'), 'It runs once the payment is confirmed and the function is called.').length, 1, 'a name counts only as a whole');
  const all = `${text} Ilse has a bad knee: at most 8 kilometers. You eat no shellfish.`;
  assert.equal(D.wholeDrawing(turns, all), all);
});
