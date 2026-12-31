/**
 * Skills as folders: a SKILL.md with a name, one line on when to use it, and the instructions, with any files it needs
 * beside it. The same folders other coding agents read, so skills already on this computer work here too.
 *
 *   project   .neuroclaw/skills/<name>/SKILL.md   (also .claude/skills, .agents/skills, .opencode/skills)
 *   person    <data>/workbench/skills/<name>/SKILL.md   (also ~/.claude/skills, ~/.agents/skills, ~/.config/opencode/skills)
 *
 * The model sees only each skill's name and line, in the `skill` tool; it reads the whole text when a job calls for it.
 * A person starts one with /<name>. A skill is only text: whatever it makes the agent do is judged like any other step,
 * and a project's skill is marked as the project's, so it never reads as the owner's own words.
 *
 * Not the same as the prompting skills and net skills the AI learns itself (self-learn.ts).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { reportPart } from '../../plugin_manager/observe.js';
import { guarded, type AgentTool } from './agent-tools.js';
import { partNote } from './part-notes.js';
import { workbenchRoot } from './paths.js';
import { parseFrontmatter, SAFE_NAME } from './text-utils.js';

export interface SkillFile { name: string; description: string; source: 'project' | 'user'; dir: string; file: string }

const MAX_BYTES = 64 * 1024, MAX_SKILLS = 200;
const PROJECT_DIRS = ['.opencode/skills', '.agents/skills', '.claude/skills', '.neuroclaw/skills'];
const USER_DIRS = ['.config/opencode/skills', '.agents/skills', '.claude/skills'];

function loadFrom(dir: string, source: SkillFile['source'], into: Map<string, SkillFile>): void {
  let names: string[] = [];
  try { names = readdirSync(dir).sort(); } catch { return; }
  for (const n of names) {
    const file = path.join(dir, n, 'SKILL.md');
    try {
      const st = statSync(file);
      if (!st.isFile() || st.size > MAX_BYTES) continue;
      const { data, body } = parseFrontmatter(readFileSync(file, 'utf8'));
      const name = String(data.name ?? n).trim().toLowerCase();
      if (!SAFE_NAME.test(name) || !body.trim()) continue;
      if (!into.has(name) && into.size >= MAX_SKILLS) continue;
      into.set(name, { name, description: String(data.description ?? body.trim().split('\n')[0].replace(/^#+\s*/, '')).replace(/\s+/g, ' ').slice(0, 300), source, dir: path.dirname(file), file });
    } catch { /* not a skill folder */ }
  }
}

/** Every skill, the project's own winning over a person's of the same name. */
export function skillFiles(root: string, dataDir?: string, home: string = homedir()): SkillFile[] {
  const by = new Map<string, SkillFile>();
  for (const d of USER_DIRS) loadFrom(path.join(home, d), 'user', by);
  loadFrom(path.join(workbenchRoot(dataDir), 'skills'), 'user', by);
  for (const d of PROJECT_DIRS) loadFrom(path.join(root, d), 'project', by);
  return [...by.values()];
}

/** The whole skill as the agent reads it: its text, what was learned about it, and the files beside it. */
export function skillText(s: SkillFile): string {
  const { body } = parseFrontmatter(readFileSync(s.file, 'utf8'));
  let beside: string[] = [];
  try { beside = readdirSync(s.dir).filter(f => f !== 'SKILL.md').sort().slice(0, 40); } catch { /* none */ }
  const note = partNote('skill', s.name);
  return [
    `Skill "${s.name}" (${s.source === 'project' ? 'from this project' : 'the owner\'s'}):`, body.trim(),
    note ? `Learned from using it: ${note}` : '',
    beside.length ? `Files beside it, in ${s.dir}: ${beside.join(', ')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** The `skill` tool, or nothing when there is no skill on this computer. */
export function skillFileTools(list: () => SkillFile[]): AgentTool[] {
  const now = list();
  if (!now.length) return [];
  return [{
    name: 'skill', permission: 'skill',
    description: `Read the instructions of a skill before doing a job it covers. The skills: ${now.slice(0, 40).map(s => `${s.name} (${s.description.slice(0, 120)})`).join('; ')}.`.slice(0, 4000),
    parameters: { type: 'object', required: ['name'], properties: { name: { type: 'string', description: 'The skill\'s name' } } },
    async run(a, ctx) {
      const name = String(a.name ?? '').trim().toLowerCase();
      const s = list().find(x => x.name === name);
      if (!s) return `[not done] No skill "${name}". The skills: ${list().map(x => x.name).join(', ')}.`;
      const t0 = Date.now();
      return guarded(ctx, { tool: 'skill', target: name }, () => { const t = skillText(s); reportPart({ kind: 'skill', id: name, ok: true, ms: Date.now() - t0 }); return t; });
    },
  }];
}
