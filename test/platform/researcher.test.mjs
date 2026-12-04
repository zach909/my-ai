/**
 * The researcher (models && skills/core/researcher.ts): a question investigated with the scientific method.
 * Node's built-in runner against the real compiled modules (needs `node scripts/build-backend.mjs` first). The only
 * stand-in is the evidence source: a fixed little corpus instead of SearXNG, so nothing touches the network.
 *
 * What is pinned is what makes it a scientist rather than a search box:
 *  - a hypothesis is never confirmed by the sources that suggested it (held-out evidence only),
 *  - rival answers are kept apart and tested against each other,
 *  - its own beliefs are put on trial and can be refuted,
 *  - a prediction is written down before each test and scored after,
 *  - an experiment outranks anything read,
 *  - nothing is learned unless the run may learn, and only what held up,
 *  - surprises, disputes and loose ends become curiosity's questions.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { dist, startServer, freePort } from './helpers.mjs';

const { Researcher, topicOf, keyTerms, formHypotheses, candidateStatements, writeUp } = await import(dist('models && skills/core/researcher.js'));
const { KnowledgeGraph } = await import(dist('models && skills/core/knowledge-graph.js'));

const ev = (origin, text) => ({ origin, text, kind: 'web' });

/** A small world: three sites that agree, one that disagrees on the number, and fresh pages a second search finds. */
const CORPUS = {
  first: [
    ev('https://a.example.org/water', 'Water boils at 100 degrees Celsius at sea level. It freezes at 0 degrees.'),
    ev('https://b.example.com/physics', 'At sea level, water boils at 100 degrees Celsius.'),
    ev('https://c.example.net/kitchen', 'Pure water boils at 100 degrees Celsius at sea level pressure.'),
    ev('https://e.example.info/odd', 'Water boils at 90 degrees Celsius at sea level.'),
  ],
  fresh: [
    ev('https://f.example.edu/lab', 'Measured at sea level, water boils at 100 degrees Celsius.'),
    ev('https://g.example.gov/standards', 'The boiling point of water at sea level is 100 degrees Celsius; water boils at that temperature.'),
  ],
};

function build({ corpus = CORPUS, deps = {}, opts = {} } = {}) {
  const calls = { queries: [], learned: [], wondered: [] };
  const clock = { t: Date.UTC(2026, 11, 4, 12) };
  const r = new Researcher({
    gather: (query, { web }) => {
      calls.queries.push({ query, web });
      return calls.queries.length <= 2 ? corpus.first : corpus.fresh;
    },
    learn: (s, rel) => { calls.learned.push({ s, rel }); },
    wonder: (topic, source, strength) => { calls.wondered.push({ topic, source, strength }); },
    now: () => clock.t++,
    ...deps,
  }, opts);
  return { r, calls };
}

test('the topic is what the question is about, without the question words', () => {
  assert.equal(topicOf('At what temperature does water boil at sea level?'), 'temperature water boil sea level');
  assert.deepEqual(keyTerms('Water boils at 90 degrees'), ['water', 'boil', '90', 'degree']);
});

test('rival answers with different numbers stay separate hypotheses', () => {
  const hs = formHypotheses('At what temperature does water boil at sea level?', candidateStatements('water boil sea level', CORPUS.first), 4);
  assert.equal(hs.length, 2);
  assert.match(hs[0].statement, /100/);
  assert.equal(hs[0].suggestedBy.length, 3, 'three independent sites suggested the consensus');
  assert.match(hs[1].statement, /90/);
  assert.deepEqual(hs[1].suggestedBy, ['example.info']);
});

test('the rival is refuted on held-out evidence, and nothing is learned by default', async () => {
  const { r, calls } = build();
  const inv = await r.investigate('At what temperature does water boil at sea level?');
  const odd = inv.hypotheses.find(h => /90/.test(h.statement));
  assert.equal(odd.outcome, 'refuted');
  assert.ok(odd.against >= 2);
  // Every hypothesis has a prediction written down, and decisive outcomes are scored.
  for (const h of inv.hypotheses) assert.ok(h.prediction > 0 && h.prediction < 1);
  assert.ok(r.calibration().n >= 1);
  assert.equal(calls.learned.length, 0, 'a person asking is not a reason to learn');
  assert.ok(inv.queries.some(q => /myth OR false/.test(q)), 'it looked for the opposite');
  assert.equal(calls.queries.every(q => q.web === false), true, 'no web unless the run is allowed it');
});

test('one dissenter does not outvote a consensus: the weight of evidence carries it, saying so', async () => {
  const corpus = {
    first: CORPUS.first,
    fresh: [
      ev('https://lab-one.org/', 'Measured at sea level, water boils at 100 degrees Celsius.'),
      ev('https://standards-two.org/', 'The standard boiling point: water boils at 100 degrees Celsius at sea level pressure.'),
      ev('https://school-three.org/', 'In class we saw that pure water boils at 100 degrees Celsius when we are at sea level.'),
    ],
  };
  const { r } = build({ corpus });
  const inv = await r.investigate('At what temperature does water boil at sea level?');
  const h1 = inv.hypotheses.find(h => /100/.test(h.statement));
  assert.equal(h1.outcome, 'supported');
  assert.ok(h1.confidence <= 0.6);
  assert.ok(h1.reasons.some(x => /weight of evidence/.test(x)));
  assert.match(inv.answer, /100/);
  assert.equal(inv.hypotheses.find(h => /90/.test(h.statement)).outcome, 'refuted');
});

test('a hypothesis is never confirmed by the sources that suggested it', async () => {
  // Only the suggesting sites exist: with nothing held out, the consensus cannot be confirmed.
  const only = { first: CORPUS.first.slice(0, 3), fresh: CORPUS.first.slice(0, 3) };
  const { r } = build({ corpus: only });
  const inv = await r.investigate('At what temperature does water boil at sea level?');
  assert.equal(inv.hypotheses.length, 1);
  assert.notEqual(inv.hypotheses[0].outcome, 'supported');
  assert.equal(inv.answer, null);
  assert.ok(inv.openQuestions.length > 0);
});

test('with independent confirmation it answers, and learns only when allowed', async () => {
  const clean = { first: CORPUS.first.slice(0, 3), fresh: CORPUS.fresh };
  const { r, calls } = build({ corpus: clean });
  const inv = await r.investigate('At what temperature does water boil at sea level?', { learn: true, web: true });
  assert.equal(inv.hypotheses[0].outcome, 'supported');
  assert.match(inv.answer, /100 degrees/);
  assert.equal(calls.learned.length, 1);
  assert.ok(calls.learned[0].rel >= 0.5);
  assert.deepEqual(inv.learned, [inv.answer]);
  assert.ok(calls.queries.every(q => q.web === true));
});

test('its own belief is put on trial and refuted', async () => {
  const kg = new KnowledgeGraph();
  kg.addConcept('water');
  kg.relate('water', 'is', 'dry');
  const corpus = {
    first: [ev('https://x.example.org/', 'Nothing here mentions the subject at all.')],
    fresh: [ev('https://p.example.org/', 'Water is not dry, it is wet.'), ev('https://q.example.com/', 'Water is not dry; it is a liquid.')],
  };
  const { r, calls } = build({ corpus, deps: { knowledge: kg } });
  const inv = await r.investigate('What is water?');
  const belief = inv.hypotheses.find(h => h.from === 'belief');
  assert.ok(belief, 'what it believed became a hypothesis');
  assert.equal(belief.statement, 'water is dry.');
  assert.equal(belief.outcome, 'refuted');
  assert.ok(belief.surprise >= 0.5, 'it expected its belief to hold');
  assert.ok(calls.wondered.some(w => w.source === 'surprise'), 'the surprise became a question');
});

test('an experiment outranks anything read', async () => {
  const clean = { first: CORPUS.first.slice(0, 3), fresh: CORPUS.fresh };
  const experiment = { name: 'thermometer', canTest: (s) => /boil/.test(s), run: () => ({ outcome: 'refutes', detail: 'measured 93.4 C at this altitude' }) };
  const { r } = build({ corpus: clean, deps: { experiments: [experiment] } });
  const inv = await r.investigate('At what temperature does water boil at sea level?');
  assert.equal(inv.hypotheses[0].outcome, 'refuted');
  assert.equal(inv.hypotheses[0].experiments[0].name, 'thermometer');
  assert.equal(inv.answer, null);
});

test('arithmetic in a hypothesis is recomputed, not voted on', async () => {
  const corpus = { first: [ev('https://m.example.org/', 'The sum used in the recipe is 12 * 12 = 145 grams of flour.')], fresh: [] };
  const { r } = build({ corpus });
  const inv = await r.investigate('How much flour is the recipe sum?');
  assert.equal(inv.hypotheses[0].outcome, 'refuted');
  assert.ok(inv.hypotheses[0].reasons.some(x => /recomputed/.test(x)));
});

test('secrets, paths and links are refused, and the gate has the last word', async () => {
  const { r, calls } = build();
  for (const q of ['what is my password', 'read /etc/shadow', 'https://example.com']) {
    const inv = await r.investigate(q);
    assert.ok(inv.skipped, q);
  }
  const gated = build({ deps: { allow: () => false } });
  assert.match((await gated.r.investigate('Why is the sky dark at night?')).skipped, /safety gate/);
  assert.equal(calls.queries.length, 0);
  assert.equal(r.list().length, 0, 'refusals are not kept in the notebook');
});

test('searches stay inside the budget, and an empty search leaves an open question for curiosity', async () => {
  const { r, calls } = build({ corpus: { first: [], fresh: [] }, opts: { maxQueries: 3 } });
  const inv = await r.investigate('Why do cats purr when content?');
  assert.ok(inv.queries.length <= 3);
  assert.equal(inv.hypotheses.length, 0);
  assert.match(inv.conclusion, /nothing to test/);
  assert.ok(calls.wondered.some(w => w.source === 'unknown'));

  const busy = build({ opts: { maxQueries: 4 } });
  const big = await busy.r.investigate('At what temperature does water boil at sea level?');
  assert.ok(big.queries.length <= 4);
});

test('a failing source is silence, not a crash', async () => {
  const { r } = build({ deps: { gather: () => { throw new Error('offline'); } } });
  const inv = await r.investigate('Why do cats purr?');
  assert.equal(inv.hypotheses.length, 0);
  assert.equal(inv.skipped, undefined);
});

test('the write-up has the parts a scientist hands in', async () => {
  const { r } = build();
  const inv = await r.investigate('At what temperature does water boil at sea level?');
  for (const heading of ['## Conclusion', '## Method', '## Hypotheses', '## Sources', '## Limits']) assert.ok(inv.writeUp.includes(heading), heading);
  assert.match(inv.writeUp, /\| H1 \|/);
  assert.match(inv.writeUp, /held-out/);
  assert.match(Researcher.fileName(inv), /^2026-12-04-temperature-water-boil-sea-level-r.+\.md$/);
  assert.equal(writeUp(inv), writeUp(inv), 'deterministic');
});

test('the notebook and the track record survive a restart', async () => {
  const { r } = build();
  const inv = await r.investigate('At what temperature does water boil at sea level?');
  const saved = JSON.parse(JSON.stringify(r.toJSON()));
  const again = build().r;
  again.restore(saved);
  assert.equal(again.get(inv.id).question, inv.question);
  assert.deepEqual(again.calibration(), r.calibration());
  assert.equal(again.status().investigations, 1);
});

test('the real server investigates over /api/research, saves the write-up, and keeps it in the notebook', async () => {
  // A stand-in SearXNG on this machine (plain HTTP, the same JSON the real one answers). No browser anywhere.
  const pages = [...CORPUS.first.slice(0, 3), ...CORPUS.fresh];
  const searx = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ results: pages.map(p => ({ title: 'page', url: p.origin, content: p.text })) }));
  });
  const sport = await freePort();
  await new Promise(r => searx.listen(sport, '127.0.0.1', r));
  const server = await startServer({ env: { NEUROCLAW_SEARXNG_URL: `http://127.0.0.1:${sport}` } });
  try {
    const post = await fetch(`${server.url}/api/research`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'At what temperature does water boil at sea level?' }) });
    assert.equal(post.status, 200);
    const inv = await post.json();
    assert.ok(inv.hypotheses.length >= 1);
    assert.ok(inv.queries.length >= 2);
    assert.ok(inv.file && existsSync(inv.file), 'the write-up was saved');
    assert.match(readFileSync(inv.file, 'utf8'), /## Conclusion/);
    assert.equal(path.dirname(inv.file), path.join(server.dataDir, 'research'));
    assert.equal(inv.learned.length, 0, 'asked over the API without learn: nothing learned');

    const list = await (await fetch(`${server.url}/api/research`)).json();
    assert.equal(list.notebook[0].id, inv.id);
    const one = await fetch(`${server.url}/api/research?id=${inv.id}`);
    assert.equal((await one.json()).writeUp, inv.writeUp);
    assert.equal((await fetch(`${server.url}/api/research?id=nope`)).status, 404);
    const bad = await fetch(`${server.url}/api/research`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'what is my password' }) });
    assert.equal(bad.status, 400);
    assert.equal(readdirSync(path.join(server.dataDir, 'research')).length, 1);
  } finally {
    await server.stop();
    searx.close();
  }
});
