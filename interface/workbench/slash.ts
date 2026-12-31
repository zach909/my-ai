/**
 * The commands that come with the harness, and what `@` means in a message.
 *
 * Some answer at once, without the model (/help, /diff, /undo, /context ...); some are a prepared request (/init, /review,
 * /fix ...). A command file of the same name (commands.ts) wins over one of these, and /<skill> reads a skill
 * (skill-files.ts).
 *
 * `@path/to/file` puts that file in front of the model with the message, `@folder` its list of files, `@agent` asks for
 * that sub-agent. Files are read through the workbench's own door, so a rule that keeps a file from the agent keeps it
 * from here too, and only inside the project. An `@name` that is none of these is left as it was written.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { CommandDef } from './commands.js';
import { compact } from './compaction.js';
import { harnessState, setHarness } from './full-harness.js';
import { execLimited } from './hooks.js';
import { confine } from './paths.js';
import { skillFiles, skillText } from './skill-files.js';
import type { Workbench } from './workbench.js';

export interface SlashContext { args: string; session: string | null; agent: string; dataDir?: string }
/** `text`: answered, no model. `prompt`: go on with this request instead. `fresh`: the next message starts a new conversation. */
export interface SlashAnswer { text?: string; prompt?: string; agent?: string; fresh?: boolean; ok?: boolean }

export interface Builtin { name: string; what: string; hint?: string; run(wb: Workbench, c: SlashContext): SlashAnswer | Promise<SlashAnswer> }

const say = (text: string, ok = true): SlashAnswer => ({ text, ok });
const list = (rows: string[], none: string): SlashAnswer => say(rows.join('\n') || none);
const noTalk = say('There is no conversation yet.', false);
const files = (r: { ok: boolean; files: string[]; reason?: string }, did: string): SlashAnswer => r.ok ? say(`${did}: ${r.files.join(', ') || 'no files'}.`) : say(r.reason ?? 'It could not be done.', false);

export const BUILTIN_COMMANDS: Builtin[] = [
  { name: 'help', what: 'What you can type here', run: (wb, c) => {
    const own = wb.commands().map(x => `/${x.name}  ${x.description || 'your command'}`);
    const skills = skillFiles(wb.root, c.dataDir).map(s => `/${s.name}  ${s.description}`);
    return say([
      BUILTIN_COMMANDS.map(b => `/${b.name}${b.hint ? ` ${b.hint}` : ''}  ${b.what}`).join('\n'),
      own.length ? `Your commands:\n${own.join('\n')}` : '', skills.length ? `Skills:\n${skills.join('\n')}` : '',
      '@file puts a file in the message, @folder lists it, @agent asks for that sub-agent. What you type while it works is taken into account at its next step.',
    ].filter(Boolean).join('\n\n'));
  } },
  { name: 'init', what: 'Learn this project and write AGENTS.md', run: () => ({ prompt: 'Look through this project (its folders, README, build files, tests and existing instructions) and write AGENTS.md in the project root: what the project is, how to build, test and check it (only commands you found in the project), how the code is laid out, and the rules a newcomer would break. Keep it under 80 lines. If AGENTS.md exists, improve it and keep every rule in it.' }) },
  { name: 'plan', what: 'Plan it without changing anything', hint: '<task>', run: (_wb, c) => c.args ? { prompt: c.args, agent: 'plan' } : say('Say what to plan: /plan <task>', false) },
  { name: 'explore', what: 'Find something out, read-only and quickly', hint: '<question>', run: (_wb, c) => c.args ? { prompt: c.args, agent: 'explore' } : say('Say what to find: /explore <question>', false) },
  { name: 'go', what: 'Do the plan you just made', run: (_wb, c) => c.session ? { prompt: `Carry out the plan above, step by step, and check each step. ${c.args}`.trim(), agent: 'build' } : noTalk },
  { name: 'review', what: 'Review the changes that are not committed, or what you name', hint: '[what]', run: async (wb, c) => {
    const last = wb.checkpoints.list().filter(x => !x.undone).slice(-1)[0];
    const git = c.args ? '' : (await execLimited('git', ['--no-pager', 'diff', 'HEAD'], { cwd: wb.root, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' }, timeoutMs: 15_000 })).stdout.slice(0, 40_000);
    const diff = git || (c.args || !last ? '' : wb.checkpoints.diff(last.id));
    if (!c.args && !diff.trim()) return say('There is nothing to review: no uncommitted changes, and the agent has changed nothing.', false);
    return { agent: 'plan', prompt: `Review ${c.args || 'these changes'}. Look for what is wrong: bugs, cases that are missed, things that break elsewhere. Read the code around a change before judging it. List only real problems, the worst first, each with its file and line and why. Say so if there are none.${diff ? `\n\n\`\`\`diff\n${diff}\n\`\`\`` : ''}` };
  } },
  { name: 'fix', what: 'Fix a problem the round review found', hint: '<number>', run: async (_wb, c) => {
    const { roundReview } = await import('./round-review.js');
    const open = roundReview().issues().filter(i => i.open);
    const it = open.find(i => i.id === c.args.replace(/^#/, '').trim());
    if (!it) return say(open.length ? `Which one?\n${open.slice(0, 15).map(i => `/fix ${i.id}  ${i.part}: ${i.detail}`).join('\n')}` : 'The review has no open problems.', !!open.length && !c.args);
    return { agent: 'build', prompt: roundReview().fixPrompt(it) };
  } },
  { name: 'compact', what: 'Shorten this conversation, keeping what matters', run: (wb, c) => {
    const s = c.session ? wb.sessions.get(c.session) : null;
    if (!s) return noTalk;
    const size = s.messages.reduce((n, m) => n + m.content.length, 0);
    const r = compact(s.messages, { budgetChars: Math.max(2000, Math.floor(size / 3)), threshold: 0 });
    const sum = r.compacted ? r.messages.find(m => m.summary) : null;
    if (!sum) return say('It is short already.');
    wb.sessions.append(c.session!, { role: 'system', content: sum.content, summary: true });
    return say(`Shortened: ${size} characters of conversation are now a summary of ${sum.content.length}. The whole conversation is still kept.`);
  } },
  { name: 'context', what: 'How full the conversation is, and what goes in front of it', run: (wb, c) => {
    const s = c.session ? wb.sessions.get(c.session) : null;
    const rules = wb.instructions.load(wb.root);
    return list([
      `Conversation: ${s ? `${s.messages.length} messages, ${s.messages.reduce((n, m) => n + m.content.length, 0)} characters` : 'none yet'}`,
      ...rules.map(b => `Instructions (${b.source}): ${path.basename(b.file)}, ${b.text.length} characters`),
      `Remembered about this project: ${wb.memory.all().length}`,
    ], '');
  } },
  { name: 'diff', what: 'What the agent last changed', hint: '[checkpoint]', run: (wb, c) => {
    const id = c.args || wb.checkpoints.list().filter(x => !x.undone).slice(-1)[0]?.id;
    const d = id ? wb.checkpoints.diff(id) : '';
    return d ? say(`\`\`\`diff\n${d}\n\`\`\``) : say('The agent has changed no files.');
  } },
  { name: 'undo', what: 'Put back the files the agent last changed', hint: '[force]', run: (wb, c) => files(wb.checkpoints.undo({ force: c.args === 'force' }), 'Put back') },
  { name: 'redo', what: 'Do again what was undone', hint: '[force]', run: (wb, c) => files(wb.checkpoints.redo({ force: c.args === 'force' }), 'Done again') },
  { name: 'agents', what: 'The agents there are', run: (wb) => list(wb.agents().map(a => `${a.name}  ${a.description}`), '') },
  { name: 'tools', what: 'The tools this agent has', run: async (wb, c) => {
    const { toolsFor } = await import('./agent-executor.js');
    const agent = wb.agents().find(a => a.name === c.agent) ?? wb.agents()[0];
    const t = await toolsFor(agent, wb, null);
    return list([`${t.length} tools for ${agent.name}:`, ...t.map(x => `${x.name}  ${wb.decide({ tool: x.permission, agent: agent.name }).decision === 'allow' ? '' : '(asks first) '}${x.description.split('. ')[0].slice(0, 110)}`)], '');
  } },
  { name: 'skills', what: 'The skills on this computer', run: (wb, c) => list(skillFiles(wb.root, c.dataDir).map(s => `/${s.name}  ${s.description} (${s.source})`), 'There are none. A skill is a folder with a SKILL.md, in .neuroclaw/skills of this project or in the app\'s workbench/skills.') },
  { name: 'permissions', what: 'What runs at once, what asks, what is refused', run: (wb) => list(wb.layers().flatMap(l => (['allow', 'ask', 'deny'] as const).filter(k => l.config[k]?.length).map(k => `${l.name} ${k}: ${l.config[k]!.join(', ')}`)), 'No rules.') },
  { name: 'sessions', what: 'Your conversations', run: (wb) => list(wb.sessions.list().slice(0, 20).map(s => `${s.id}  ${s.title}`), 'None yet.') },
  { name: 'export', what: 'This conversation as Markdown', run: (wb, c) => {
    const s = c.session ? wb.sessions.get(c.session) : null;
    return s ? say(`# ${s.header.title}\n\n${s.messages.filter(m => !m.summary).map(m => `**${m.role === 'user' ? 'You' : 'Agent'}**\n\n${m.content}`).join('\n\n')}`) : noTalk;
  } },
  { name: 'memory', what: 'What it remembers about this project', run: (wb) => list(wb.memory.all().map(e => `(${e.kind}) ${e.text}`), 'Nothing yet. /remember <something> adds to it.') },
  { name: 'remember', what: 'Remember something about this project', hint: '<text>', run: (wb, c) => { const r = wb.remember('note', c.args); return say(r.ok ? 'Remembered.' : r.reason ?? 'Not saved.', r.ok); } },
  { name: 'forget', what: 'Forget what matches', hint: '<words>', run: (wb, c) => { const n = wb.memory.forget(c.args); return say(n ? `Forgot ${n}.` : 'Nothing matches (give at least three letters).', n > 0); } },
  { name: 'usage', what: 'How much it did in the last week', run: (wb) => { const u = wb.usage.summary(7); return say(`${u.turns} turns and ${u.tools} tool calls in 7 days, ${Math.round(u.ms / 1000)} s in all; ${u.failures} did not work, ${u.blocked} of those were refused.`); } },
  { name: 'models', what: 'The AI that answers', run: async () => {
    const { openBrain } = await import('../../models && skills/core/open-model/open-brain.js');
    const s = openBrain().getStatus();
    return say(`${s.model ?? 'No model'}: ${s.state}${s.detail && s.detail !== s.state ? ` (${s.detail})` : ''}`);
  } },
  { name: 'jobs', what: 'Commands left running in the background', run: async () => { const { listJobs } = await import('./forever-jobs.js'); return list(listJobs().map(j => `${j.id}  ${j.running ? 'running' : j.exit}  ${j.command.slice(0, 100)}`), 'None.'); } },
  { name: 'learned', what: 'What it learned from past rounds', run: async () => { const { roundReview } = await import('./round-review.js'); return say(roundReview().tell()); } },
  { name: 'harness', what: 'The one switch for the whole harness', hint: 'on|off', run: (_wb, c) => {
    if (/^(on|off)$/i.test(c.args)) { const r = setHarness(/^on$/i.test(c.args), process.env, c.dataDir); return r.ok ? say(`The full harness is ${r.on ? 'on' : 'off'}.`) : say(r.reason!, false); }
    const s = harnessState(process.env, c.dataDir);
    return say([`The full harness is ${s.on ? 'on' : 'off'}. /harness on or /harness off changes it.`, ...s.parts.map(p => `${p.on ? 'on ' : 'off'}  ${p.what}${p.own ? ' (set by you)' : ''}`)].join('\n'));
  } },
  { name: 'status', what: 'Where it works, and what is set up', run: (wb) => { const s = wb.status(); return say([`Folder: ${s.root}`, `Agents: ${s.agents.length}, your commands: ${s.commands.length}, conversations: ${s.sessions}, checkpoints: ${s.checkpoints}`, `Tool servers: ${s.mcp.map(m => `${m.name}${m.problem ? ` (${m.problem})` : ''}`).join(', ') || 'none'}`, ...s.warnings].join('\n')); } },
  { name: 'new', what: 'Start a new conversation', run: () => ({ text: 'A new conversation. The last one is kept.', fresh: true }) },
];
BUILTIN_COMMANDS.push({ name: 'clear', what: 'The same as /new', run: BUILTIN_COMMANDS[BUILTIN_COMMANDS.length - 1].run });

/** Run a command that comes with the harness, or a skill by name. Null when there is none called that. */
export async function runBuiltin(wb: Workbench, name: string, c: SlashContext): Promise<SlashAnswer | null> {
  const b = BUILTIN_COMMANDS.find(x => x.name === name);
  if (b) return b.run(wb, c);
  const s = skillFiles(wb.root, c.dataDir).find(x => x.name === name);
  return s ? { prompt: `${skillText(s)}\n\nUse this skill now.${c.args ? ` The request: ${c.args}` : ''}` } : null;
}

/** What can be typed after `/`, for the page and the terminal. */
export function slashList(wb: Workbench, dataDir?: string): Array<{ name: string; what: string; hint?: string; from: string }> {
  const by = new Map<string, { name: string; what: string; hint?: string; from: string }>();
  for (const s of skillFiles(wb.root, dataDir)) by.set(s.name, { name: s.name, what: s.description, from: 'skill' });
  for (const b of BUILTIN_COMMANDS) by.set(b.name, { name: b.name, what: b.what, hint: b.hint, from: 'built in' });
  for (const c of wb.commands()) by.set(c.name, { name: c.name, what: c.description, hint: c.argumentHint, from: 'yours' });
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const MAX_SHELL = 8;
/**
 * !`command` in a command file is replaced by what the command prints. Only what the file itself says is run, before the
 * person's words are put in, so an argument can never become a command, and each one is judged by the bash rules (which
 * ask first unless the owner allowed it).
 */
export async function runTemplateShell(cmd: CommandDef, run: Workbench['runTool'], root: string, agent: string): Promise<CommandDef> {
  const found = [...cmd.template.matchAll(/!`([^`\n]{1,1000})`/g)].slice(0, MAX_SHELL);
  if (!found.length) return cmd;
  let out = '', at = 0;
  for (const m of found) {
    const command = m[1].trim();
    // $1 or $ARGUMENTS inside a command would be the person's words run as a command: refused.
    const r = /\$(?:ARGUMENTS|[1-9])/.test(command) ? { ok: false, value: '', error: 'a command may not contain arguments' }
      : await run<string>({ tool: 'bash', target: command, agent }, async () => { const x = await execLimited('/bin/sh', ['-c', command], { cwd: root, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' }, timeoutMs: 60_000 }); return `${x.stdout}${x.stderr}`.trim().slice(0, 16_000) || `(exit ${x.code})`; });
    // A `$1` in what a command printed is not an argument either.
    out += cmd.template.slice(at, m.index) + (r.ok ? String(r.value).replace(/\$(?=ARGUMENTS|[1-9])/g, '$\u200b') : `(not run: ${r.error})`);
    at = m.index! + m[0].length;
  }
  return { ...cmd, template: out + cmd.template.slice(at) };
}

const MAX_MENTIONS = 6, MAX_MENTION_BYTES = 32 * 1024;
/** The files, folders and agents a message names with `@`, as text to go with it. Empty when it names none. */
export async function mentions(prompt: string, wb: Workbench, run: Workbench['runTool'], agent: string): Promise<{ text: string; files: string[] }> {
  const parts: string[] = [], files: string[] = [], seen = new Set<string>();
  const agents = new Map(wb.agents().map(a => [a.name, a]));
  for (const m of prompt.matchAll(/(?:^|[\s(])@([^\s@,;:!?()'"`]+)/g)) {
    if (seen.size >= MAX_MENTIONS) break;
    const raw = m[1].replace(/\.+$/, '');
    if (!raw || seen.has(raw)) continue;
    const abs = confine(wb.root, raw);
    let st = null; try { st = abs ? statSync(abs) : null; } catch { /* not a file */ }
    if (!st || !abs) {
      if (agents.has(raw.toLowerCase())) { seen.add(raw); parts.push(`The person asks for the agent "${raw.toLowerCase()}": hand the part it is for to it with the agent tool (type "${raw.toLowerCase()}").`); }
      continue;
    }
    seen.add(raw);
    const r = await run<string>({ tool: 'read', target: raw, agent }, () => {
      if (st!.isDirectory()) return `Folder ${raw}:\n${readdirSync(abs, { withFileTypes: true }).slice(0, 200).map(e => `${e.name}${e.isDirectory() ? '/' : ''}`).join('\n')}`;
      const buf = readFileSync(abs);
      if (buf.subarray(0, 8000).includes(0)) return `File ${raw} is not text (${buf.length} bytes).`;
      return `File ${raw}:\n\`\`\`\n${buf.subarray(0, MAX_MENTION_BYTES).toString('utf8')}\n\`\`\`${buf.length > MAX_MENTION_BYTES ? `\n(The first ${MAX_MENTION_BYTES} of ${buf.length} bytes; read_file reads the rest.)` : ''}`;
    });
    parts.push(r.ok ? String(r.value) : `File ${raw} was not read: ${r.error}`);
    if (r.ok) files.push(raw);
  }
  return { text: parts.join('\n\n'), files };
}
