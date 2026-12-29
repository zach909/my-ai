/**
 * The popup database: questions and answers the person writes themselves, answered at once with no AI.
 *
 * Owner, 2026-12-23: "database is only for popup and low Neurons and database is editable". So it is read in two places
 * and nowhere else (`databaseApplies`): a message typed in the Ctrl+Alt+Space popup, and a chat message sent with the
 * Neurons dial below the entry `lowNeurons` (default 50, the middle of the dial, which counts as "not low"). With the
 * dial at 50 or more, or never touched, the chat never sees it.
 *
 * `answer()` is strict on purpose: an entry answers only when the message says the same thing as one of its questions,
 * give or take small words, punctuation and one-letter typos in long words. "Close the garage" never gets the answer of
 * "open the garage". `search()` is loose: it fills the popup's list, where the person picks.
 *
 * One JSON file per person (`popup-database.json` in their data folder), written atomically. Node built-ins only.
 */
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { writeJsonAtomic } from './atomic-write.js';
import { dataFile } from './user-context.js';
import { NEURONS_DEFAULT, parseNeurons } from './neurons.js';

export interface PopupEntry {
  id: string;
  /** The ways of asking it, one or more. */
  asks: string[];
  answer: string;
  updatedAt: number;
}
interface Data { version: 1; lowNeurons: number; entries: PopupEntry[] }

export class PopupDatabaseError extends Error {}

export const MAX_ENTRIES = 1000;
export const MAX_ASKS = 10;
export const MAX_ASK_CHARS = 200;
export const MAX_ANSWER_CHARS = 4000;

/** Lower case, no accents, no punctuation, single spaces. Letters and digits of every language stay. */
export const plain = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Words that do not change what is asked. Question words, "not" and the like are NOT here. */
const SMALL = new Set(['a', 'an', 'the', 'is', 'are', 'whats', 'what', 's', 'please', 'hey', 'hi', 'my', 'me', 'tell', 'of', 'to', 'can', 'you', 'ai', 'agent', 'assistant']);
const contentWords = (s: string): string[] => [...new Set(plain(s).split(' ').filter(w => w && !SMALL.has(w)))];

/** Same word, or one letter apart when both are at least 6 letters long and hold no digit. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || /\p{N}/u.test(a + b)) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const rest = (x: string, n: number) => x.slice(i + n);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1);
}

function sameQuestion(a: string, b: string): boolean {
  if (!plain(a) || !plain(b)) return false;
  if (plain(a) === plain(b)) return true;
  const x = contentWords(a); const y = contentWords(b);
  return x.length > 0 && x.length === y.length && x.every(w => y.some(v => sameWord(w, v))) && y.every(w => x.some(v => sameWord(w, v)));
}

/** How well an entry fits what is being typed, 0 for not at all: every typed word must start a word of the entry. */
export function fit(typed: string, text: string): number {
  const q = plain(typed); const t = plain(text);
  if (!q || !t) return 0;
  if (t === q) return 4;
  if (t.startsWith(q)) return 3;
  const words = t.split(' ');
  if (!q.split(' ').every(w => words.some(v => v.startsWith(w)))) return 0;
  return words.some(v => v.startsWith(q)) ? 2 : 1;
}

export class PopupDatabase {
  constructor(private readonly file: () => string = () => dataFile('popup-database.json')) {}

  private read(): Data {
    const file = this.file();
    if (!existsSync(file)) return { version: 1, lowNeurons: NEURONS_DEFAULT, entries: [] };
    let raw: Partial<Data>;
    try {
      raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Data>;
      if (!raw || !Array.isArray(raw.entries)) throw new Error('no entries');
    } catch {
      // Hand-edited into something unreadable: keep it beside the new one rather than write over it.
      try { renameSync(file, `${file}.unreadable-${Date.now()}`); } catch { /* left where it is */ }
      return { version: 1, lowNeurons: NEURONS_DEFAULT, entries: [] };
    }
    return {
      version: 1,
      lowNeurons: parseNeurons(raw.lowNeurons) ?? NEURONS_DEFAULT,
      entries: raw.entries!.filter(e => e && typeof e.id === 'string' && typeof e.answer === 'string' && Array.isArray(e.asks))
        .map(e => ({ ...e, asks: e.asks.filter(a => typeof a === 'string') })).filter(e => e.asks.length > 0),
    };
  }

  private write(d: Data): void { writeJsonAtomic(this.file(), d); }

  list(): PopupEntry[] { return this.read().entries; }
  get(id: string): PopupEntry | null { return this.read().entries.find(e => e.id === id) ?? null; }
  /** The dial must be below this for the chat to use the database. */
  lowNeurons(): number { return this.read().lowNeurons; }

  setLowNeurons(value: unknown): number {
    const n = parseNeurons(value);
    if (n === null) throw new PopupDatabaseError('Low Neurons must be a number from 0 to 100.');
    this.write({ ...this.read(), lowNeurons: n });
    return n;
  }

  /** Adds an entry, or changes the one with `id`. */
  save(input: { id?: unknown; asks?: unknown; answer?: unknown }): PopupEntry {
    const asks = [...new Set((Array.isArray(input.asks) ? input.asks : [input.asks])
      .filter((a): a is string => typeof a === 'string').map(a => a.trim()).filter(a => plain(a)))];
    const answer = typeof input.answer === 'string' ? input.answer.trim() : '';
    if (!asks.length) throw new PopupDatabaseError('Write at least one question.');
    if (asks.length > MAX_ASKS) throw new PopupDatabaseError(`At most ${MAX_ASKS} ways of asking.`);
    if (asks.some(a => a.length > MAX_ASK_CHARS)) throw new PopupDatabaseError(`A question can be ${MAX_ASK_CHARS} characters at most.`);
    if (!answer) throw new PopupDatabaseError('Write an answer.');
    if (answer.length > MAX_ANSWER_CHARS) throw new PopupDatabaseError(`An answer can be ${MAX_ANSWER_CHARS} characters at most.`);
    const d = this.read();
    const id = typeof input.id === 'string' && input.id ? input.id : null;
    const at = id ? d.entries.findIndex(e => e.id === id) : -1;
    if (id && at < 0) throw new PopupDatabaseError('That entry is gone.');
    const twin = d.entries.find(e => e.id !== id && e.asks.some(a => asks.some(b => sameQuestion(a, b))));
    if (twin) throw new PopupDatabaseError(`Another entry already answers "${twin.asks[0]}". Change that one.`);
    if (at < 0 && d.entries.length >= MAX_ENTRIES) throw new PopupDatabaseError(`The database is full (${MAX_ENTRIES} entries).`);
    const entry: PopupEntry = { id: id ?? randomBytes(6).toString('hex'), asks, answer, updatedAt: Date.now() };
    if (at < 0) d.entries.push(entry); else d.entries[at] = entry;
    this.write(d);
    return entry;
  }

  remove(id: string): boolean {
    const d = this.read();
    const entries = d.entries.filter(e => e.id !== id);
    if (entries.length === d.entries.length) return false;
    this.write({ ...d, entries });
    return true;
  }

  /** The entry that answers this message, or null. */
  answer(message: string): PopupEntry | null {
    if (message.length > MAX_ASK_CHARS * 2) return null;
    return this.read().entries.find(e => e.asks.some(a => sameQuestion(a, message))) ?? null;
  }

  /** Entries for the popup's list, best first. */
  search(typed: string, limit = 5): PopupEntry[] {
    return this.read().entries
      .map(e => ({ e, score: Math.max(...e.asks.map(a => fit(typed, a))) }))
      .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(x => x.e);
  }
}

let shared: PopupDatabase | null = null;
export const sharedPopupDatabase = (): PopupDatabase => (shared ??= new PopupDatabase());

/** Whether the database may answer a turn: from the popup, or with the Neurons dial set low. */
export function databaseApplies(turn: { popup?: boolean; neurons?: unknown }, low: number): boolean {
  if (turn.popup === true) return true;
  const level = parseNeurons(turn.neurons);
  return level !== null && level < low;
}
