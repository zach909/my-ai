/**
 * The harness's newer parts, without a model or a browser: KOS tools, texting tools and Ideas, the autonomy agenda
 * (chaining), the watcher network, triggers in the mapper's config, the levels and the checker, the kill switch, the
 * audit log, the quiet dot, the daily digest, feedback, the senses, behaviour profiles, and the snapshot note reader.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dist, ensureBuilt, tempDir } from './helpers.mjs';

const data = tempDir('hauto-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_ATLAS_HOME = path.join(data, 'atlas');
delete process.env.NEUROCLAW_AUTONOMY_LEVEL;
ensureBuilt();
const W = (n) => import(dist(`interface/workbench/${n}.js`));
const A = await W('autonomy'), K = await W('kos-tools'), C = await W('chat-tools'), D = await W('dial-profiles'), X = await W('agent-executor');
const OB = await import(dist('models && skills/core/open-model/open-brain.js'));

let n = 0;
const fresh = () => { const d = path.join(data, `case-${++n}`); mkdirSync(d, { recursive: true }); return A.autonomyIn(d, path.join(d, 'atlas')); };
const ctx = (extra = {}) => ({ root: data, todos: [], runTool: async (_r, fn) => ({ ok: true, value: await fn(), notes: [] }), ...extra });
const tool = (list, name) => list.find((t) => t.name === name);

// ── KOS ──

test('KOS plans are checked like Agent Bridge checks them, and written for the owner', async () => {
  assert.equal(K.checkKosPlan({ title: 'Health', steps: [{ service: 'security.check' }, { service: 'activity.feed', args: { n: 10 } }] }).steps.length, 2);
  assert.throws(() => K.checkKosPlan({ title: 'x', steps: [{ service: 'files.delete' }] }));
  assert.throws(() => K.checkKosPlan({ title: 'x', steps: [{ service: 'activity.feed', args: { n: 999 } }] }));
  assert.throws(() => K.checkKosPlan({ title: 'x', steps: Array.from({ length: 9 }, () => ({ service: 'system.report' })) }));
  const planDir = path.join(data, 'plans');
  const tools = K.kosTools({ apps: () => [], edition: () => 'extension', kos: () => null, planDir: () => planDir });
  assert.equal(tool(tools, 'kos_cli'), undefined, 'no kos_cli without KOS installed');
  const out = await tool(tools, 'kos_plan').run({ title: 'Check health', steps: [{ service: 'security.check' }] }, ctx());
  assert.match(out, /Wrote the plan/);
  const file = readdirSync(planDir)[0];
  assert.equal(JSON.parse(readFileSync(path.join(planDir, file), 'utf8')).steps[0].service, 'security.check');
  assert.match(await tool(tools, 'kos_layer').run({ layer: 'kernel', request: 'ls' }, ctx()), /refused/);
});

test('kos_cli passes only the read-only commands', () => {
  assert.deepEqual(K.kosCliWords('kos autonomy list').words, ['autonomy', 'list']);
  assert.ok('error' in K.kosCliWords('passwd'));
  assert.ok('error' in K.kosCliWords('autonomy grant x'));
  assert.ok('error' in K.kosCliWords('scan file $(rm -rf ~)'));
});

// ── texting and Ideas ──

test('texting tools fill the page actions; Ideas are parsed from loose replies', async () => {
  const c = ctx({ chat: C.newChatActions() });
  const byName = Object.fromEntries(C.CHAT_TOOLS.map((t) => [t.name, t]));
  assert.match(await byName.react.run({ emoji: '😂', message: 0 }, c), /Reacted/);
  assert.match(await byName.react.run({ emoji: 'lol', message: 0 }, c), /not done/);
  await byName.reply_to.run({ message: 2 }, c);
  await byName.send_message.run({ text: 'Oh no!' }, c);
  await byName.suggest_replies.run({ ideas: ['Is it ok?', 'Show me'] }, c);
  assert.deepEqual(c.chat.reactions, [{ back: 0, emoji: '😂' }]);
  assert.equal(c.chat.replyTo, 2);
  assert.deepEqual(c.chat.messages, ['Oh no!']);
  assert.equal(c.chat.ideas.length, 2);
  assert.ok(C.hasChatActions(c.chat));
  assert.match(await byName.react.run({ emoji: '👍' }, ctx()), /only work in chat/);
  assert.deepEqual(C.parseIdeas('Sure! ["One", "Two", "Three"]'), ['One', 'Two', 'Three']);
  assert.deepEqual(C.parseIdeas('{"ideas": ["A b", "C d"]}'), ['A b', 'C d']);
  const ideas = await C.ideasFor(async () => '["What next?", "Do it", "Something new"]', [{ role: 'user', content: 'hi' }]);
  assert.equal(ideas.length, 3);
});

test('the dials reach the harness: effort sets the step limit, questions set how often it asks', () => {
  assert.equal(X.stepsForEffort(0), 4);
  assert.equal(X.stepsForEffort(100), 24);
  assert.equal(X.stepsForEffort(undefined), undefined);
  assert.match(X.questionsGuide(90), /ask/);
  assert.match(X.questionsGuide(10), /Do not stop to ask/);
  assert.equal(X.questionsGuide(null), '');
});

// ── the agenda ──

test('the agenda: risky tasks ask, owner tasks start, chains wait for the task before them', () => {
  const d = fresh();
  const safe = d.agenda.add('Read up on solar panels', 'agent');
  const risky = d.agenda.add('Email the plumber about Tuesday', 'agent');
  const owner = d.agenda.add('Delete the old drafts folder', 'owner');
  assert.equal(safe.task.status, 'pending');
  assert.equal(risky.task.status, 'ask');
  assert.equal(owner.task.status, 'pending');
  assert.equal(d.agenda.add('Read up on solar panels', 'agent').ok, false, 'no duplicates');
  const next = d.agenda.add('Summarise what I found about solar', 'agent', undefined, { after: safe.task.id, dials: { effort: 120, questions: 10 } });
  assert.equal(next.task.status, 'waiting');
  assert.deepEqual(next.task.dials, { effort: 100, questions: 10 });
  const third = d.agenda.add('Post the summary to the blog', 'agent', undefined, { after: next.task.id });
  d.agenda.update(safe.task.id, { status: 'done', result: 'ok' });
  assert.equal(d.agenda.list().find((t) => t.id === next.task.id).status, 'pending');
  assert.equal(d.agenda.list().find((t) => t.id === third.task.id).status, 'waiting');
  d.agenda.update(next.task.id, { status: 'failed', result: 'no' });
  assert.equal(d.agenda.list().find((t) => t.id === third.task.id).status, 'dismissed');
  // At most MAX_CHAIN deep.
  let prev = d.agenda.add('Step 0 of a long chain', 'owner').task;
  let refused = null;
  for (let i = 1; i <= A.MAX_CHAIN + 1; i++) {
    const r = d.agenda.add(`Step ${i} of a long chain`, 'owner', undefined, { after: prev.id });
    if (!r.ok) { refused = r.reason; break; }
    prev = r.task;
  }
  assert.match(refused ?? '', /at most/);
});

// ── the watcher ──

test('the watcher is unsure until it has seen both kinds, then learns the difference', () => {
  const d = fresh();
  assert.equal(d.watcher.score('anything').sure, false);
  const wanted = ['photo editing session in gimp', 'gimp opened with photos', 'resize photos in gimp', 'export photos from gimp'];
  const not = ['system update notifier ran', 'cron job finished at night', 'package cache cleaned'];
  for (let r = 0; r < 30; r++) { for (const w of wanted) d.watcher.learn(w, true); for (const x of not) d.watcher.learn(x, false); }
  const yes = d.watcher.score('gimp opened, photos to edit');
  const no = d.watcher.score('cron job finished');
  assert.ok(yes.sure && no.sure);
  assert.ok(yes.score > 0.7 && no.score < 0.3, `${yes.score} vs ${no.score}`);
  // Very sure makes a task; fairly sure is only remembered in Atlas; the stop switch makes it only remember.
  const wants = path.join(data, `wants-${n}.jsonl`);
  const hi = A.noticeEvent('gimp opened with photos to edit', d, { wantsFile: wants });
  assert.ok(hi.task, 'a task over the line');
  const mid = A.noticeEvent('gimp opened with photos to edit again', d, { act: 1.01, wantsFile: wants });
  assert.equal(mid.remembered, true);
  assert.equal(A.recentWants(5, wants).length, 1);
  assert.equal(A.noticeEvent('cron job finished', d, { wantsFile: wants }).task, undefined);
});

// ── triggers ──

test('triggers go into the mapper\'s custom rules, tidied, with the ask-first rule, and only ai- ones can be removed', async () => {
  const d = fresh();
  const rule = A.makeTrigger({ name: 'Photo Editing', event: 'process.started', contains: 'GIMP', prompt: 'um so like help me sort the photos', cooldown_minutes: 1 });
  assert.equal(rule.id, 'ai-photo-editing');
  assert.equal(rule.when.event.contains, 'gimp');
  assert.ok(rule.prompt.endsWith(A.ASK_FIRST));
  assert.equal(rule.cooldown_minutes, 5);
  assert.throws(() => A.makeTrigger({ name: 'x', event: 'keyboard.pressed', prompt: 'p' }));
  const tools = A.autonomyTools(() => d);
  const out = await tool(tools, 'plant_trigger').run({ name: 'photo-editing', event: 'process.started', contains: 'gimp', prompt: 'Help me sort the photos' }, ctx());
  assert.match(out, /Planted ai-photo-editing/);
  assert.equal(d.triggers.list().length, 1);
  assert.equal(d.triggers.remove('owners-rule'), false);
  assert.ok(d.log.list().some((e) => e.kind === 'planted'));
  // A trigger firing is logged; one the agent planted is dropped while the kill switch is on.
  assert.equal(A.triggerFired('[Map prompt: ai-photo-editing] gimp started', d), true);
  A.killAutonomy('test', d);
  assert.equal(A.triggerFired('[Map prompt: ai-photo-editing] gimp started', d), false);
  assert.equal(A.triggerFired('[Map prompt: battery-low] battery at 5%', d), true, 'the owner\'s own rules still fire');
  assert.match(await tool(tools, 'plant_trigger').run({ name: 'other', event: 'usb.plugged', prompt: 'Back up the stick' }, ctx()), /kill switch/);
  A.resumeAutonomy(d);
  assert.equal(d.log.list().filter((e) => e.kind === 'fired').length, 3);
});

// ── levels, the checker, the loop ──

const checkerSaying = (verdict) => ({ consult: () => ({ verdict, reasons: [`said ${verdict}`], enforced: true }) });

test('gateTask: ask holds, full starts, auto follows the checker (genuine, not genuine, tell me more, shut it down)', () => {
  const t = { id: 'x', text: 'Read the news', from: 'agent', status: 'pending', created: '' };
  assert.equal(A.gateTask(t, 'ask', null).status, 'ask');
  assert.equal(A.gateTask(t, 'full', null).start, true);
  assert.equal(A.gateTask({ ...t, from: 'owner' }, 'ask', null).start, true);
  assert.equal(A.gateTask(t, 'auto', checkerSaying('allow')).start, true);
  assert.equal(A.gateTask(t, 'auto', checkerSaying('deny')).status, 'dismissed');
  assert.equal(A.gateTask(t, 'auto', checkerSaying('unsure')).status, 'ask');
  const s = A.gateTask(t, 'auto', checkerSaying('shutdown'));
  assert.equal(s.shutdown, true);
  assert.equal(A.gateTask(t, 'auto', { consult: () => { throw new Error('x'); } }).status, 'ask');
});

test('the loop runs a task, holds one, stops on shutdown, and respects the stop switch, the daily cap and the dot', async () => {
  const d = fresh();
  const notes = [];
  const ran = [];
  let level = 'full', checker = null;
  const loop = new A.AutonomyLoop({ autonomy: () => d, run: async (t) => { ran.push(t.text); return 'did it'; }, notify: (title, body) => notes.push(body), level: () => level, checker: () => checker }, { selfTask: false, perDay: 3 });
  d.agenda.add('Read the news for me', 'agent');
  assert.equal((await loop.tick()).did, 'ran');
  assert.deepEqual(ran, ['Read the news for me']);
  assert.ok(A.unseenCount(d) >= 1, 'the dot lights for a task done by itself');
  A.markSeen(d);
  assert.equal(A.unseenCount(d), 0);
  // Ask: a quiet hold (no notification) for a safe task, a real notification for a risky one.
  level = 'ask';
  const nap = d.agenda.add('Tidy my notes folder list', 'agent');
  nap.task.status = 'pending';
  assert.equal((await loop.tick()).did, 'held');
  assert.equal(notes.length, 0);
  d.agenda.add('Email the landlord about rent', 'owner');
  level = 'auto'; checker = checkerSaying('shutdown');
  d.agenda.add('Look at the weather', 'agent');
  // The owner's task runs first (owner tasks always start); then the shutdown.
  assert.equal((await loop.tick()).did, 'ran');
  assert.equal((await loop.tick()).did, 'shutdown');
  assert.equal(A.isKilled(d.dataDir), true);
  assert.equal((await loop.tick()).did, 'killed');
  A.resumeAutonomy(d);
  level = 'full';
  d.agenda.add('Look at the tides', 'agent');
  assert.equal((await loop.tick()).did, 'ran');
  d.agenda.add('Look at the moon', 'agent');
  assert.equal((await loop.tick()).did, 'cap', 'three a day');
  // Answers teach the watcher and are logged.
  const held = d.agenda.list().find((t) => t.status === 'ask');
  assert.equal(A.answerTask(held.id, true, d).status, 'pending');
  assert.ok(d.log.list().some((e) => e.kind === 'answered'));
  // Feedback on a done task.
  const done = d.agenda.list().find((t) => t.status === 'done');
  assert.equal(A.giveFeedback('task', true, { id: done.id }, d).task.feedback, 'up');
  assert.equal(A.giveFeedback('idea', false, { text: 'Show me a photo' }, d).ok, true);
});

test('the daily digest and the senses', async () => {
  const d = fresh();
  const notes = [];
  let now = Date.parse('2026-12-10T10:00:00Z');
  const items = [{ source: 'calendar', key: 'e1', text: 'Dentist at 2026-12-10 15:00' }, { source: 'email', key: 'm1', text: 'mail from Sam: Lunch?' }];
  const seen = [];
  const loop = new A.AutonomyLoop({ autonomy: () => d, run: async () => 'ok', notify: (t, b) => notes.push(`${t}: ${b}`), level: () => 'full', now: () => now, senses: async () => { seen.push(items.length); return items; } }, { selfTask: false });
  await loop.tick();
  assert.equal(notes.length, 0, 'no digest on the first day');
  d.log.add('fired', 'gimp started', { id: 'ai-x' });
  now += 24 * 3600_000;
  await loop.tick();
  assert.equal(notes.length, 1);
  assert.match(notes[0], /1 trigger fired/);
  // Each sensed item is looked at once.
  assert.deepEqual(new A.SeenKeys(d.dataDir).fresh(['calendar:e1', 'email:m1', 'email:m2']), new Set(['email:m2']));
  const senses = X.pluginSenses((id) => id === 'calendar' ? { list: async () => [{ id: 'c', title: 'Gym', startTime: now + 3600_000 }] } : id === 'email' ? { inbox: async () => [{ id: 'a', from: 'Sam', subject: 'Hi', read: false }, { id: 'b', from: 'Al', subject: 'Old', read: true }] } : undefined, () => now);
  const got = await senses();
  assert.deepEqual(got.map((g) => g.source), ['calendar', 'email']);
});

test('the audit log stays bounded', () => {
  const d = fresh();
  for (let i = 0; i < A.LOG_KEEP * 1.25 + 5; i++) d.log.add('remembered', `thing ${i}`);
  const lines = readFileSync(d.log.file, 'utf8').split('\n').filter(Boolean).length;
  assert.ok(lines <= A.LOG_KEEP * 1.25, `${lines} lines`);
  assert.equal(d.log.list(1)[0].text, `thing ${Math.floor(A.LOG_KEEP * 1.25 + 4)}`);
});

// ── behaviour profiles ──

test('profiles switch by the clock and by the app, a pick by hand wins, and a task\'s own dials win over both', () => {
  const dir = path.join(data, 'profiles');
  const f = D.loadProfiles(dir);
  assert.deepEqual(f.profiles.map((p) => p.name), ['work', 'chill']);
  const wed10 = new Date(2026, 11, 9, 10, 0), sat10 = new Date(2026, 11, 12, 10, 0), wed20 = new Date(2026, 11, 9, 20, 0);
  assert.equal(D.activeProfile(f, wed10).profile.name, 'work');
  assert.equal(D.activeProfile(f, sat10).profile, null);
  assert.equal(D.activeProfile(f, wed20).profile.name, 'chill');
  const saved = D.saveProfiles({ profiles: [...f.profiles, { name: 'Coding', effort: 90, questions: 15, apps: ['code'] }] }, dir);
  assert.equal(D.activeProfile(saved, sat10, 'VSCode').profile.name, 'coding');
  const picked = D.saveProfiles({ chosen: 'chill' }, dir);
  assert.equal(D.activeProfile(picked, wed10).profile.name, 'chill');
  assert.equal(D.saveProfiles({ chosen: 'auto' }, dir).chosen, null);
  assert.throws(() => D.saveProfiles({ chosen: 'nope' }, dir));
  assert.throws(() => D.saveProfiles({ profiles: [{ name: 'a', effort: 1, questions: 1 }, { name: 'a', effort: 2, questions: 2 }] }, dir));
  assert.deepEqual(D.dialsFor({ effort: 10 }, { name: 'w', effort: 75, questions: 25 }), { effort: 10, questions: 25 });
  assert.deepEqual(D.dialsFor(undefined, null, { effort: 50, questions: null }), { effort: 50, questions: undefined });
});

// ── memory in the weights ──

test('snapshot notes: the lines that are facts, and the switches', () => {
  assert.deepEqual(OB.snapshotNotes('1. You asked me to plan the trip.\n- We decided on Friday.\nok\nNONE of that'), ['You asked me to plan the trip.', 'We decided on Friday.']);
  assert.deepEqual(OB.snapshotNotes('NONE'), []);
  assert.equal(OB.snapshotTurns({}), 20);
  assert.equal(OB.snapshotTurns({ NEUROCLAW_SNAPSHOT_TURNS: 'off' }), 0);
  assert.equal(OB.snapshotTurns({ NEUROCLAW_SNAPSHOT_TURNS: '6' }), 6);
  assert.equal(OB.snapshotKeep({}), 5);
  assert.ok(existsSync(data));
  writeFileSync(path.join(data, 'ok'), '1');
});
