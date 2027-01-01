/**
 * Studio plugin: the chat's hands on the Studio (models && skills/core/studio.ts): writing, sheets, slides, boards, 3D
 * models, calendars, tasks and forms. The same pieces are in the Studio panel beside the chat and on /studio, and the
 * agent tool harness reaches them as its `studio` tool.
 *
 * It does not ask before it changes something: it only reaches its own folder, and every change can be taken back.
 * Strict, like the other chat plugins: null unless the text is one of these commands.
 */
import type { PluginDefinition } from "../plugin_manager/types.js";
import { BasePlugin } from "../plugin_manager/sdk.js";
import { S, Studio, StudioError, kindOf, skippedNote } from "../models && skills/core/studio.js";

const USAGE =
  "Studio commands:\n" +
  "  studio list\n" +
  "  studio make sheet Budget: Rent, 900\n" +
  "  studio show Budget\n" +
  "  studio add Plan: [ ] Call the bank @sam due 2027-02-01\n" +
  "  studio write Budget: (everything in it, new)\n" +
  "  studio set Budget B1 = 950\n" +
  "  studio delete Budget, studio undo Budget, and studio redo Budget\n" +
  "  studio help model (how to write one)\n" +
  `Kinds: ${Object.keys(S.KINDS).join(", ")}.\n` +
  "Press Studio at the top of the chat to see and edit them.";

const COMMAND = /^studio(?:\s+(list|make|show|add|write|set|delete|undo|redo|help)\b)?/i;
const MAKE = /^(doc|document|sheet|spreadsheet|slides|presentation|board|drawing|3d model|3d|model|calendar|tasks|form)\b\s*/i;

export class StudioPlugin extends BasePlugin {
  constructor(definition: PluginDefinition) {
    super(definition);
  }

  describeCapabilities() {
    return {
      commands: ["studio", "studio list", "studio make", "studio show", "studio add", "studio write", "studio set", "studio delete", "studio undo", "studio redo", "studio help"],
      nouns: ["studio"],
    };
  }

  private read(message: unknown): { verb: string; name: string; body: string } | null {
    const input = (typeof message === "string" ? message : String(message ?? "")).trim(), m = COMMAND.exec(input);
    if (!m) return null;
    if (!m[1]) return input.length === m[0].length ? { verb: "help", name: "", body: "" } : null;
    const verb = m[1].toLowerCase(), rest = input.slice(m[0].length).trim();
    if (verb === "list") return rest ? null : { verb, name: "", body: "" };
    if (verb === "help") return !rest || kindOf(rest) ? { verb, name: rest, body: "" } : null;
    if (verb === "make" && !MAKE.test(rest)) return null;
    if (verb === "set") { const s = /^'?([^!'\n]+?)'?(?:!|\s+)([A-Za-z]{1,2}\d{1,4})\s*=([\s\S]*)$/.exec(rest); return s ? { verb, name: `${s[1]}!${s[2]}`, body: s[3].trim() } : null; }
    const colon = rest.indexOf(":"), name = (colon < 0 ? rest : rest.slice(0, colon)).trim(), takes = verb === "make" || verb === "add" || verb === "write";
    // "studio show was great last night" is a sentence: only something that is there is shown, taken back or deleted.
    if (!name || name.includes("\n") || ((verb === "add" || verb === "write") && colon < 0) || (!takes && colon >= 0)) return null;
    if (!takes && !new Studio().list().some(p => p.name.toLowerCase() === name.toLowerCase()) && name.split(/\s+/).length > 3) return null;
    return { verb, name, body: colon < 0 ? "" : rest.slice(colon + 1).trim() };
  }

  override wouldAct(message: unknown): boolean { return this.read(message) !== null; }

  override async onMessage(message: unknown): Promise<unknown> {
    const cmd = this.read(message);
    if (!cmd) return null;
    try { return this.run(cmd.verb, cmd.name, cmd.body); } catch (e) {
      if (e instanceof StudioError) return e.message;
      throw e;
    }
  }

  private run(verb: string, name: string, body: string): string {
    const store = new Studio();
    switch (verb) {
      case "list": {
        const all = store.list();
        return all.length ? all.map(p => `${p.name} (${S.KINDS[p.kind].name.toLowerCase()})`).join("\n") : "The Studio is empty. Make something like this: studio make sheet Budget: Rent, 900";
      }
      case "make": {
        const word = MAKE.exec(name)?.[1] ?? "", { piece, skipped } = store.fromWords(kindOf(word)!, name.slice(word.length).trim().replace(/^(called|named)\s+/i, ""), body, "chat");
        return `Made ${piece.name} (${S.KINDS[piece.kind].name.toLowerCase()}).${skippedNote(skipped)} It is in the Studio.`;
      }
      case "show": { const p = store.need(name); return store.readOut(p).trim() || `${p.name} is empty.`; }
      case "add": { const { piece, skipped } = store.add(name, body, "chat"); return `Added to ${piece.name}.${skippedNote(skipped)} To take it back: studio undo ${piece.name}`; }
      case "write": { const { piece, skipped } = store.replace(name, body, "chat"); return `Wrote ${piece.name}.${skippedNote(skipped)} To take it back: studio undo ${piece.name}`; }
      case "set": { const at = name.lastIndexOf("!"), { piece, shows } = store.set(name.slice(0, at), name.slice(at + 1), body, "chat"); return `${piece.name}!${name.slice(at + 1).toUpperCase()} is ${shows || "empty"}.`; }
      case "delete": { const p = store.need(name); store.remove(p.id); return `Deleted ${p.name}. The Studio panel can bring it back.`; }
      case "undo": return `Took back the last change to ${store.undo(store.need(name).id).name}. To put it back: studio redo ${name}`;
      case "redo": return `Put the change to ${store.redo(store.need(name).id).name} back.`;
      default: { const k = name ? kindOf(name) : null; return k ? `${S.KINDS[k].name}: ${S.KINDS[k].format}` : USAGE; }
    }
  }
}
