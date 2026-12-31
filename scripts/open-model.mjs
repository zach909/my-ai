#!/usr/bin/env bun
/**
 * The open model from the command line. Runs on Bun straight from the
 * TypeScript sources, or on Node from the built dist/ copy.
 *
 *   bun scripts/open-model.mjs status
 *   bun scripts/open-model.mjs fetch [qwen3-0.6b|qwen3-1.7b]   download + convert to text weights
 *   bun scripts/open-model.mjs convert <file.gguf> <id>       convert a model file you already have
 *   bun scripts/open-model.mjs chat "your message"            one reply, with timings
 *   bun scripts/open-model.mjs bench                          speed and a sanity score
 *   bun scripts/open-model.mjs chat "message" [--limit 30s] [--instant]   one reply that must come within a time limit
 *   bun scripts/open-model.mjs pace [--settings none,60s,20s,instant] [--max 60]
 *        The time limit (pace.ts): the same questions under each limit, with the time to the first word, words per
 *        second, islands a piece, whether it kept to the limit, and whether the answer still holds.
 *   bun scripts/open-model.mjs get [--model kimi-linear-48b|moonlight-16b] [--convert] [--experts q4|q2]
 *        Get the AI: the best Kimi the disk holds, from this repo's GitHub
 *        releases (text weights in parts under 2 GB, 4-bit islands): Kimi
 *        Linear 48B-A3B (about 42 GB), else Moonlight 16B-A3B (about 14 GB,
 *        shrunk to 2-bit from Moonshot's own files when even that is short).
 *        Both by Moonshot AI, MIT. Stop any time; run again to carry on.
 *        Once got, it is the app's AI.
 *   bun scripts/open-model.mjs share <skill name> [--file]
 *        Share what the AI learned: one net skill (numbers only, no chat text)
 *        as a pull request to this repo, with your own token (GITHUB_TOKEN or
 *        NEUROCLAW_GITHUB_TOKEN; from your fork if the repo is not yours).
 *        --file only writes it under shared-skills/ here.
 *   bun scripts/open-model.mjs receive                        install skills others shared (each checked here first)
 *   bun scripts/open-model.mjs pack <model folder> <out folder>   pack text weights into release parts
 *   bun scripts/open-model.mjs score [text]                   score text with the chosen model (lower is better)
 *   bun scripts/open-model.mjs kimi [folder] [--experts mx4|q2] [--layers 0,1] [--source url-or-folder]
 *        Kimi K3.1 Pro, read by byte range while it downloads and written as
 *        text islands (default folder: where the app looks for it). The
 *        format is picked from the free disk unless given (about 2.0 TB at
 *        mx4, 1.2 TB at q2). Once finished, Kimi is the app's AI.
 *        Stop it any time; run it again and it carries on.
 *   bun scripts/open-model.mjs net [--rebuild]
 *        The network Kimi talks through: groups of neurons and the connections
 *        between them, in <model>/net/net.txt (written on first load). The AI
 *        runs from that file for every piece; edit it to change how it talks.
 *        --rebuild writes the built one back. NEUROCLAW_KIMI_NET=off runs the old fixed program.
 *   bun scripts/open-model.mjs skill <name> "note" "note" ...   the model makes a net skill from notes
 *   bun scripts/open-model.mjs skills                         list net skills
 *   bun scripts/open-model.mjs memory [add "note" | forget "note" | forget-all]
 *        The memory skill (memory-skill.ts) is on by default; NEUROCLAW_MEMORY_SKILL=off disables it.
 *   bun scripts/open-model.mjs thinking-skill [--cache file.jsonl]
 *        Teach the thinking skill (thinking-skill.ts) when to think first; automatic selection is on by default, NEUROCLAW_KIMI_THINK=off disables it.
 *   bun scripts/open-model.mjs translator-skills [in|out] [--cache file.json]
 *        Teach the input and output translators (translator-skills.ts); each is installed only if it helps.
 *   bun scripts/open-model.mjs ai-skills [<name> on|off]      every AI in the repo as a net skill: list them, switch one
 *   bun scripts/open-model.mjs ai-connect <name>              teach the model to use one's answers (kept only if it helps)
 *   bun scripts/open-model.mjs eyes [--source url-or-folder]
 *        Fetch the AI's eyes: the picture part of Kimi K3.1 Pro (about 900 MB read, 700 MB kept). NEUROCLAW_SIGHT=on
 *        then lets the chat look at attached pictures.
 *   bun scripts/open-model.mjs see <picture> ...              what the eyes see in a JPEG, PNG or BMP, as words
 *   bun scripts/open-model.mjs sight-learn <pictures folder> <captions.json> [--out file]
 *        Teach the net that finds words for what the eyes see. The captions are in COCO's form: images [{ id, file_name }]
 *        and annotations [{ image_id, caption }]. Stop any time; what was looked at is kept beside the eyes.
 *   bun scripts/open-model.mjs train-island <index> <train.txt> <heldout.txt>   train one island of the last layer
 *   bun scripts/open-model.mjs research-skill [train.tsv held.tsv]   teach the research skill (when to look things up)
 *        on Kimi's own states; each line "look<TAB>question" or "answer<TAB>question". Writes
 *        net-skills/research/research.txt with the held-out score and the words-only baseline.
 *        NEUROCLAW_RESEARCH_SKILL=on lets it run in the chat (off by default).
 *   bun scripts/open-model.mjs feature-skills [--cache file.json]
 *        Teach NeuroClaw's features (extension builder, passwords, context
 *        cleaner, KOS, files, web ...) as net skills on the model's own state,
 *        plus every tool the AI made, and score them on held-out requests
 *        against a plain byte-pattern baseline. NEUROCLAW_FEATURE_SKILLS=on uses them.
 *
 *   bun scripts/open-model.mjs loop-neurons [--moments 900] [--cache states.bin] [--jobs 28]
 *        Teach the command neurons of the command loops (loop-neurons.ts) on jobs made by code, and score them on jobs
 *        with other wordings. --jobs also lets that many held-out jobs run from start to end, with the neurons and with
 *        Kimi writing every command itself. NEUROCLAW_COMMAND_LOOPS=on uses them.
 *   bun scripts/open-model.mjs loops <file> "job" ["job" ...]
 *        Several loops in one text file at once, a seed (run1, run2 ...) and a job each.
 *
 *   bun scripts/open-model.mjs hardware
 *        This computer's CPU, GPUs, NPUs and TPUs, and the hardware switches. --hardware=cpu=6,gpu=off,ram=4096,native=off on any
 *        command here sets them for that run (`models && skills/core/hardware-flags.ts`).
 *
 * The weights live in ~/.neuroclaw/open-models/<id>/ (CORONA_DATA_DIR moves
 * it). Choose a model for the app with NEUROCLAW_OPEN_MODEL=<id>.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startThinking } from './think-icon.mjs';
import { takeHardwareFlag } from './hardware-flag.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
takeHardwareFlag();
// The thinking icon for this command, on the terminal's last line while it works (think-icon.mjs).
await startThinking(process.argv[2] || 'status');
const isBun = typeof globalThis.Bun !== 'undefined';
const src = path.join(ROOT, 'models && skills', 'core', 'open-model');
const dist = path.join(ROOT, 'dist', 'models && skills', 'core', 'open-model');
const base = isBun ? src : dist;
const ext = isBun ? '.ts' : '.js';
if (!existsSync(path.join(base, `open-brain${ext}`))) {
  console.error(isBun ? `missing ${base}` : 'Build first (node scripts/build-backend.mjs), or run this with bun.');
  process.exit(1);
}
const load = (name) => import(new URL(`file://${path.join(base, name + ext)}`).href);
process.env.NEUROCLAW_OPEN_MODEL ??= 'kimi-best'; // Asked for by running this; in the app your own network answers unless Kimi is chosen.
const { OpenBrain, CATALOG, chosenModel, modelsRoot, modelStore, ramRoot } = await load('open-brain');

const [cmd = 'status', ...args] = process.argv.slice(2);
const log = (s) => console.log(`  ${s}`);

if (cmd === 'status') {
  const choice = chosenModel();
  console.log(`models folder: ${modelsRoot()}`);
  console.log(`chosen: ${choice ? `${choice.id} (${choice.dir})` : 'off'}`);
  for (const e of CATALOG) console.log(`  ${e.id.padEnd(12)} ${e.title}, ${e.licence}. ${e.about}`);
  console.log(`state: ${JSON.stringify(new OpenBrain(choice).getStatus())}`);
} else if (cmd === 'hardware') {
  const { hardwareReport, HARDWARE_SWITCHES } = await load('../hardware-flags');
  const r = hardwareReport();
  console.log(`CPU: ${r.cpu.model}, ${r.cpu.threads} threads`);
  console.log(`GPU: ${r.gpus.length ? r.gpus.map((g, i) => `${i}: ${g.name}, driver ${g.driver}${g.vramMB ? `, ${g.vramMB} MB` : ''}${g.builtIn ? ', built into the processor' : ''}`).join('; ') : 'none found'}`);
  for (const [kind, chips] of [['NPU', r.npus], ['TPU', r.tpus]]) console.log(`${kind}: ${chips.map((c) => `${c.name}, driver ${c.driver}`).join('; ') || 'none found'}`);
  for (const s of HARDWARE_SWITCHES) console.log(`  ${s.padEnd(7)} ${String(r.flags[s] === null ? 'auto' : r.flags[s] === false || (s === 'ram' && r.flags[s] === 0) ? 'off' : r.flags[s]).padEnd(6)} (${r.from[s]})`);
  for (const p of r.problems) console.log(`  left out ${p}`);
  console.log(r.note);
} else if (cmd === 'fetch') {
  if (args[0]) process.env.NEUROCLAW_OPEN_MODEL = args[0];
  const brain = new OpenBrain(chosenModel());
  const ok = await brain.prepare({ allowDownload: true, log });
  await brain.close();
  process.exit(ok ? 0 : 1);
} else if (cmd === 'convert') {
  const [file, id] = args;
  if (!file || !id) { console.error('usage: convert <file.gguf> <id>'); process.exit(2); }
  const { convertGgufToText } = await load('text-weights');
  const dir = path.join(modelsRoot(), id);
  convertGgufToText(path.resolve(file), dir, `converted from ${path.basename(file)} on ${new Date().toISOString()}`, log);
  console.log(`wrote ${dir}. Use it with NEUROCLAW_OPEN_MODEL=${id}`);
} else if (cmd === 'pace') {
  const { paceTarget, paceWords, readTime } = await load('pace');
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const settings = (opt('settings') ?? 'none,60s,20s,instant').split(',').map((x) => x.trim()).filter(Boolean);
  const maxTokens = Number(opt('max') ?? 60);
  const brain = new OpenBrain(chosenModel());
  if (!(await brain.prepare({ allowDownload: false, log }))) { console.error(brain.getStatus().detail); process.exit(1); }
  // Questions with an answer that can be checked, so "does it still hold" is a fact, not a feeling.
  const qs = [
    ['What is the capital of France? Answer in one sentence.', /paris/i],
    ['What is 12 times 12? Answer with the number.', /144/],
    ['Which planet is known as the Red Planet? One sentence.', /mars/i],
    ['Name the largest ocean on Earth in one sentence.', /pacific/i],
  ];
  const sys = { role: 'system', content: 'You are NeuroClaw, a personal AI that runs locally on its owner\'s own computer. You are helpful, direct and honest.' };
  // one warm-up so the first setting does not pay for loading islands from disk
  await brain.chat([sys, { role: 'user', content: 'Hi' }], { maxTokens: 4, temperature: 0 });
  const rows = [];
  for (const st of settings) {
    const instant = st === 'instant';
    const target = paceTarget(instant);
    const limit = instant || st === 'none' ? null : readTime(st);
    if (!instant && st !== 'none' && limit === null) { console.error(`not a time: ${st}`); process.exit(2); }
    let first = 0, wps = 0, total = 0, islands = 0, right = 0, full = 0, kept = 0;
    for (const [q, ok] of qs) {
      const r = await brain.chat([sys, { role: 'user', content: q }], { maxTokens, temperature: 0, paceMs: target, ...(limit ? { timeLimitAt: Date.now() + limit, deadlineMs: 0 } : {}) });
      const p = r.pace;
      first += p.firstPieceMs; wps += p.wordsPerSecond; total += p.totalMs; islands += p.islandsAvg; full = p.islandsFull;
      if (!limit || p.totalMs <= limit + 250) kept++;
      if (ok.test(r.text)) right++;
      console.log(`  [${st}] ${q}\n      -> ${r.text.trim().replace(/\s+/g, ' ').slice(0, 160)}`);
    }
    const n = qs.length;
    rows.push({ setting: st, asked: limit ? `within ${limit / 1000} s` : paceWords(target), keptToIt: `${kept}/${qs.length}`, firstWordS: +(first / n / 1000).toFixed(2), wordsPerSecond: +(wps / n).toFixed(2), replyS: +(total / n / 1000).toFixed(2), islands: `${(islands / n).toFixed(1)} of ${full}`, right: `${right}/${n}` });
  }
  console.log('');
  console.table(rows);
  await brain.close();
} else if (cmd === 'chat' || cmd === 'bench') {
  const { paceTarget, readTime } = await load('pace');
  const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const lv = flag('limit');
  const limit = lv === undefined ? null : readTime(lv);
  if (lv !== undefined && limit === null) { console.error(`not a time: ${lv} (try 30s, 2m)`); process.exit(2); }
  const instant = args.includes('--instant');
  if (instant) args.splice(args.indexOf('--instant'), 1);
  const paceMs = paceTarget(instant);
  const brain = new OpenBrain(chosenModel());
  if (!(await brain.prepare({ allowDownload: false, log }))) { console.error(brain.getStatus().detail); process.exit(1); }
  const messages = cmd === 'chat'
    ? [args.join(' ') || 'Hello! Who are you?']
    : ['What is the capital of France?', 'Write a haiku about a computer that dreams.', 'Explain in two sentences why the sky is blue.'];
  for (const m of messages) {
    console.log(`\n> ${m}`);
    const r = await brain.chat([
      { role: 'system', content: 'You are NeuroClaw, a personal AI that runs locally on its owner\'s own computer. You are helpful, direct and honest.' },
      { role: 'user', content: m },
    ], { maxTokens: 300, paceMs, ...(limit ? { timeLimitAt: Date.now() + limit, deadlineMs: 0 } : {}), onText: (t) => process.stdout.write(t) });
    const tps = r.newTokens / Math.max(0.001, r.decodeMs / 1000);
    console.log(`\n  [${r.promptTokens} prompt pieces in ${r.prefillMs} ms, ${r.newTokens} reply pieces at ${tps.toFixed(1)}/s]`);
    if (r.pace) console.log(`  [response time: first word ${(r.pace.firstPieceMs / 1000).toFixed(1)} s, ${r.pace.wordsPerSecond} words/s, ${r.pace.canShrink ? `${r.pace.islandsAvg} of ${r.pace.islandsFull} islands a piece` : 'whole AI'}]`);
  }
  console.log(`  ${JSON.stringify(brain.getStatus().info)}`);
  await brain.close();
} else if (cmd === 'get') {
  const { getSmallKimi, getBestKimi } = await load('kimi-get');
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const t0 = Date.now();
  const common = {
    convert: args.includes('--convert') ? true : undefined,
    experts: ['q8', 'q4', 'q2'].includes(opt('experts')) ? opt('experts') : 'auto',
    from: opt('from'),
    log: (s) => log(`${s} (${((Date.now() - t0) / 60000).toFixed(1)} min)`),
  };
  const want = opt('model');
  const r = want
    ? { model: want, dir: path.join(modelsRoot(), want), ...(await getSmallKimi({ ...common, model: want, out: path.join(modelsRoot(), want) })) }
    : await getBestKimi(modelsRoot(), { ...common, ramRoot: modelStore() === 'auto' ? ramRoot() : undefined });
  console.log(r.how === 'already' ? `${r.model} is already here (${r.dir})` : `got ${r.model} (${r.how}, islands ${r.format}) in ${r.dir}; it is now the app's AI`);
} else if (cmd === 'share' || cmd === 'receive') {
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const ns = await load('net-skills');
  const sl = await load('shared-learning');
  if (cmd === 'share') {
    const name = args.find((a) => !a.startsWith('--'));
    const skill = ns.listNetSkills(choice.dir).find((s) => s.info.name === name);
    if (!skill) { console.error(`no net skill "${name}" (see: skills)`); process.exit(2); }
    console.log('note: a skill is numbers, but it was learned from your own talk and can carry what you told it.');
    if (args.includes('--file')) console.log(`wrote ${sl.exportSharedSkill(skill, choice.id, ROOT)}`);
    else {
      const token = process.env.NEUROCLAW_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
      if (!token) { console.error('set GITHUB_TOKEN (a GitHub token of yours) to send it, or use --file'); process.exit(2); }
      console.log(`shared: ${await sl.shareSkill(skill, choice.id, { token, log })}`);
    }
  } else {
    const { isModelFolder } = await load('text-weights');
    let model;
    if (isModelFolder(choice.dir)) { const { OpenModel } = await load('model'); model = new OpenModel(choice.dir, {}); }
    else { const { KimiLinearModel } = await load('kimi-model'); model = new KimiLinearModel(choice.dir, {}); }
    ns.attachNetSkills(model, choice.dir);
    const r = await sl.receiveSharedSkills(model, choice.dir, choice.id, { log });
    console.log(`${r.installed} shared skill(s) installed, ${r.refused} left out`);
    model.close();
  }
} else if (cmd === 'pack') {
  const [dir, outDir] = args;
  if (!dir || !outDir) { console.error('usage: pack <model folder> <out folder>'); process.exit(2); }
  const { packWeights } = await load('kimi-get');
  console.log(await packWeights(path.resolve(dir), path.resolve(outDir), { onPart: (f, p) => log(`${p.name}: ${(p.bytes / 1e9).toFixed(2)} GB, ${p.files} files`) }));
} else if (cmd === 'score') {
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const { isModelFolder } = await load('text-weights');
  const text = args.join(' ') || 'The capital of France is Paris. Water boils at one hundred degrees Celsius at sea level. The quick brown fox jumps over the lazy dog.';
  const t0 = Date.now();
  let model;
  if (isModelFolder(choice.dir)) { const { OpenModel } = await load('model'); model = new OpenModel(choice.dir, {}); }
  else { const { KimiLinearModel } = await load('kimi-model'); model = new KimiLinearModel(choice.dir, {}); }
  console.log(`${choice.id} loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const t1 = Date.now();
  const r = model.score(text);
  console.log(`score: ${r.nll.toFixed(3)} nats per piece over ${r.pieces} pieces (${((Date.now() - t1) / 1000).toFixed(1)} s)`);
  if (model.chatIds) {
    const g = model.generate(model.chatIds([{ role: 'user', content: 'What is the capital of France? Answer in one sentence.' }]), { maxTokens: 24, temperature: 0 });
    console.log(`reply: ${g.text.trim()} [${g.newTokens} pieces at ${(g.newTokens / Math.max(0.001, g.decodeMs / 1000)).toFixed(2)}/s]`);
  }
  model.close();
} else if (cmd === 'kimi') {
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const out = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : path.join(modelsRoot(), 'kimi-k3.1-pro');
  const { convertKimi } = await load('kimi-convert');
  const t0 = Date.now();
  const r = await convertKimi({
    out,
    source: opt('source'),
    experts: opt('experts') === 'q2' ? 'q2' : opt('experts') === 'mx4' ? 'mx4' : 'auto',
    layers: opt('layers')?.split(',').map(Number),
    log: (s) => log(`${s} (${((Date.now() - t0) / 60000).toFixed(1)} min)`),
  });
  console.log(`${r.done ? 'finished' : 'trial done'}: ${r.tensorsWritten} written, ${r.tensorsSkipped} already there, ${(r.bytesFetched / 1e9).toFixed(1)} GB read`);
} else if (cmd === 'neuron-code') {
  // Write the zip translator's neurons out as Bun code you can open (one line per neuron).
  const choice = chosenModel();
  const zt = await load('zip-translator');
  if (!choice || !zt.hasTranslators(choice.dir)) { console.error('no zip translator here yet (bun scripts/zip-kimi.mjs gets it)'); process.exit(1); }
  for (const f of zt.writeNeuronCode(choice.dir)) console.log(`wrote ${f}`);
  process.exit(0);
} else if (cmd === 'meanings') {
  // Kimi's meaning space: pieces with the same meaning joined into one unit, written to meanings.txt (open it and read it).
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const mn = await load('meanings');
  const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  const units = mn.buildMeanings(model.pieces, (id) => model.inputRow(id));
  const f = mn.writeMeanings(choice.dir, model.pieces, units);
  const close = units.filter((u) => u.closeness !== undefined);
  console.log(`wrote ${f}: ${units.length} meanings joining ${units.reduce((a, u) => a + u.members.length, 0)} pieces; members are ${(close.reduce((a, u) => a + u.closeness, 0) / Math.max(1, close.length)).toFixed(2)} alike in Kimi's space on average (1 = the same)`);
  console.log('NEUROCLAW_MEANING_SPACE=on makes Kimi hear every piece as its meaning (off by default: it changes what Kimi reads)');
  model.close();
  process.exit(0);
} else if (cmd === 'memory') {
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const M = await load('memory-skill');
  const [what = 'list', note = ''] = args;
  if (what === 'forget-all') { M.forgetAll(choice.dir); console.log('forgot everything'); process.exit(0); }
  if (!['list', 'add', 'forget'].includes(what) || (what !== 'list' && !note)) { console.error('usage: memory [add "note" | forget "note" | forget-all]'); process.exit(2); }
  const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  const memory = M.loadMemorySkill(choice.dir, model.config.dim) ?? new M.MemorySkill(model.config.dim);
  if (what === 'add') console.log(`${M.remember(model, choice.dir, memory, note, { log })} neurons`);
  else if (what === 'forget') { const ok = memory.forget(note); if (ok) M.saveMemorySkill(choice.dir, memory); console.log(ok ? 'forgotten' : 'there is no such note'); }
  for (const n of memory.notes) console.log(`${String(n.keys.length).padStart(4)} neurons  ${n.text}`);
  console.log(`${memory.notes.length} notes; ${M.memorySkillOn() ? 'in use' : 'disabled (NEUROCLAW_MEMORY_SKILL=off)'}`);
  model.close();
  process.exit(0);
} else if (cmd === 'thinking-skill') {
  // Ask Kimi each question straight away and after thinking, and teach one neuron which questions thinking helped.
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const { appendFileSync, existsSync: has } = await import('node:fs');
  const T = await load('thinking-skill'), zt = await load('zip-translator'), th = await load('kimi-thinking');
  const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  const zk = new zt.MemoryZipKimi(model);
  const cache = args.includes('--cache') ? args[args.indexOf('--cache') + 1] : null;
  const done = new Map(cache && has(cache) ? readFileSync(cache, 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l); return [r.q, r]; }) : []);
  const lessons = [];
  for (const [q, right] of T.THINK_QUESTIONS) {
    let r = done.get(q);
    if (!r) {
      const ids = model.chatIds(T.oneTurn(q));
      const state = Array.from(model.stateAfter(ids));
      const plain = model.generate(ids, { maxTokens: 250, temperature: 0 }).text;
      const t = th.thinkThenReply((p, o) => zk.reply(p, { ...o, stop: [zt.CHAT_END] }), zt.chatBytes(T.oneTurn(q)), { maxBytes: 160, temperature: 0 });
      r = { q, state, plain, thoughts: t.thoughts, thought: new TextDecoder().decode(t.answer) };
      if (cache) appendFileSync(cache, JSON.stringify(r) + '\n');
    }
    const l = { state: Float32Array.from(r.state), plainRight: right.test(r.plain), thoughtRight: right.test(r.thought) };
    lessons.push(l);
    log(`${l.plainRight ? 'right' : 'wrong'} -> ${l.thoughtRight ? 'right' : 'wrong'}  ${q.slice(0, 70)}  ${JSON.stringify(r.plain.slice(0, 30))} / ${JSON.stringify(r.thought.slice(0, 30))}`);
  }
  const learn = lessons.filter((_, i) => i % 4 !== 3), held = lessons.filter((_, i) => i % 4 === 3);
  const skill = T.teachThinking(learn), s = T.scoreThinking(skill, held);
  skill.about = `held out, ${s.n} questions: ${s.never} right without thinking, ${s.always} always thinking, ${s.chosen} when it chooses (${s.thoughts} thought about)`;
  console.log(skill.about);
  console.log(T.thinkingWorthIt(s) ? `installed: ${T.saveThinkingSkill(choice.dir, skill)}` : 'not installed: it did not beat answering straight away');
  model.close();
  process.exit(0);
} else if (cmd === 'translator-skills') {
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const X = await load('translator-skills'), ns = await load('net-skills');
  const { existsSync: has, writeFileSync } = await import('node:fs');
  const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  ns.attachNetSkills(model, choice.dir);
  const cache = args.includes('--cache') ? args[args.indexOf('--cache') + 1] : null;
  const lessons = cache && has(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : X.translatorLessons(model, undefined, { log });
  if (cache && !has(cache)) writeFileSync(cache, JSON.stringify(lessons, null, 1));
  if (args[0] !== 'out') X.teachInputTranslator(model, choice.dir, lessons, { log });
  if (args[0] !== 'in') X.teachOutputTranslator(model, choice.dir, lessons, { log });
  model.close();
  process.exit(0);
} else if (cmd === 'loop-skill') {
  // The loop skill: a learned neuron on Kimi's state that says when a reply is done. Taught on Kimi's own replies.
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const ls = await load('loop-skill');
  const zt = await load('zip-translator');
  const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  const zk = new zt.MemoryZipKimi(model);
  const prompts = args[0] ? readFileSync(args[0], 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : [
    'What is the capital of France?', 'Say hello.', 'Give me three colours.', 'What is 7 times 8?', 'Write one sentence about the sea.',
    'Who wrote Romeo and Juliet?', 'Name a fruit that is yellow.', 'How many legs does a spider have?', 'Tell me a short fact about the Moon.',
    'What day comes after Monday?', 'Explain what a noun is in one line.', 'Suggest a name for a cat.', 'What is water made of?', 'Count from one to five.',
    'What is the opposite of hot?', 'Write a two-line poem about rain.',
  ];
  const chats = [], thoughts = [];
  const th = await load('kimi-thinking');
  for (const q of prompts) {
    const prompt = zk.ids(zt.chatBytes([{ role: 'user', content: q }]));
    const r = model.generate(prompt, { maxTokens: 160, temperature: 0 });
    if (r.stoppedBy !== 'end') { log(`"${q}": Kimi did not finish in 160 pieces; left out`); continue; }
    chats.push([...prompt, ...zk.ids(r.text), model.config.eosIds[0]]);
    log(`"${q}" -> ${JSON.stringify(r.text.slice(0, 60))}`);
    // and a thinking pass: its end is "stop" (01), not "send" (11)
    const tp = zk.ids(new TextDecoder().decode(zt.chatBytes([{ role: 'user', content: q }])) + th.THINK_START);
    const t = model.generate(tp, { maxTokens: 160, temperature: 0 });
    if (t.stoppedBy === 'end') thoughts.push([...tp, ...zk.ids(t.text), model.config.eosIds[0]]);
  }
  const mix = (a, b) => a.flatMap((x, i) => (b[i] ? [x, b[i]] : [x])).concat(b.slice(a.length));
  const ex = mix(ls.loopExamplesFromChats(model, chats, true), ls.loopExamplesFromChats(model, thoughts, false));
  const cut = Math.max(1, Math.floor(ex.length * 0.75));
  const r = ls.trainLoopSkill(model, ex.slice(0, cut), ex.slice(cut), { log });
  const pct = (a, b) => `${a}/${b}`;
  const about = `taught ${new Date().toISOString()} on ${chats.length} of Kimi's own replies and ${thoughts.length} thinking passes; held out: ends found ${pct(r.heldOut.stopsFound, r.heldOut.stops)}, right code (11 send / 01 stop) ${pct(r.heldOut.codesRight, r.heldOut.stopsFound)}, false stops ${pct(r.heldOut.falseStops, r.heldOut.goes)}`;
  console.log(`wrote ${ls.saveLoopSkill(choice.dir, r.skill, about)}\n${about}`);
  console.log('NEUROCLAW_LOOP_SKILL=on lets it run the reply loop (off by default)');
  model.close();
  process.exit(0);
} else if (cmd === 'research-skill') {
  // The research skill: one neuron on Kimi's state that says "look this up". Taught on Kimi's states, checked on held-out questions.
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const rs = await load('research-skill');
  const readTsv = (f) => readFileSync(f, 'utf8').split('\n').map((l) => l.split('\t')).filter((p) => p.length >= 2 && /^(look|answer)$/.test(p[0].trim())).map((p) => ({ look: p[0].trim() === 'look', q: p.slice(1).join(' ').trim() }));
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const files = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
  const train = files[0] ? readTsv(files[0]) : rs.RESEARCH_TRAIN;
  const held = files[1] ? readTsv(files[1]) : rs.RESEARCH_HELD;
  const t0 = Date.now();
  const tlog = (s) => log(`${s} (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
  // --shard i/n: only read questions (Kimi's states, one RQ line each) for this share of the set, for teaching elsewhere.
  // --read <file>: teach from RQ lines read before (any text holding them, e.g. the logs of the shards).
  if (opt('shard')) {
    const [i, n] = opt('shard').split('/').map(Number);
    const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
    const all = [...train.map((x, k) => ['train', k, x]), ...held.map((x, k) => ['held', k, x])].filter((_, k) => k % n === i);
    for (const [set, k, x] of all) { console.log(rs.readQuestionLine(set, k, rs.readQuestion(model, x))); tlog(`read ${set} ${k}`); }
    model.close();
    process.exit(0);
  }
  let r;
  if (opt('read')) {
    const got = rs.parseReadQuestionLines(readFileSync(opt('read'), 'utf8'), { train, held });
    console.log(`read before: ${got.train.length}/${train.length} training and ${got.held.length}/${held.length} held-out questions`);
    r = rs.trainResearchSkillOn(got.train, got.held, { log: tlog });
  } else {
    const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
    r = rs.trainResearchSkill(model, train, held, { log: tlog });
    model.close();
  }
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  const line = (name, h) => `${name}: ${h.right}/${h.n} right (${pct(rs.accuracy(h))}, balanced ${pct(rs.balanced(h))}); look-ups found ${h.looksFound}/${h.looks}, looked up when not needed ${h.falseLooks}/${h.answers}`;
  console.log(`held out, research skill (Kimi's ${r.skill.at} state): ${line('', r.heldOut).slice(2)}`);
  console.log(`held out, words-only baseline: ${line('', r.wordsHeldOut).slice(2)}`);
  console.log(`training set: ${line('', r.train).slice(2)}`);
  for (const m of r.misses) console.log(`  missed: [${m.look ? 'look' : 'answer'}] p=${m.p.toFixed(2)} ${m.q}`);
  const about = `taught ${new Date().toISOString()} on ${train.length} questions (Kimi's ${r.skill.at} state); held out ${r.heldOut.right}/${r.heldOut.n} right (${pct(rs.accuracy(r.heldOut))}), look-ups found ${r.heldOut.looksFound}/${r.heldOut.looks}, needless look-ups ${r.heldOut.falseLooks}/${r.heldOut.answers}; words-only baseline ${r.wordsHeldOut.right}/${r.wordsHeldOut.n}`;
  console.log(`wrote ${rs.saveResearchSkill(choice.dir, r.skill, about)}`);
  console.log('NEUROCLAW_RESEARCH_SKILL=on lets it look things up in the chat (off by default)');
} else if (cmd === 'feature-skills') {
  // NeuroClaw's own features as net skills (feature-skills.ts), taught on the model's state for each request.
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const F = await load('feature-skills');
  const ns = await load('net-skills');
  const { isModelFolder } = await load('text-weights');
  const model = isModelFolder(choice.dir) ? new (await load('model')).OpenModel(choice.dir, {}) : new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  ns.attachNetSkills(model, choice.dir);
  const at = args.indexOf('--cache'), cacheFile = at >= 0 ? args[at + 1] : null;
  // Tools the AI made (self-extend.ts writes them here when they grow a skill) become skills too.
  const madeFile = path.join(path.dirname(F.featureSkillsFile(choice.dir)), 'made-tools.jsonl');
  const made = existsSync(madeFile) ? readFileSync(madeFile, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) : [];
  const defs = F.defsWithMadeTools(made);
  const { train, heldOut } = F.splitExamples([...F.featureExamples(), ...F.madeToolExamples(made)]);
  const cache = cacheFile && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const layer = F.featureLayer(model);
  // Requests are read as command code, the way the chat is (docs/BUN_LOOP.md): 61 of 84 right on Moonlight, 57 as plain turns.
  if (cache.__layer !== undefined && (cache.__layer !== layer || cache.__reads !== 'commands')) { log('the cache was read in another way; starting again'); for (const k of Object.keys(cache)) delete cache[k]; }
  cache.__layer = layer; cache.__reads = 'commands';
  log(`reading each request at layer ${layer || 'final'}${model.layerCount ? ` of ${model.layerCount}` : ''}`);
  const t0 = Date.now();
  let done = 0;
  const kimiFeatures = (e) => {
    if (!cache[e.text]) {
      cache[e.text] = Array.from(F.requestFeatures(model, e.text, layer, true));
      done++;
      if (done % 20 === 0) { log(`read ${done} requests (${((Date.now() - t0) / 1000 / done).toFixed(1)} s each)`); if (cacheFile) writeFileSync(cacheFile, JSON.stringify(cache)); }
    }
    return { f: Float32Array.from(cache[e.text]), skills: e.skills, text: e.text };
  };
  const kTrain = train.map(kimiFeatures), kHeld = heldOut.map(kimiFeatures);
  if (cacheFile) writeFileSync(cacheFile, JSON.stringify(cache));
  log(`read ${train.length + heldOut.length} requests in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  const k = F.teachFeatureSkills(defs, kTrain, { log, examplesFrom: kTrain[0].f.length / 2 });
  k.skills.layer = layer; k.skills.code = true;
  const byte = (e) => ({ f: F.byteFeatures(e.text), skills: e.skills, text: e.text });
  const b = F.teachFeatureSkills(defs, train.map(byte), { examplesFrom: 0 });
  const kr = F.scoreFeatureSkills(k.skills, kHeld), br = F.scoreFeatureSkills(b.skills, heldOut.map(byte));
  console.log(`held out, ${heldOut.length} requests the skills never trained on:`);
  console.log(`  on ${choice.id}'s state: ${F.reportLine(kr)}`);
  console.log(`  byte patterns (no model): ${F.reportLine(br)}`);
  for (const [name, r] of Object.entries(kr.perSkill)) console.log(`    ${name.padEnd(16)} found ${r.found}/${r.needed}, extra ${r.extra}`);
  for (const m of kr.misses) console.log(`    missed: ${JSON.stringify(m.text)} needed ${m.needed.join('+')} woke ${m.woke.join('+') || 'nothing'}`);
  const about = `taught ${new Date().toISOString()} on ${choice.id}, ${train.length} requests; held out ${heldOut.length}: ${F.reportLine(kr)}; byte baseline ${F.reportLine(br)}`;
  console.log(`wrote ${F.saveFeatureSkills(choice.dir, k.skills, about)}`);
  console.log('NEUROCLAW_FEATURE_SKILLS=on lets them pick the tools (off by default)');
  model.close();
  process.exit(0);
} else if (cmd === 'loop-neurons' || cmd === 'loops') {
  const choice = chosenModel();
  const { isModelFolder } = await load('text-weights');
  if (!choice || isModelFolder(choice.dir)) { console.error('command loops need Kimi (get it with: bun scripts/open-model.mjs get)'); process.exit(1); }
  const N = await load('loop-neurons'), L = await load('../command-loop');
  const kimi = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  if (cmd === 'loops') {
    const [file, ...jobs] = args;
    if (!file || !jobs.length) { console.error('usage: loops <file> "job" ["job" ...]'); process.exit(2); }
    const doc = new L.SharedDocument(existsSync(file) ? readFileSync(file, 'utf8') : ''), brain = N.kimiBrain(kimi, N.loadLoopNeurons(choice.dir)), loops = new L.CommandLoops();
    jobs.forEach((job, i) => loops.add(new L.CommandLoop({ kind: 'run', n: i + 1 }, job, doc, brain)));
    // The file is saved after every command, so it can be read while the loops work.
    await loops.run({ onStep: (s, loop) => { log(`${s.seed}: ${s.ran ? loop.did.at(-1).code : 'no neuron said yes'}${s.ok ? '' : ` (not done: ${s.result})`}`); if (s.ran) writeFileSync(file, doc.text); } });
    for (const l of loops.all) log(`${l.seed} ended: ${l.end}${l.said.length ? `, said: ${l.said.join(' ')}` : ''}`);
    kimi.close();
    process.exit(0);
  }
  const { loopJobs } = await load('loop-neurons-data');
  const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
  const { appendFileSync } = await import('node:fs');
  const want = Number(opt('moments', 900)), cache = opt('cache', null), dim = kimi.config.dim;
  const teach = loopJobs(420, { seed: 1 }).moments.slice(0, want), held = loopJobs(98, { seed: 2, held: true });
  const read = (name, moments) => {
    // States already read are kept in <cache>.<name>, one after the other, so a stopped run goes on where it was.
    const f = cache && `${cache}.${name}`, old = f && existsSync(f) ? readFileSync(f) : Buffer.alloc(0), t0 = Date.now();
    return moments.map((m, i) => {
      if ((i + 1) * dim * 4 <= old.length) return { command: m.command, state: new Float32Array(new Uint8Array(old.subarray(i * dim * 4, (i + 1) * dim * 4)).buffer) };
      const state = N.loopState(kimi, m.view).slice();
      if (f) appendFileSync(f, Buffer.from(state.buffer));
      if (i % 20 === 19) log(`${name}: ${i + 1} of ${moments.length} moments, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
      return { command: m.command, state };
    });
  };
  const start = N.kimiNeurons(kimi), heldRows = read('held', held.moments), net = N.teachLoopNeurons(read('teach', teach), { start });
  const s0 = N.scoreLoopNeurons(start, heldRows), s = N.scoreLoopNeurons(net, heldRows);
  log(`before teaching: the right neuron first in ${s0.first} of ${s0.moments} moments; a wrong yes in ${s0.wrongYes}`);
  const about = `held out: the right neuron first in ${s.first} of ${s.moments} moments, with a full yes in ${s.yes}; a wrong yes in ${s.wrongYes}`;
  console.log(about);
  for (const [k, n] of Object.entries(s.missed).sort((a, b) => b[1] - a[1])) log(`${n} x ${k.replace('>', ' taken for ')}`);
  console.log(`wrote ${N.saveLoopNeurons(choice.dir, net, `taught ${new Date().toISOString()} on ${choice.id}, ${teach.length} moments; ${about}`)}`);
  const whole = held.jobs.filter((j) => j.commands.length).slice(0, Number(opt('jobs', 0)));
  for (const [name, brain] of whole.length ? [['taught neurons', N.kimiBrain(kimi, net)], ['Kimi writes every command', N.kimiBrain(kimi, null)]] : []) {
    let right = 0, steps = 0;
    const t0 = Date.now();
    for (const j of whole) {
      const doc = new L.SharedDocument(j.text), loop = new L.CommandLoop({ kind: 'run', n: 1 }, j.job, doc, brain);
      doc.move(loop.seed, j.row);
      while (!loop.end) await loop.step();
      const ok = N.jobRight(j, loop);
      if (ok) right++;
      steps += loop.did.length;
      log(`${ok ? 'right' : 'WRONG'} ${JSON.stringify(j.job)}: ${loop.did.map((d) => `${d.code}${d.ok ? '' : '!'}`).join(' ')} [${loop.end}]`);
    }
    console.log(`${name}: ${right} of ${whole.length} whole jobs right, ${((Date.now() - t0) / 1000 / Math.max(1, steps)).toFixed(1)} s a command`);
  }
  console.log('NEUROCLAW_COMMAND_LOOPS=on lets the AI use the loops (off by default)');
  kimi.close();
  process.exit(0);
} else if (cmd === 'net') {
  const choice = chosenModel();
  const { isModelFolder, matrixShape } = await load('text-weights');
  if (!choice || isModelFolder(choice.dir)) { console.error('the network is for Kimi (get it with: bun scripts/open-model.mjs get)'); process.exit(1); }
  const { readKimiLinearConfig } = await load('kimi-model');
  const { loadKimiNet, kimiNetOn } = await load('kimi-net');
  const c = readKimiLinearConfig(choice.dir);
  const file = path.join(choice.dir, 'net', 'net.txt');
  if (args.includes('--rebuild') && existsSync(file)) (await import('node:fs')).rmSync(file);
  const r = loadKimiNet(choice.dir, { dim: c.dim, layers: c.layers, vocab: matrixShape(choice.dir, 'lm_head.weight')[0], experts: c.experts, expertsUsed: c.expertsUsed, firstDense: c.firstDense, kdaLayers: c.kdaLayers, sharedExperts: c.sharedExperts });
  const neurons = [...r.net.groups.values()].reduce((a, g) => a + g.size, 0);
  console.log(`${choice.id}: ${r.net.groups.size} neuron groups (${neurons.toLocaleString()} neurons), ${r.net.lines.length} connections, ${r.note}`);
  console.log(`file: ${r.file}`);
  console.log(kimiNetOn() ? 'the AI talks through this network' : 'NEUROCLAW_KIMI_NET=off: the old fixed program talks instead');
  process.exit(0);
} else if (cmd === 'island-switch') {
  // Each island (expert) of Kimi is a skill: switch one off and the router picks among the rest.
  const choice = chosenModel();
  const [which, mode] = args;
  const m = /^(\d+)\.(\d+)$/.exec(which ?? '');
  if (!choice || !m || !['on', 'off'].includes(mode)) { console.error('usage: island-switch <layer>.<island> on|off'); process.exit(2); }
  const model = new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  model.setIsland(Number(m[1]), Number(m[2]), mode === 'on');
  console.log(`island ${which} is ${mode}; switched off now: ${model.islandsSwitchedOff.join(', ') || 'none'}`);
  model.close();
  process.exit(0);
} else if (cmd === 'ai-skills') {
  const A = await loadCore('ai-skills');
  const [name, mode] = args;
  if (name) {
    if (!['on', 'off'].includes(mode)) { console.error('usage: ai-skills [<name> on|off]'); process.exit(2); }
    const r = A.switchAiSkill(name, mode === 'on');
    console.log(r.ok ? `${name} is ${mode}` : r.why);
    process.exit(r.ok ? 0 : 1);
  }
  const choice = chosenModel();
  for (const s of A.listAiSkills(choice ? (await load('ai-connect')).connectedAiSkills(choice.dir) : [])) console.log(`${s.name.padEnd(14)} ${s.state.padEnd(10)} ${s.about}${s.note ? ` ${s.note}` : ''}`);
} else if (cmd === 'eyes') {
  const { eyesDir } = await load('sight');
  const r = await (await load('sight-convert')).getEyes({ out: eyesDir(), source: args.includes('--source') ? args[args.indexOf('--source') + 1] : undefined, log });
  console.log(`the eyes are in ${eyesDir()} (${r.written} parts written, ${r.kept} already there). NEUROCLAW_SIGHT=on lets the chat use them.`);
} else if (cmd === 'see') {
  const S = await load('sight');
  if (!args.length) { console.error('usage: see <picture> ...'); process.exit(2); }
  if (!(await load('sight-convert')).eyesReady(S.eyesDir())) { console.error('no eyes here yet: bun scripts/open-model.mjs eyes'); process.exit(1); }
  for (const file of args) {
    const t0 = Date.now(), words = await S.seePicture(path.resolve(file));
    console.log(`${file} (${((Date.now() - t0) / 1000).toFixed(1)} s): ${words.map((w) => `${w.word} ${w.score.toFixed(2)}`).join(', ') || 'no words'}`);
  }
  await S.closeEyes();
} else if (cmd === 'sight-learn') {
  if (args.length < 2) { console.error('usage: sight-learn <pictures folder> <captions.json> [--out file]'); process.exit(2); }
  const { eyesDir } = await load('sight');
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(eyesDir(), 'sight-words.txt');
  await (await load('sight-learn')).learnSight({ eyes: eyesDir(), pictures: args[0], captions: args[1], out, log });
  console.log(`written to ${out}`);
} else if (cmd === 'ai-connect') {
  const choice = chosenModel();
  if (!choice || !args[0]) { console.error('usage: ai-connect <name>'); process.exit(2); }
  const { isModelFolder } = await load('text-weights');
  const model = isModelFolder(choice.dir) ? new (await load('model')).OpenModel(choice.dir, {}) : new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  (await load('net-skills')).attachNetSkills(model, choice.dir);
  const r = await (await load('ai-connect')).connectAiSkill(model, choice.dir, args[0], { log });
  console.log(r.kept ? `${args[0]} is connected` : `connecting ${args[0]} did not help: not kept`);
  model.close();
  process.exit(0);
} else if (cmd === 'skill-switch') {
  const choice = chosenModel();
  const [name, mode] = args;
  if (!choice || !name || !['on', 'off'].includes(mode)) { console.error('usage: skill-switch <name> on|off'); process.exit(2); }
  const ok = (await load('net-skills')).setNetSkillEnabled(choice.dir, name, mode === 'on');
  console.log(ok ? `${name} is ${mode}` : `no net skill "${name}" here`);
  process.exit(ok ? 0 : 1);
} else if (cmd === 'skill' || cmd === 'skills' || cmd === 'train-island') {
  const choice = chosenModel();
  if (!choice) { console.error('the open model is off'); process.exit(1); }
  const ns = await load('net-skills');
  const { isModelFolder } = await load('text-weights');
  const model = isModelFolder(choice.dir) ? new (await load('model')).OpenModel(choice.dir, {}) : new (await load('kimi-model')).KimiLinearModel(choice.dir, {});
  ns.attachNetSkills(model, choice.dir);
  if (cmd === 'skills') {
    if (model instanceof (await load('kimi-model')).KimiLinearModel) {
      const c = model.config, off = model.islandsSwitchedOff;
      console.log(`islands: ${c.experts} a layer in ${c.layers - c.firstDense} layers, each a skill; ${off.length ? `off: ${off.join(', ')}` : 'all on'} (island-switch <layer>.<island> on|off)`);
    }
    for (const s of ns.listNetSkills(choice.dir)) console.log(`${s.info.enabled ? 'on ' : 'off'} ${s.info.name}: held-out ${s.info.baseLoss.toFixed(3)} -> ${s.info.skillLoss.toFixed(3)} (${s.info.about})`);
  } else if (cmd === 'skill') {
    const [name, ...notes] = args;
    if (!name || notes.length === 0) { console.error('usage: skill <name> "note" ...'); process.exit(2); }
    const r = ns.makeSkillFromNotes(model, choice.dir, { name, notes }, { log });
    console.log(r.kept ? `installed "${name}"` : `"${name}" did not help, not installed`);
  } else {
    const { readFileSync } = await import('node:fs');
    const [index, trainFile, heldFile] = args;
    const lines = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.trim());
    const r = ns.trainIsland(model, Number(index), { train: lines(trainFile), heldOut: lines(heldFile) }, { log });
    console.log(r.kept ? 'island kept' : 'island left as it was');
  }
  model.close();
} else {
  console.error(`unknown command ${cmd}`);
  process.exit(2);
}
