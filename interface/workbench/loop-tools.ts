/**
 * `work_in_places`: several command loops in one document (models && skills/core/command-loop.ts), one job each. Every
 * loop has its own seed (run1, run2 ...) and its own cursor; they take turns, one command each, and the file is written
 * once, when all have ended.
 *
 * Offered to Kimi only with NEUROCLAW_COMMAND_LOOPS=on. Without Kimi a message like "In list.txt: delete the milk line; add
 * salt" goes to it straight away, one loop for each job, and NeuroClaw's own network answers in the loops
 * (core/loop-net.ts). Reading and writing the file ask the same permissions as read_file and edit_file, and undo puts the
 * file back. Node built-ins and this repository only.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../../models && skills/core/atomic-write.js';
import { sharedBunCommands } from '../../models && skills/core/bun-commands.js';
import { CommandLoop, CommandLoops, SharedDocument, withSeed, type LoopBrain, type LoopEnd } from '../../models && skills/core/command-loop.js';
import { LoopNet, ownBrain, OWN_NET } from '../../models && skills/core/loop-net.js';
import { codeRoot } from '../platform/app-paths.js';
import { guarded, MAX_READ_BYTES, resolvePath, targetOf, ToolError, type AgentTool, type ToolContext } from './agent-tools.js';

/** Most loops in one document: each step of each reads the document again. */
export const MAX_LOOPS = 6;

const ENDED: Record<LoopEnd, string> = {
  done: 'done', quiet: 'stopped: no command neuron said yes', limit: 'stopped: too many commands', stuck: 'stopped: the same command failed twice', stopped: 'stopped',
};

export function loopTools(brain: () => LoopBrain): AgentTool[] {
  return [{
    name: 'work_in_places', permission: 'edit',
    description: 'Do several small jobs in one text file at once, each in its own place: jobs like "Delete the line about milk" or "Add \\"The end.\\" as the last line". Each job must be clear on its own and touch other lines than the rest.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'The file; a new one is made when it is not there' }, jobs: { type: 'array', items: { type: 'string' }, description: `1 to ${MAX_LOOPS} jobs` } },
      required: ['path', 'jobs'],
    },
    async run(a, ctx) {
      const jobs = (Array.isArray(a.jobs) ? a.jobs : [a.jobs]).filter((j): j is string => typeof j === 'string').map(j => j.trim()).filter(Boolean);
      if (!jobs.length || jobs.length > MAX_LOOPS) return `[not done] Give 1 to ${MAX_LOOPS} jobs.`;
      const abs = resolvePath(ctx.root, a.path), target = targetOf(ctx.root, abs);
      let before: string | null = null;
      const read = await guarded(ctx, { tool: 'read', target }, () => {
        if (!existsSync(abs)) return '';
        if (!statSync(abs).isFile()) throw new ToolError(`${target} is not a file.`);
        if (statSync(abs).size > MAX_READ_BYTES) throw new ToolError(`${target} is too big for this.`);
        before = readFileSync(abs, 'utf8');
        if (before.includes('\0')) throw new ToolError(`${target} is not a text file.`);
        return '';
      });
      if (read.startsWith('[not done]')) return read;
      const doc = new SharedDocument(before ?? ''), loops = new CommandLoops(), answers = brain();
      jobs.forEach((job, i) => loops.add(new CommandLoop({ kind: 'run', n: i + 1 }, job, doc, answers)));
      let at = Date.now();
      await loops.run({
        onStep: (s) => {
          if (s.ran) sharedBunCommands().record({ plugin: 'loop', command: withSeed(s.seed, s.ran), input: s.input, output: s.result, ok: s.ok, ms: Date.now() - at });
          at = Date.now();
        },
      });
      const report = loops.all.map(l => `${l.seed} (${l.job}): ${ENDED[l.end!]}. ${l.did.map(d => `${d.code}${d.ok ? '' : ` not done: ${d.result}`}`).join(', ')}${l.said.length ? `\n  said: ${l.said.join(' ')}` : ''}`).join('\n');
      if (doc.text === new SharedDocument(before ?? '').text) return `${report}\n${target} was not changed.`;
      const wrote = await guarded(ctx, { tool: 'edit', target }, () => {
        if ((existsSync(abs) ? readFileSync(abs, 'utf8') : null) !== before) throw new ToolError(`${target} was changed by someone else meanwhile, so nothing was written.`);
        // A file that did not end in a line break, or had Windows ones, keeps that.
        let text = before !== null && before !== '' && !before.endsWith('\n') ? doc.text.replace(/\n$/, '') : doc.text;
        if (before?.includes('\r\n')) text = text.replace(/\n/g, '\r\n');
        writeFileAtomic(abs, text);
        return `Saved ${target}. It says now:\n${text.length > 4000 ? `${text.slice(0, 4000)}\n...` : text}`;
      });
      return `${report}\n${wrote}`;
    },
  }];
}

/** "In notes/list.txt: delete the milk line; add salt" as the file and its jobs, one on a line or parted by ";". Null for anything else. */
export function fileJobs(message: string): { path: string; jobs: string[] } | null {
  const m = /^\s*in\s+(?:the\s+file\s+)?(?:"([^"\n]+)"|([^\s:"]*\.\w{1,12}))\s*:\s*(\S[\s\S]*)$/i.exec(message);
  if (!m) return null;
  // A ";" inside quotes belongs to the words.
  const jobs = (m[3].match(/(?:"[^"\n]*"|[^;\n])+/g) ?? []).map(j => j.trim()).filter(Boolean);
  return jobs.length ? { path: m[1] ?? m[2], jobs } : null;
}

let own: LoopNet | null | undefined;
/** NeuroClaw's own network for loops, read once. Null when its file is not there. */
function ownNet(): LoopNet | null {
  if (own === undefined) { const f = path.join(codeRoot(), OWN_NET); own = existsSync(f) ? LoopNet.fromText(readFileSync(f, 'utf8')) : null; }
  return own;
}

/** Does the jobs of such a message on NeuroClaw's own network; null when it is not one or the network is not taught. */
export async function ownFileJobs(message: string, ctx: ToolContext): Promise<string | null> {
  const asked = fileJobs(message), net = asked && ownNet();
  return asked && net ? loopTools(() => ownBrain(net))[0].run(asked, ctx) : null;
}
