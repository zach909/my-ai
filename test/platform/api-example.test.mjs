/** docs/examples/my_ai.py, the example in docs/API.md, against a stand-in for the server: what it sends, and what it shows. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'examples', 'my_ai.py');
const skip = spawnSync('python3', ['--version']).status !== 0 && 'no python3';

/** Runs the example against a server whose open model is in `state`. */
async function run(state, args, input) {
  const asked = [], watchers = new Map();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/open-model') return res.end(JSON.stringify({ state, detail: 'reading weights' }));
    if (url.pathname === '/api/chat/live') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('retry: 2000\n\n'); watchers.set(url.searchParams.get('turn'), res); return; }
    let body = ''; for await (const c of req) body += c;
    const sent = JSON.parse(body); asked.push(sent);
    const reply = `reply ${asked.length}`;
    for (let i = 0; i < 100 && !watchers.has(sent.turn); i++) await new Promise(r => setTimeout(r, 20));
    const live = watchers.get(sent.turn);
    live?.write(`data: ${JSON.stringify({ text: 'reply' })}\n\n`);
    live?.end(`data: ${JSON.stringify({ over: true })}\n\n`);
    res.end(JSON.stringify({ response: `${reply}\n\nConfidence: 40%\n\n[Grounded in 1 related memory]\n  - a thing` }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const p = spawn('python3', ['-B', EXAMPLE, ...args], { env: { ...process.env, NEUROCLAW_URL: `http://127.0.0.1:${server.address().port}`, http_proxy: 'http://127.0.0.1:9' } });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    p.stdin.end(input ?? '');
    const code = await new Promise(r => p.on('close', r));
    return { code, out, err, asked };
  } finally { server.closeAllConnections(); server.close(); }
}

test('a conversation: the job goes along every time, and so does what was said', { skip }, async () => {
  const r = await run('ready', [], 'one\ntwo\n\n');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.asked.map(a => a.message), ['one', 'two']);
  const [job, yes, ...said] = r.asked[1].history;
  assert.match(job.content, /^You are Chef/);
  assert.deepEqual([job.role, yes.role], ['user', 'assistant']);
  assert.deepEqual(said, [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'reply 1' }]);
  assert.notEqual(r.asked[0].turn, r.asked[1].turn);
  assert.match(r.out, /Chef: reply 1\n/);
  assert.doesNotMatch(r.out, /Confidence|Grounded/);
});

test('a long conversation: the job is still among the 12 lines the server reads', { skip }, async () => {
  const r = await run('ready', [], `${'1 2 3 4 5 6 7 8'.split(' ').join('\n')}\n\n`);
  const sent = r.asked[7].history;
  assert.equal(sent.length, 12);
  assert.match(sent[0].content, /^You are Chef/);
  assert.deepEqual(sent.slice(2).filter(h => h.role === 'user').map(h => h.content), ['3', '4', '5', '6', '7']);
});

test('one question from the command line', { skip }, async () => {
  const r = await run('ready', ['what', 'now?']);
  assert.equal(r.asked[0].message, 'what now?');
  assert.equal(r.out, 'reply 1\n');
});

test('it says so when no model can hold a conversation, or is not ready', { skip }, async () => {
  const off = await run('off', ['hi']);
  assert.match(off.err, /cannot hold a conversation yet/);
  const loading = await run('loading', ['hi']);
  assert.equal(loading.code, 1);
  assert.match(loading.err, /not ready yet \(loading: reading weights\)/);
  assert.equal(loading.asked.length, 0);
});
