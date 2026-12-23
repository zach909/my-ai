/**
 * What the open model is told about itself: which plugins this app really has
 * switched on, how they run, and what it must not claim.
 *
 * Without it Kimi only heard "You are NeuroClaw, a personal AI", so asked
 * whether it has plugins it could only guess (Zach, Dec 23: "it just doesn't
 * seem to recognize that it has like stuff"). The runner's brain step
 * (interface/runner-plugins.ts) makes this from the live plugin list on every
 * turn, so a plugin switched off is not claimed.
 *
 * It goes in the instructions, whose state Kimi keeps between chats
 * (kimi-model.ts openings), so it is read once and not for every message. The
 * list is sorted for that reason: the same plugins always give the same text.
 *
 * NEUROCLAW_SELF_KNOWLEDGE=off leaves it out.
 */

export function selfKnowledgeOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return !/^(0|off|false|no)$/i.test((env.NEUROCLAW_SELF_KNOWLEDGE ?? "").trim());
}

/** Longest plugin list told, in characters; the rest are counted. */
const MAX_NAMES = 900;

export interface SelfFacts {
  /** The plugins switched on now, by name. */
  plugins: string[];
  /** The model calls plugins itself (the agent tool harness), instead of the app running them before it. */
  callsTools: boolean;
}

/** The instructions' part about what this AI has. "" when switched off. */
export function selfKnowledge(f: SelfFacts, env: NodeJS.ProcessEnv = process.env): string {
  if (!selfKnowledgeOn(env)) return "";
  const names = [...new Set(f.plugins.map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (!names.length) return "You have no plugins switched on right now.";
  const told: string[] = [];
  for (const n of names) {
    if (told.join(", ").length + n.length > MAX_NAMES) break;
    told.push(n);
  }
  const more = names.length - told.length;
  return [
    `You have ${names.length} plugins switched on: ${told.join(", ")}${more ? ` and ${more} more` : ""}.`,
    f.callsTools
      ? "You run a plugin by calling the tool use_plugin. Only say a plugin did something when its result came back to you."
      : "The app runs a plugin by itself when a message clearly asks for it, before the message reaches you. So no plugin ran for the message you are reading: never say that you used one or did something on the computer. When someone wants what a plugin does, say you have it and tell them to ask for it in one short, direct sentence.",
    "Your translator, between the app's bytes and your words, is part of you: it is not a plugin, it cannot be removed, and plugins do not attach to it.",
  ].join(" ");
}
