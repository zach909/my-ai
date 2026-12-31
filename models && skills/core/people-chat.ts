/**
 * A chat with several people in it (Zach, 2026-12-27; docs/PEOPLE_CHAT.md).
 *
 * The person at the keyboard can write from anybody's side, the AI's included. Sending only adds to the chat; an AI
 * writes when "/go" is typed, and only then. This file holds what both ends agree on: who is in the chat, and how the
 * chat is told to the AI whose turn it is.
 *
 * A chat like this is partly made up: lines "by" Sam or by the AI may have been typed by the owner. So the store keeps
 * it out of everything the AI reads about its owner (ChatHistoryStore.listThreads), and /go answers with the open
 * model alone, which learns and remembers nothing from it.
 */

/** `none`: a person. `own`: an AI of its own. `linked`: the AI of somebody else in the chat (`link`). */
export type PersonAi = "none" | "own" | "linked";

export interface ChatPerson {
  id: string;
  name: string;
  ai: PersonAi;
  /** Whose AI it is, for `linked`: another person's id. */
  link?: string;
}

export interface ChatPeople {
  /** Whether sending only adds to the chat. Off, the chat works the ordinary way and the people are kept. */
  on: boolean;
  /** Whose side the owner is writing from. */
  side: string;
  people: ChatPerson[];
}

/** One line of the chat as the page sends it with /go. */
export interface PeopleLine { id: string; name: string; text: string }

/** The owner, and the AI every chat starts with. */
export const ME = "me";
export const NEUROCLAW = "neuroclaw";
export const MAX_PEOPLE = 12;
export const NAME_MAX = 40;

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const LINES_MAX = 80;
const LINE_CHARS = 8000;

const cleanName = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) : "");

/** The people of a chat rebuilt from checked parts, or null when there are none to keep. */
export function cleanPeople(raw: unknown): ChatPeople | null {
  const r = raw as Partial<ChatPeople> | null;
  if (!r || typeof r !== "object" || !Array.isArray(r.people)) return null;
  const people: ChatPerson[] = [];
  for (const p of r.people.slice(0, MAX_PEOPLE) as Array<Partial<ChatPerson> | null>) {
    const name = cleanName(p?.name);
    if (!p || typeof p.id !== "string" || !ID_RE.test(p.id) || !name || people.some(q => q.id === p.id)) continue;
    const ai: PersonAi = p.id === ME ? "none" : p.ai === "own" || p.ai === "linked" ? p.ai : "none";
    people.push({ id: p.id, name, ai, ...(ai === "linked" && typeof p.link === "string" ? { link: p.link } : {}) });
  }
  if (!people.some(p => p.id === ME)) return null;
  // An AI whose person has left the chat, or that points at itself, is an AI of its own.
  for (const p of people) if (p.ai === "linked" && (p.link === p.id || !people.some(q => q.id === p.link))) { p.ai = "own"; delete p.link; }
  return { on: r.on === true, side: people.some(p => p.id === r.side) ? r.side as string : ME, people };
}

/** The lines of a /go request, checked. Empty ones are dropped. */
export function cleanLines(raw: unknown): PeopleLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-LINES_MAX).flatMap((l: Partial<PeopleLine> | null) =>
    l && typeof l.id === "string" && typeof l.text === "string" && l.text.trim()
      ? [{ id: l.id, name: cleanName(l.name) || "Someone", text: l.text.slice(0, LINE_CHARS) }] : []);
}

/** The name the AI reads for somebody. The page calls the owner "You", which to the AI would mean itself. */
export const spokenName = (p: { id: string; name: string }): string => (p.id === ME && p.name === "You" ? "User" : p.name);

/**
 * The chat as one AI in it hears it: what it wrote itself is its own turns, everything else comes in with the
 * writer's name in front. Always ends on the others' turn, so there is something to answer.
 */
export function goTurns(state: ChatPeople, as: ChatPerson, lines: PeopleLine[]): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const who = (id: string) => state.people.find(p => p.id === id);
  const about = (p: ChatPerson): string => {
    const owner = p.ai === "linked" ? who(p.link ?? "") : undefined;
    return `${spokenName(p)} (${p.ai === "none" ? "a person" : owner ? `${spokenName(owner)}'s AI` : "an AI"})`;
  };
  const owner = as.ai === "linked" ? who(as.link ?? "") : undefined;
  const me = spokenName(as);
  const others = state.people.filter(p => p.id !== as.id);
  const system = [
    `You are ${me}, ${owner ? `${spokenName(owner)}'s own AI. You help ${spokenName(owner)} and take ${spokenName(owner)}'s side` : "an AI in this chat with your own point of view"}.`,
    `This is a group chat. The others in it: ${others.map(about).join(", ") || "nobody yet"}.`,
    `Every line from somebody else starts with their name. Answer as ${me} only: one message, plain text, without your name in front. Never write what somebody else says.`,
    "Be direct and honest; if you do not know something, say so instead of guessing.",
  ].join("\n");

  const turns: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const l of lines) {
    const mine = l.id === as.id;
    const p = who(l.id);
    const role = mine ? "assistant" as const : "user" as const;
    const content = mine ? l.text : `${spokenName(p ?? l)}: ${l.text}`;
    const last = turns[turns.length - 1];
    if (last?.role === role) last.content += `\n${content}`; else turns.push({ role, content });
  }
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(The chat starts.)" });
  if (!turns.length) turns.push({ role: "user", content: "(The chat is still empty. Write the first message.)" });
  else if (turns[turns.length - 1].role === "assistant") turns.push({ role: "user", content: "(Nobody has written since. Write your next message.)" });
  return [{ role: "system", content: system }, ...turns];
}

/** The AI's message without its own name in front, which models like to add in a group chat. */
export function goReply(text: string, as: ChatPerson): string {
  const name = spokenName(as).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.trim().replace(new RegExp(`^(\\*\\*)?${name}(\\*\\*)?\\s*:(\\*\\*)?\\s*`, "i"), "").trim();
}
