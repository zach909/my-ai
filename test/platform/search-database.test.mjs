/**
 * The search database (core/search-database.ts): right pages on questions it was not adjusted on, silence on questions it
 * cannot answer, earlier replies only when they may be given again, private chats never read, and the real server
 * answering from it only with the Neurons dial under 50.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, api, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { SearchDatabase, searchDatabaseApplies, foundReply, FOUND_MARK } = await import(dist('models && skills/core/search-database.js'));
const { ChatHistoryStore } = await import(dist('models && skills/core/chat-history-store.js'));
const dirs = [];
const temp = (p) => { const d = tempDir(p); dirs.push(d); return d; };
after(() => dirs.forEach(removeDir));
const db = (over = {}) => new SearchDatabase({ wiki: () => [], notes: () => null, chats: () => null, ...over });

/** Written before the search was run on them, and the rules were not changed after seeing how these came out. Keep it that way. */
const IN_WIKI = [['what is a port skill', /port/i], ['what is the weight editor', /net maker/i], ['what is grow prune quantize', /grow/i], ['how does net search work', /net search/i], ['what are automated bots', /bot/i], ['explain the quantum neural net', /quantum/i], ['what is knowledge training', /knowledge/i], ['what is the net maker', /net maker/i], ['how does auto route work', /auto route/i], ['what is the zip workspace', /zip workspace/i], ['what is the short term buffer', /wake|memory|zip/i], ['what is the creativity checklist', /creativity/i], ['what is system access', /system access/i], ['describe wake sleep islands', /wake/i], ['what is peer sync', /self-improvement/i], ['what is recall floor', /wake/i], ['what is the extension builder', /builder/i], ['what does the referee do', /referee/i]];
const NOT_IN_WIKI = ['what is a state budget', 'how do I grow tomatoes', 'what is a bus route', 'how does a zip file work', 'what is a coral reef', 'who is the referee in the final', 'what is a school commons', 'how does a hub motor work', 'what is an island', 'where are the canary islands', 'how do bots cheat in games', 'what is a sensory deprivation tank', 'why does the sun shine', 'how do I edit a video', 'what is lucid motors', 'how do I prune roses', 'what is a neural tube', 'what is a privacy fence', 'how many ports does a macbook have', 'what is a search warrant', 'how does imagination library work', 'what is a brain freeze', 'when was the internet invented', 'what is quick bread', 'how do I sync my phone', 'what is a balance bike', 'what is a map projection', 'explain the terms of surrender', 'what is visual impairment', 'how do I share a taxi'];

test('on the real wiki it finds most pages and rarely answers what it does not know', () => {
  const wiki = db({ wiki: () => [path.join(ROOT, 'wiki')] });
  const right = IN_WIKI.filter(([q, page]) => page.test(wiki.answer(q)?.title ?? '')).length;
  const madeUp = NOT_IN_WIKI.filter(q => wiki.answer(q));
  console.log(`found ${right}/${IN_WIKI.length}, answered ${madeUp.length}/${NOT_IN_WIKI.length} it should have left: ${madeUp.join('; ')}`);
  assert.ok(right / IN_WIKI.length >= 0.75, `${right}/${IN_WIKI.length}`);
  assert.ok(madeUp.length / NOT_IN_WIKI.length <= 0.05, madeUp.join('; '));
});

test('only a dial set under 50 uses it', () => {
  assert.deepEqual([0, 25, 49, 50, 80, null, undefined, 'x'].map(searchDatabaseApplies), [true, true, true, false, false, false, false, false]);
});

test('notes: found, changed and deleted notes follow at once, and "my" never reads the wiki', () => {
  const notes = temp('sdb-notes-'); const wiki = temp('sdb-wiki-');
  writeFileSync(path.join(wiki, 'Dentist.md'), '# Dentist\n\nA dentist looks after teeth and gums, and this page says how that is done.\n');
  mkdirSync(path.join(notes, 'people'));
  const file = path.join(notes, 'people', 'dentist.md');
  const d = db({ wiki: () => [wiki], notes: () => notes });
  assert.equal(d.answer("who is my dentist"), null, 'the wiki page is not about mine');
  writeFileSync(file, '# Dentist\n\nDr. Okafor, Mill Road.\n');
  assert.match(d.answer("who's my dentist?").text, /Okafor/);
  writeFileSync(file, '# Dentist\n\nDr. Lindqvist, since March.\n');
  assert.match(d.answer("who's my dentist?").text, /Lindqvist/);
  rmSync(file);
  assert.equal(d.answer("who's my dentist?"), null);
});

test('a page is cut at its headings, and links between pages become words', () => {
  const wiki = temp('sdb-wiki-');
  writeFileSync(path.join(wiki, 'Lamp.md'), `# Lamp\n\nThe lamp is a [small light](Light.md) in the [[Room|hall]], see [this](https://example.org/x).\n\n## Bulb change\n\n${'Turn the lamp off and unscrew the bulb. '.repeat(60)}\n\n## Sources\n\n- a very long list of sources about the lamp and the bulb\n`);
  const d = db({ wiki: () => [wiki] });
  const lamp = foundReply(d.answer('what is the lamp'));
  assert.match(lamp, /a small light in the hall, see \[this\]\(https:\/\/example\.org\/x\)/);
  assert.match(lamp, new RegExp(`${FOUND_MARK}: the wiki page "Lamp"`));
  const bulb = d.answer('how does a bulb change work');
  assert.equal(bulb.heading, 'Bulb change');
  assert.ok(bulb.text.length <= 900 && bulb.text.endsWith('.'));
});

const chatDb = () => {
  const store = new ChatHistoryStore(temp('sdb-chats-'));
  let n = 0;
  const say = (q, a, meta, more = []) => {
    const id = `c${n++}`;
    store.saveChat(id, [{ role: 'user', content: q, timestamp: n }, { role: 'assistant', content: a, timestamp: n, ...(meta ? { meta } : {}) }, ...more]);
    return id;
  };
  return { store, say, d: db({ chats: () => store }) };
};

test('an earlier reply is given again to the same question only', () => {
  const { d, say } = chatDb();
  say('What is the tallest mountain?', 'Mount Everest.\n\nConfidence: 80%');
  say('hi', 'Hello! What shall we do?');
  assert.equal(d.answer('what is the tallest mountain').text, 'Mount Everest.');
  assert.equal(d.answer("What's the tallest mountain??").text, 'Mount Everest.');
  assert.equal(d.answer('Hi!').text, 'Hello! What shall we do?');
  assert.equal(d.answer('what is the smallest mountain'), null);
  assert.equal(d.answer('what is the tallest mountain', ['user: tell me about Peru', 'assistant: ...']), null, 'mid-chat the earlier turns may change the answer');
  assert.equal(d.answer('what is the tallest mountain', ['user: What is the tallest mountain?', 'assistant: Mount Everest.']), null, 'asked again: the AI answers');
});

test('replies that must not come back do not', () => {
  const { d, say } = chatDb();
  const details = (writer, toolCalls = []) => ({ details: { madeBy: { writer }, toolCalls } });
  say('what is a tapir', 'Bad answer', { reactions: ['👎'] });
  say('what is a quokka', 'From a tool', details('open-model', [{ plugin: 'x' }]));
  say('what is a numbat', 'A fixed sentence', details('app'));
  say('what is a bilby', `Found\n\n${FOUND_MARK}: the wiki page "Bilby".`);
  say('what is a dugong', 'I ran out of time before I could write anything.');
  say('what is an okapi', 'Meh', undefined, [{ role: 'user', content: 'What is an okapi?', timestamp: 9 }]);
  say('what is the weather today', 'Sunny');
  say('what is my name', 'Sam');
  say('open the garage', 'Done, it is open.');
  say('what is that', 'A lamp');
  say('what is a kiwi', 'A bird.', details('open-model'));
  for (const q of ['what is a tapir', 'what is a quokka', 'what is a numbat', 'what is a bilby', 'what is a dugong', 'what is an okapi', 'what is the weather today', 'what is my name', 'open the garage', 'what is that']) assert.equal(d.answer(q), null, q);
  assert.equal(d.answer('what is a kiwi').text, 'A bird.');
});

test('hidden, locked and deleted chats are gone from the next search', () => {
  const { d, say, store } = chatDb();
  const [a, b, c] = ['fig', 'plum', 'pear'].map(f => say(`what is a ${f}`, `A ${f} is a fruit.`));
  assert.deepEqual(['fig', 'plum', 'pear'].map(f => !!d.answer(`what is a ${f}`)), [true, true, true]);
  store.setHidden(a, true); store.lockChat(b, '1234'); store.deleteThread(c);
  assert.deepEqual(['fig', 'plum', 'pear'].map(f => !!d.answer(`what is a ${f}`)), [false, false, false]);
});

test('the real server answers from it at low Neurons, says so, and leaves the rest to the AI', async () => {
  const home = temp('sdb-home-');
  const srv = await startServer({ dataDir: temp('sdb-data-'), env: { HOME: home, NEUROCLAW_OPEN_MODEL: 'off' } });
  try {
    const ask = async (message, neurons) => {
      const t = Date.now();
      const r = await fetch(`${srv.url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, neurons, history: [{ role: 'user', content: message }] }), signal: AbortSignal.timeout(90_000) });
      return { ...(await r.json()), ms: Date.now() - t };
    };
    await ask('what is net search', 20); // starts the engine
    const low = await ask('What is Net Search?', 20);
    assert.match(low.response, /semantic search/);
    assert.ok(low.response.includes(`${FOUND_MARK}: the wiki page "Net Search"`));
    assert.equal(low.details.madeBy.writer, 'search');
    const high = await ask('What is Net Search?', 50);
    assert.ok(!high.response.includes(FOUND_MARK));
    console.log(`found in ${low.ms} ms; the answer without it took ${high.ms} ms (open model off)`);
    assert.ok(!(await ask('what is a tapir', 20)).response.includes(FOUND_MARK));
    const steps = (await api(srv.url, '/api/loop-plugins')).text;
    assert.match(steps, /runner\.search-database/);
  } finally { await srv.stop(); }
});
