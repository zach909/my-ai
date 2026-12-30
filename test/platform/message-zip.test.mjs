/**
 * The Zip and "Bun commands" buttons under a message (interface/message-bundle.ts): what is in the zip of one of the
 * person's own messages, the commands as code, the two routes, and the buttons in a real browser when there is one.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from './browser.mjs';
import { api, browserSkip, dist, ensureBuilt, removeDir, startServer, tempDir } from './helpers.mjs';

ensureBuilt();
const { commandViews, messageFiles } = await import(dist('interface/message-bundle.js'));
const { bundleEntries, bundleView } = await import(dist('interface/response-bundle.js'));
const { readZip } = await import(dist('models && skills/core/zip-archive.js'));

const DETAILS = {
  folders: [{ path: 'prompting-skills/page/SKILL.txt', text: 'Be short.' }, { path: 'prompt/prompt.txt', text: 'list the files' }],
  toolCalls: [
    { plugin: 'agent', tool: 'bash', ok: true, input: '{"command":"ls"}', output: 'a.txt' },
    { plugin: 'agent', tool: 'read_file', ok: false, input: '{"path":"b<i>.txt"}', output: 'no such file' },
  ],
};
const HISTORY = [
  { role: 'user', content: 'hello', id: 'u1', at: 1798000000000, status: 'read' },
  { role: 'assistant', content: 'Hi.', id: 'a1', at: 1798000001000, details: { toolCalls: [] }, prediction: { predicted: 'list the files please', source: 'model' } },
  { role: 'user', content: 'list the files', id: 'u2', at: 1798000002000, status: 'read' },
  { role: 'assistant', content: 'There is a.txt.', id: 'a2', at: 1798000003000, details: DETAILS },
  { role: 'user', content: 'thanks', id: 'u3', at: 1798000004000, status: 'failed' },
];
const text = (files, p) => files.find((f) => f.path === p)?.text;

test('the zip of a message: the message, what went in with it, and the guess at it', () => {
  const files = messageFiles({ message: 'list the files', asked: '> Neuroclaw: Hi.\n\nlist the files', folders: [...DETAILS.folders, { path: 'response/reply.md', text: 'the reply' }, { path: '../evil', text: 'x' }], prediction: HISTORY[1].prediction, at: HISTORY[2].at, status: 'read' });
  assert.deepEqual(files.map((f) => f.path), ['message/message.md', 'message/sent.md', 'message/about.json', 'prompting-skills/page/SKILL.txt', 'prompt/prompt.txt',
    'prediction/guess.md', 'manifest.json']);
  assert.equal(text(files, 'message/message.md'), 'list the files\n');
  assert.equal(JSON.parse(text(files, 'message/about.json')).sentAt, new Date(HISTORY[2].at).toISOString());
  assert.equal(text(files, 'prediction/guess.md'), 'list the files please\n');
});

test('a message with nothing recorded gets no empty folders, and a bad date does not break it', () => {
  assert.deepEqual(messageFiles({ message: 'hi', asked: 'hi', at: 1e99 }).map((f) => f.path), ['message/message.md', 'message/about.json', 'manifest.json']);
});

test('the command code of a reply is in the zip of the reply, not in the zip of your message', () => {
  const folders = [...DETAILS.folders, { path: 'response/commands.txt', text: 'say(`Hi.`)' }];
  assert.ok(!messageFiles({ message: 'hi', folders }).some((f) => f.path.startsWith('response/')));
  const { files } = bundleView({ message: 'hi', response: 'Hi.', details: { folders } });
  assert.equal(text(files, 'response/commands.txt'), 'say(`Hi.`)\n');
  assert.match(text(files, 'response/made-by.md'), /commands\.txt:\*\* the model/);
});

test('the view of a reply zip: every text file as in the download, the sound and the formats only named', () => {
  const input = { message: 'hi', response: 'Hello there.', details: DETAILS }, now = new Date();
  const { files, more } = bundleView(input, now);
  const all = bundleEntries(input, now).filter((e) => !e.name.startsWith('response/formats/') && e.name !== 'response/reply.wav');
  assert.deepEqual(files, all.map((e) => ({ path: e.name, text: e.data.toString('utf8') })));
  assert.equal(more.length, 2);
  assert.match(more.join(' '), /reply\.wav.*formats\/ \(the reply in \d+ file formats\)/);
});

test('commands are written out as code, with what came back', () => {
  const c = commandViews(DETAILS);
  assert.deepEqual(c.map((x) => [x.name, x.code.text, x.output, x.ok]), [['agent/bash', '$ ls', 'a.txt', true], ['agent/read_file', 'read_file({ path: "b<i>.txt" })', 'no such file', false]]);
  assert.equal(commandViews({ toolCalls: [{ plugin: 'x', tool: 'y', ok: true, input: '{"a":"cut sho' }] })[0].output, '');
  assert.deepEqual(commandViews(undefined), []);
});

const skip = browserSkip();
let srv, browser, dataDir;
before(async () => {
  dataDir = tempDir('nc-msgzip-');
  srv = await startServer({ dataDir, env: { HOME: dataDir } });
  if (!skip) browser = await Browser.launch();
});
after(async () => { await browser?.close(); await srv?.stop(); if (dataDir) removeDir(dataDir); });

test('the routes: files to view, the same files as a zip, and the commands', async () => {
  const body = { message: 'list the files', folders: DETAILS.folders };
  const { files } = (await api(srv.url, '/api/chat/bundle/message', { method: 'POST', body: { ...body, view: true } })).json;
  assert.equal(text(files, 'prompt/prompt.txt'), 'list the files\n');
  const r = await fetch(`${srv.url}/api/chat/bundle/message`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(r.headers.get('content-type'), 'application/zip');
  assert.deepEqual(readZip(Buffer.from(await r.arrayBuffer())).map((e) => e.name), files.map((f) => f.path));
  assert.equal((await api(srv.url, '/api/chat/bundle/message', { method: 'POST', body: {} })).status, 400);
  assert.equal((await api(srv.url, '/api/chat/commands', { method: 'POST', body: { details: DETAILS } })).json.commands.length, 2);
});

test('the zip of a reply has the whole message that was sent, not the copy the page cut short', async () => {
  const message = `Remember this. ${'word '.repeat(400)}The end.`;
  // A reply can take longer than api() waits on a busy computer.
  const chat = await (await fetch(`${srv.url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, history: [] }), signal: AbortSignal.timeout(90_000) })).json();
  assert.ok(text(chat.details.folders, 'prompt/prompt.txt').length <= 1000, 'the page keeps a short copy');
  const { files } = (await api(srv.url, '/api/chat/bundle', { method: 'POST', body: { message, response: chat.response, details: chat.details, view: true } })).json;
  assert.equal(text(files, 'prompt/prompt.txt').trim(), message);
});

test('the chat page: both buttons under your message open and close, and the reply has Bun commands too', { skip }, async () => {
  const pg = await browser.newPage();
  await pg.emulate({ width: 1280, height: 900, mobile: false, scale: 1 });
  await pg.goto(srv.url + '/');
  await pg.waitFor('window.ncChats && ncChats.current()');
  await new Promise((r) => setTimeout(r, 300));
  await pg.eval(`localStorage.clear(); localStorage.setItem('nc_hist', ${JSON.stringify(JSON.stringify(HISTORY))}); true`);
  await pg.goto(srv.url + '/');
  await pg.waitFor(`document.querySelector('.message[data-id="u3"]')`);
  const at = (id) => `document.querySelector('.message[data-id="${id}"]')`;
  const click = (id, label) => pg.eval(`[...${at(id)}.querySelectorAll('.timestamp button')].find((b) => b.textContent === '${label}').click(); true`);

  await click('u2', 'Zip');
  await pg.waitFor(`${at('u2')}.querySelector('.zip-save')`);
  const names = await pg.eval(`[...${at('u2')}.querySelectorAll('.zip-view summary')].map((s) => s.textContent)`);
  assert.ok(names.includes('message/message.md') && names.includes('prompt/prompt.txt') && names.includes('prediction/guess.md'), names.join(', '));
  await click('u2', 'Bun commands');
  await pg.waitFor(`${at('u2')}.querySelector('.commands-view summary')`);
  assert.equal(await pg.eval(`${at('u2')}.querySelector('.command-code').textContent`), '$ ls');
  assert.equal(await pg.eval(`${at('u2')}.querySelectorAll('.commands-view i').length`), 0, 'a command is never read as HTML');
  await click('u2', 'Zip');
  assert.equal(await pg.eval(`!!${at('u2')}.querySelector('.zip-view')`), false);

  await click('a2', 'Zip');
  await pg.waitFor(`${at('a2')}.querySelector('.zip-save')`);
  const inReply = await pg.eval(`[...${at('a2')}.querySelectorAll('.zip-view summary')].map((s) => s.textContent)`);
  assert.ok(['response/reply.md', 'prompt/prompt.txt', 'plugins/in/01-agent.bash.txt', 'prediction/outcome.json', 'prompts/feedback.md'].every((n) => inReply.includes(n)), inReply.join(', '));
  assert.ok(inReply.length < 40, 'the formats do not bury the list');
  assert.match(await pg.eval(`${at('a2')}.querySelector('.zip-more').textContent`), /Only in the download/);
  await click('a2', 'Zip');
  assert.equal(await pg.eval(`!!${at('a2')}.querySelector('.zip-view')`), false);

  await click('a2', 'Bun commands');
  await pg.waitFor(`${at('a2')}.querySelectorAll('.commands-view summary').length === 2`);
  await click('u1', 'Bun commands');
  await pg.waitFor(`${at('u1')}.querySelector('.commands-view').textContent.includes('ran no Bun commands')`);
  await click('u3', 'Bun commands');
  assert.match(await pg.eval(`${at('u3')}.querySelector('.commands-view').textContent`), /No reply to this message yet/);
});
