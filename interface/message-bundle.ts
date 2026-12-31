/**
 * One of the person's own messages as a zip: what the Zip button on it shows, and downloads.
 *
 *   message/message.md   the message as it reads in the chat now
 *   message/sent.md      what was sent to the AI, when that is not the same text (a quoted reply goes in front)
 *   message/about.json   when it was sent, how it went, and whether it was edited since
 *   prompting-skills/, net-skills/, neurons/, effort/, questions/, memory/, plugins/last/, prompt/
 *                        what the AI was given together with it: the turn's own folders (models && skills/core/bun-loop.ts)
 *   prediction/guess.md  the AI's guess at this message, made before it came. Left out when there was none
 *   manifest.json        the list of files
 *
 * The reply has a zip of its own (response-bundle.ts), so nothing of the reply is in here. Built only from what the page
 * and the kept turn already have: it runs nothing and asks the model nothing.
 */
import { commandCode, commandGlyph, commandIcon, type CommandCode, type CommandGlyph } from "../models && skills/core/bun-commands.js";
import { foldersFromDetails, pluginsFromDetails } from "./response-bundle.js";
import { resolvePrediction } from "./response-prediction.js";

export const MESSAGE_BUNDLE_FORMAT = "neuroclaw-message";
const MAX_TEXT = 200_000;

export interface MessageBundleInput {
  /** The message as the chat shows it. */
  message: string;
  /** The message as it was sent. */
  asked?: unknown;
  /** The turn's folders, `{ path, text }`. Only the ones that went in with the message are used. */
  folders?: unknown;
  /** The guess that was made at this message, before it came: a string or a prediction record. */
  prediction?: unknown;
  /** When it was sent, in ms since 1970. */
  at?: unknown;
  status?: unknown;
  edited?: unknown;
}

const line = (s: string): string => (s.endsWith("\n") ? s : s + "\n");
const clip = (v: unknown): string => (typeof v === "string" ? v.slice(0, MAX_TEXT) : "");

/** The files, in the order they are shown. */
export function messageFiles(input: MessageBundleInput, now = new Date()): Array<{ path: string; text: string }> {
  const message = clip(input.message), asked = clip(input.asked);
  const files: Array<{ path: string; text: string }> = [{ path: "message/message.md", text: line(message) }];
  if (asked.trim() && asked.trim() !== message.trim()) files.push({ path: "message/sent.md", text: line(asked) });

  const sentAt = typeof input.at === "number" ? new Date(input.at) : null;
  const status = input.status === "read" ? "read" : input.status === "failed" ? "not delivered" : input.status === "sent" ? "sent" : undefined;
  files.push({ path: "message/about.json", text: JSON.stringify({ sentAt: sentAt && !Number.isNaN(sentAt.getTime()) ? sentAt.toISOString() : undefined, status, edited: input.edited === true, characters: message.length }, null, 2) + "\n" });

  // foldersFromDetails keeps only the known folders, and drops any path that is not one of them. The reply's own code
  // (response/commands.txt) is one of those, and belongs in the reply's zip.
  for (const f of foldersFromDetails({ folders: input.folders })) if (!f.path.startsWith("response/")) files.push({ path: f.path, text: line(f.text) });

  const guess = resolvePrediction(input.prediction, "", now).predicted;
  if (guess) files.push({ path: "prediction/guess.md", text: line(guess) });

  files.push({ path: "manifest.json", text: JSON.stringify({ format: MESSAGE_BUNDLE_FORMAT, version: 1, createdAt: now.toISOString(), files: [...files.map((f) => f.path), "manifest.json"] }, null, 2) + "\n" });
  return files;
}

export interface CommandView { name: string; icon: string; glyph: CommandGlyph; code: CommandCode; output: string; ok: boolean }

/**
 * The Bun commands one message set off, written out as code the way the Code panel shows them (commandCode), from the
 * details kept with its reply. Grouped by plugin, each plugin's calls in the order they ran.
 */
export function commandViews(details: unknown): CommandView[] {
  return pluginsFromDetails(details).flatMap(({ plugin, calls }) => calls.map((c) => {
    let input: unknown = c.input;
    try { input = JSON.parse(c.input ?? ""); } catch { /* plain text, or cut short: shown as it is */ }
    const code = commandCode(c.tool, input);
    return { name: `${plugin}/${c.tool}`, icon: commandIcon(c.tool), glyph: commandGlyph(c.tool, code), code, output: c.output ?? c.error ?? "", ok: c.ok };
  }));
}
