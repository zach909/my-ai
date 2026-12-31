/**
 * The search database: what this computer already knows, found by search instead of written by the AI.
 *
 * Owner, 2026-12-25: "Add search database for speed on low Neurons". With the Neurons dial set below LOW_NEURONS a chat
 * message is looked up here first (loop plugin `runner.search-database`). Found: the reply is there in milliseconds and
 * the AI does not run. Not found, or not sure: nothing changes and the AI answers as always.
 *
 * It fills itself from three places and has nothing of its own to edit; change the page, note or chat and it follows:
 *   wiki   the wiki's pages, cut at their headings
 *   note   the person's own topic notes (memory-folders.ts)
 *   chat   questions that opened an earlier chat, with the reply they got
 *
 * A wrong instant answer is worse than a slow right one, so `answer()` prefers to say nothing:
 *   - only a message that asks to look something up, short, and that makes sense by itself;
 *   - every word that carries meaning must be in the one passage, and at least half of them (rarer words count more) in
 *     its title or heading. One word the database never saw means no answer;
 *   - words asked side by side ("balanced budget") must stand side by side in the passage;
 *   - "how many" and "when" need a number in the passage, "why" needs a reason;
 *   - an earlier reply is given again only to the same question, never when a tool made it, it was rated down, or the
 *     question is about something that changes ("today", "latest", "my ...");
 *   - asked again in the same chat, the AI answers: that is how the person says the found answer was not good enough.
 *
 * Every reply says where it came from. Hidden and locked chats are never read, and a deleted one is gone from the next
 * search: files are checked on every search and only changed ones are read again. One index per person, in memory only,
 * so no second copy of anyone's chats is written. No packages, no embeddings: words, counted (BM25).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatHistoryStore, type ChatThread } from './chat-history-store.js';
import { NEURONS_DEFAULT, parseNeurons } from './neurons.js';
import { cleanAppLines } from './open-model/open-brain.js';
import { storeRoot } from './store.js';
import { dataDir, who } from './user-context.js';

/** The dial must be below this. A dial nobody touched sits on the default and does not count as low. */
export const LOW_NEURONS = NEURONS_DEFAULT;
export const MAX_QUESTION_CHARS = 200;
export const MAX_ANSWER_CHARS = 900;
/** Starts the last line of every reply made here. A reply that has it is never learned from again. */
export const FOUND_MARK = 'Found by search, not written by the AI';

export type FoundIn = 'wiki' | 'note' | 'chat';
export interface Found {
  from: FoundIn;
  /** The page, the note's path, or the earlier question. */
  title: string;
  heading: string;
  text: string;
}

export const searchDatabaseApplies = (neurons: unknown): boolean => {
  const n = parseNeurons(neurons);
  return n !== null && n < LOW_NEURONS;
};

// ── Words ────────────────────────────────────────────────────────────────────

/** Lower case, no accents, no punctuation, single spaces. Letters and digits of every language stay. */
const plain = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "neurons" and "neuron", "pruning" and "prune" are the same word here. */
function stem(w: string): string {
  if (w.length < 4 || /\p{N}/u.test(w)) return w;
  let s = w.replace(/ies$/, 'y').replace(/(ss|sh|ch|x)es$/, '$1').replace(/([^su])s$/, '$1');
  if (s.length > 5) s = s.replace(/(ing|ed)$/, '');
  s = s.replace(/([bdgklmnprt])\1$/, '$1');
  return s.length > 3 ? s.replace(/e$/, '') : s;
}
const terms = (s: string): string[] => plain(s).split(' ').filter(Boolean).map(stem);

const set = (s: string): Set<string> => new Set(s.split(' '));
/** Words that shape a question without saying what it is about. */
const FRAME = set('what whats who whos where wheres when why how hows which is are was were does do did can could would a an the of in on at to for from with and or by as about tell me explain describe define mean means meaning work works working be there has have please hey ok so exactly actually');
/** Words that point at something said before: the message does not stand by itself. */
const POINTS_BACK = set('it its this that these those they them their he she him her his one ones above previous earlier same other else more another again also instead then');
/** About the AI itself or the conversation: for the AI to answer. */
const ABOUT_AI = set('you your yours yourself we us our');
const MINE = set('my mine i im ive');
/** What changes from day to day: an old reply may be wrong by now. */
const CHANGES = set('now today tonight tomorrow yesterday latest current currently recent recently news weather forecast price prices time date day week month year new next last open running left random status');
const GREETING = /^(hi|hello|hey|hiya|yo|good (morning|afternoon|evening))( there)?$/;
const LOOKUP = /^((ok|hey|hi|so|please) )*(whats?|whos?|wheres?|when|why|hows?|which|explain|describe|define|tell me about|tell me (what|who|where|when|why|how)|(can|could) you (explain|describe|define|tell me))\b/;

interface Question { text: string; key: string; words: string[]; /** Words asked side by side ("dream guard"). */ phrases: string[]; mine: boolean; greeting: boolean }

/** What a message asks to look up, or null when it is not that kind of message. */
function readQuestion(message: string): Question | null {
  if (message.length > MAX_QUESTION_CHARS || message.trim().includes('\n')) return null;
  const text = plain(message).replace(/^((ok|hey|so|please) )+(?=\w)/, '').replace(/ please$/, '');
  if (!text) return null;
  if (GREETING.test(text)) return { text, key: text, words: [], phrases: [], mine: false, greeting: true };
  if (!LOOKUP.test(text)) return null;
  const asked = text.replace(/^(can|could) you /, '').replace(/^tell me (?=(what|who|where|when|why|how)\b)/, '');
  const all = asked.split(' ');
  if (all.some(w => POINTS_BACK.has(w) || ABOUT_AI.has(w))) return null;
  const says = (w: string): boolean => !FRAME.has(w) && !MINE.has(w);
  const words = [...new Set(all.filter(says).map(stem))];
  const phrases = all.map(w => says(w) ? stem(w) : '|').join(' ').split('|').map(p => p.trim()).filter(p => p.includes(' '));
  return words.length ? { text: asked, key: asked.replace(/^whats /, 'what is '), words, phrases, mine: all.some(w => MINE.has(w)), greeting: false } : null;
}

// ── The index ────────────────────────────────────────────────────────────────

interface Passage { from: 'wiki' | 'note'; title: string; heading: string; text: string; tf: Map<string, number>; name: Set<string>; /** Every word in order, for phrases. */ run: string; length: number; first: boolean }
interface Reply { question: string; text: string; at: number }
/** One file's part of the index. */
interface Entry { stamp: string; passages: Passage[]; replies: Map<string, Reply> }

/** A markdown page as passages: one per heading, with the text under it. */
export function passagesOf(from: 'wiki' | 'note', title: string, markdown: string): Passage[] {
  const out: Passage[] = [];
  let heading = ''; let lines: string[] = []; let code = false;
  const flush = (): void => {
    const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    lines = [];
    if (plain(text).length < (from === 'wiki' ? 40 : 3) || /^sources?$/i.test(heading)) return;
    const tf = new Map<string, number>();
    const body = terms(text);
    for (const t of body) tf.set(t, (tf.get(t) ?? 0) + 1);
    const name = new Set(terms(`${title} ${heading}`));
    for (const t of name) tf.set(t, (tf.get(t) ?? 0) + 3);
    out.push({ from, title, heading, text, tf, name, run: ` ${terms(title).join(' ')} | ${terms(heading).join(' ')} | ${body.join(' ')} `, length: body.length, first: out.length === 0 });
  };
  for (const line of markdown.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    if (/^\s*```/.test(line)) code = !code;
    const h = code ? null : /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (!h) { lines.push(line); continue; }
    flush();
    heading = h[1].length === 1 ? '' : h[2].replace(/[*_`]/g, '');
  }
  flush();
  return out;
}

/** Replies that are not an answer to give again. */
const NOT_AN_ANSWER = /^(\[plugin\]|error\b|i ran out of time|\(no reply\)|i could not|i couldn't|sorry\b)/i;

/** The question that opened a chat and the reply it got, when that reply can be given again. */
function replyOf(t: ChatThread): [string, Reply] | null {
  const [asked, reply] = t.messages;
  if (asked?.role !== 'user' || reply?.role !== 'assistant') return null;
  const q = readQuestion(asked.content);
  if (!q || q.mine || q.text.split(' ').some(w => CHANGES.has(w))) return null;
  const meta = (reply.meta ?? {}) as { reactions?: unknown; details?: { toolCalls?: unknown; madeBy?: { writer?: unknown } } };
  if (Array.isArray(meta.reactions) && meta.reactions.includes('👎')) return null;
  if (Array.isArray(meta.details?.toolCalls) && meta.details.toolCalls.length) return null;
  const writer = meta.details?.madeBy?.writer;
  if (writer !== undefined && writer !== 'open-model') return null;
  const text = cleanAppLines(reply.content);
  if (!text || text.length > 4000 || text.includes(FOUND_MARK) || NOT_AN_ANSWER.test(text)) return null;
  // Asked again right after: that reply was not what the person wanted.
  if (t.messages.slice(2).some(m => m.role === 'user' && readQuestion(m.content)?.key === q.key)) return null;
  return [q.key, { question: asked.content.trim(), text, at: reply.timestamp }];
}

/** Where the index reads. Tests give their own. */
export interface SearchSources {
  /** Folders of wiki pages; the first that has a page wins. */
  wiki(): string[];
  notes(): string | null;
  chats(): ChatHistoryStore | null;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The wiki that came with the app: beside the folder it runs in, else beside the code (an installed app runs elsewhere). */
function shippedWiki(): string | null {
  return [path.resolve(process.cwd(), 'wiki'), path.resolve(HERE, '..', '..', 'wiki'), path.resolve(HERE, '..', '..', '..', 'wiki')]
    .find(d => existsSync(path.join(d, 'Home.md'))) ?? null;
}
const ownSources = (): SearchSources => ({
  wiki: () => [shippedWiki(), path.join(storeRoot(), 'wiki')].filter((d): d is string => d !== null),
  notes: () => path.join(dataDir(), 'memory-topics'),
  chats: () => {
    const w = who();
    // The same two places the server keeps them (web-server.ts chatHistory).
    return w.kind === 'user' && w.role !== 'admin' ? new ChatHistoryStore(path.join(dataDir(), 'chat-history')) : new ChatHistoryStore();
  },
});

/** Every .md file under a folder, links and dot files left out. */
function markdownFiles(dir: string, prefix = '', depth = 0): Array<{ name: string; file: string; stamp: string }> {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap(e => {
    if (e.name.startsWith('.') || e.name.startsWith('_')) return [];
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return depth < 6 ? markdownFiles(file, `${prefix}${e.name}/`, depth + 1) : [];
    if (!e.isFile() || !e.name.endsWith('.md')) return [];
    try { const s = statSync(file); return [{ name: prefix + e.name.slice(0, -3), file, stamp: `${s.mtimeMs}:${s.size}` }]; } catch { return []; }
  });
}

export class SearchDatabase {
  private readonly entries = new Map<string, Entry>();
  /** Word -> the passages that have it. */
  private readonly postings = new Map<string, Set<Passage>>();
  private passages = 0;
  private words = 0;

  constructor(private readonly sources: SearchSources = ownSources()) {}

  private drop(key: string): void {
    const e = this.entries.get(key);
    if (!e) return;
    for (const p of e.passages) {
      this.passages--; this.words -= p.length;
      for (const t of p.tf.keys()) { const s = this.postings.get(t); s?.delete(p); if (!s?.size) this.postings.delete(t); }
    }
    this.entries.delete(key);
  }

  private put(key: string, e: Entry): void {
    this.drop(key);
    for (const p of e.passages) {
      this.passages++; this.words += p.length;
      for (const t of p.tf.keys()) { let s = this.postings.get(t); if (!s) this.postings.set(t, s = new Set()); s.add(p); }
    }
    this.entries.set(key, e);
  }

  /** Brings the index in line with the files: reads only what changed, forgets what is gone. */
  refresh(): void {
    const seen = new Set<string>();
    const pages = (from: 'wiki' | 'note', files: ReturnType<typeof markdownFiles>): void => {
      for (const f of files) {
        const key = `${from}:${f.name}`;
        if (seen.has(key)) continue; // a shipped page wins over a published one with its name, as in wiki-store.ts
        seen.add(key);
        if (this.entries.get(key)?.stamp === f.stamp) continue;
        try {
          const raw = readFileSync(f.file, 'utf8');
          const title = (from === 'wiki' ? /^#\s+(.+)$/m.exec(raw)?.[1].replace(/[*_`]/g, '').trim() : undefined) || f.name.replace(/[-_]/g, ' ');
          this.put(key, { stamp: f.stamp, passages: passagesOf(from, title, raw), replies: new Map() });
        } catch { seen.delete(key); }
      }
    };
    for (const dir of this.sources.wiki()) pages('wiki', markdownFiles(dir));
    const notes = this.sources.notes();
    if (notes) pages('note', markdownFiles(notes));
    const store = this.sources.chats();
    for (const f of store?.fileTimes() ?? []) {
      const key = `chat:${f.id}`;
      seen.add(key);
      if (this.entries.get(key)?.stamp === String(f.at)) continue;
      const t = store!.loadThread(f.id);
      const r = t && Array.isArray(t.messages) && t.hidden !== true && t.locked !== true ? replyOf(t) : null;
      this.put(key, { stamp: String(f.at), passages: [], replies: new Map(r ? [r] : []) });
    }
    for (const key of [...this.entries.keys()]) if (!seen.has(key)) this.drop(key);
  }

  size(): { passages: number; replies: number } {
    let replies = 0;
    for (const e of this.entries.values()) replies += e.replies.size;
    return { passages: this.passages, replies };
  }

  /** How much a word says: rare words say more. */
  private weight(t: string): number {
    const n = this.postings.get(t)?.size ?? 0;
    return Math.log(1 + (this.passages - n + 0.5) / (n + 0.5));
  }

  private bestPassage(q: Question): Passage | null {
    const lists = q.words.map(t => this.postings.get(t));
    if (lists.some(l => !l)) return null;
    const [first, ...rest] = (lists as Array<Set<Passage>>).sort((a, b) => a.size - b.size);
    const total = q.words.reduce((n, t) => n + this.weight(t), 0);
    const mean = this.words / Math.max(1, this.passages);
    const number = /^(how (many|much|long|big|fast|old)|when)\b/.test(q.text);
    const reason = /^why\b/.test(q.text);
    let best: Passage | null = null; let top = 0;
    for (const p of first) {
      if (!rest.every(l => l.has(p))) continue;
      if (q.mine && p.from !== 'note') continue;
      if (number && !/\d/.test(p.text)) continue;
      if (reason && !/\b(because|so that|reason|since|why|otherwise|therefore)\b/i.test(p.text)) continue;
      if (!q.phrases.every(w => p.run.includes(` ${w} `))) continue;
      const named = q.words.reduce((n, t) => n + (p.name.has(t) ? this.weight(t) : 0), 0) / total;
      if (named < 0.5) continue;
      let score = 0;
      for (const t of q.words) { const tf = p.tf.get(t)!; score += this.weight(t) * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * p.length / mean)); }
      // The passage whose name is closest to the question, and a page's opening over its details.
      score *= 1 + named + q.words.filter(t => p.name.has(t)).length / p.name.size + (p.first ? 0.3 : 0);
      if (score > top) { top = score; best = p; }
    }
    return best;
  }

  /**
   * The answer, or null to let the AI answer. `turns`: what was said in this chat before the message, as "role: text".
   */
  answer(message: string, turns: string[] = []): Found | null {
    const q = readQuestion(message);
    if (!q) return null;
    const said = turns.filter(t => t.startsWith('user: ')).map(t => readQuestion(t.slice(6))?.key);
    if (said.includes(q.key)) return null;
    this.refresh();
    if (!q.mine && (q.greeting || turns.length === 0)) {
      let last: Reply | null = null;
      for (const e of this.entries.values()) { const r = e.replies.get(q.key); if (r && (!last || r.at > last.at)) last = r; }
      if (last) return { from: 'chat', title: last.question, heading: '', text: last.text };
    }
    if (q.greeting) return null;
    const p = this.bestPassage(q);
    return p && { from: p.from, title: p.title, heading: p.heading, text: shorten(p.text) };
  }
}

/** The start of a passage, cut where a paragraph, a list line or a sentence ends. */
function shorten(text: string): string {
  if (text.length <= MAX_ANSWER_CHARS) return text;
  const cut = text.slice(0, MAX_ANSWER_CHARS);
  const at = [cut.lastIndexOf('\n\n'), cut.lastIndexOf('\n'), cut.search(/[.!?](?=[^.!?]*$)/) + 1].find(n => n > MAX_ANSWER_CHARS / 3) ?? cut.lastIndexOf(' ');
  const out = cut.slice(0, at).trimEnd();
  return (out.match(/^\s*```/gm)?.length ?? 0) % 2 ? `${out}\n\`\`\`` : out;
}

/** The reply as the chat shows it: the answer, and where it came from. */
export function foundReply(f: Found): string {
  const where = f.from === 'chat' ? 'the reply you got when you asked this before'
    : `${f.from === 'wiki' ? 'the wiki page' : 'your note'} "${f.title}"${f.heading ? `, "${f.heading}"` : ''}`;
  // Links between pages go nowhere in the chat: their words stay.
  const text = f.text.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/!?\[([^\]]+)\]\((?!https?:)[^)]*\)/g, '$1');
  return `${text}\n\n${FOUND_MARK}: ${where}. Ask again and the AI answers.`;
}

const shared = new Map<string, SearchDatabase>();
/** The database of whoever this turn is for. Not logged in: none (dataDir() throws). */
export function sharedSearchDatabase(): SearchDatabase {
  const key = dataDir();
  let db = shared.get(key);
  if (!db) shared.set(key, db = new SearchDatabase());
  return db;
}
