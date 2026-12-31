/**
 * Sight: what an attached picture, the shared screen and the shared camera show, put into the message for the AI (the
 * owner's request, 2026-12-26).
 *
 *   picture -> the eyes (sight-eyes.ts) -> the net that finds words for what they see (sight-words.ts) -> the message
 *
 * Off by default. NEUROCLAW_SIGHT=on uses it, once the eyes are on the disk (`node scripts/open-model.mjs eyes`, about
 * 900 MB to read, 700 MB kept). "sight" in the list of net skills switches it too. The eyes run in a thread of their own
 * and leave memory (about 500 MB) again after two quiet minutes.
 */
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { dataRoot } from "../../../interface/platform/app-paths.js";
import { aiSkillOn } from "../ai-skill-switch.js";
import { eyesReady } from "./sight-convert.js";
import type { NamedWord } from "./sight-words.js";

export const eyesDir = (): string => process.env.NEUROCLAW_EYES_DIR?.trim() || path.join(dataRoot(), "eyes");

export const sightOn = (): boolean => /^(1|on|true|yes)$/i.test((process.env.NEUROCLAW_SIGHT ?? "").trim()) && aiSkillOn("sight") && eyesReady(eyesDir());

/** How many 14 x 14 patches a picture is cut into: more sees smaller things and takes longer. The net learned on 256. */
export const SIGHT_PATCHES = 256;
/** Pictures looked at for one message; each takes seconds. */
export const SIGHT_MOST = 4;
const QUIET_MS = 120_000;

/** A JPEG, PNG or BMP, by its first bytes. */
export function isPicture(file: string): boolean {
  const b = Buffer.alloc(8);
  let fd: number;
  try { fd = openSync(file, "r"); } catch { return false; }
  try { readSync(fd, b, 0, 8, 0); } finally { closeSync(fd); }
  return (b[0] === 0xff && b[1] === 0xd8) || b.toString("latin1").startsWith("\x89PNG") || b.toString("latin1").startsWith("BM");
}

function workerFile(): string {
  for (const ext of [".js", ".ts"]) {
    const p = fileURLToPath(new URL(`./sight-worker${ext}`, import.meta.url));
    if (existsSync(p)) return p;
  }
  throw new Error("sight-worker is missing");
}

let worker: Worker | null = null;
let quiet: ReturnType<typeof setTimeout> | null = null;
let next = 1;
const waiting = new Map<number, { resolve: (w: NamedWord[]) => void; reject: (e: Error) => void }>();

function drop(w: Worker, why: Error): void {
  if (worker !== w) return;
  worker = null;
  for (const p of waiting.values()) p.reject(why);
  waiting.clear();
}

/** Closes the eyes and gives their memory back. */
export async function closeEyes(): Promise<void> {
  if (quiet) clearTimeout(quiet);
  quiet = null;
  const w = worker;
  if (!w) return;
  drop(w, new Error("the eyes were closed"));
  await w.terminate();
}

/** Words for what a picture (a file, or its bytes) shows, best first. Works whether or not sight is switched on for the chat. */
export async function seePicture(picture: string | Uint8Array, opts: { dir?: string; net?: string } = {}): Promise<NamedWord[]> {
  if (quiet) clearTimeout(quiet);
  quiet = null;
  if (!worker) {
    // A net taught on this computer (sight-learn) goes before the one that comes with the app.
    const dir = opts.dir ?? eyesDir(), own = path.join(dir, "sight-words.txt");
    const net = opts.net ?? (existsSync(own) ? readFileSync(own, "utf8") : (await import("./sight-words-data.js")).SIGHT_WORDS);
    if (!worker) {
      const w = new Worker(workerFile(), { workerData: { dir, patches: SIGHT_PATCHES, net } });
      worker = w;
      w.unref();
      w.on("message", (m: { id: number; words?: NamedWord[]; error?: string }) => {
        const p = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.words) p?.resolve(m.words); else p?.reject(new Error(m.error));
        if (!waiting.size && worker === w) { quiet = setTimeout(() => void closeEyes(), QUIET_MS); quiet.unref?.(); }
      });
      w.on("error", (err) => drop(w, err as Error));
      w.on("exit", () => drop(w, new Error("the eyes stopped")));
    }
  }
  const id = next++;
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); worker!.postMessage({ id, picture }); });
}

/** A word with at least this score is given as sure: on photos the net had never seen, about eight in ten of them were right. */
const SURE = 0.35;

/** What goes into the message for one picture. */
export function sightNote(name: string, words: NamedWord[]): string {
  const list = (w: NamedWord[]): string => w.map((x) => x.word).join(", ");
  const sure = words.filter((w) => w.score >= SURE), maybe = words.filter((w) => w.score < SURE);
  if (!words.length) return `Your eyes looked at ${name} and found no words for it.`;
  return `Your eyes looked at ${name}. ${sure.length ? `They surely see: ${list(sure)}. ` : ""}${maybe.length ? `They may see (some of these are wrong): ${list(maybe)}.` : ""}`.trimEnd();
}

/** What the eyes see in a message's pictures, as text for the end of the message. Empty when sight is off or nothing is a picture. */
export async function lookAt(files: Array<{ name: string; file: string }>): Promise<string> {
  if (!sightOn()) return "";
  const pictures = files.filter((f) => isPicture(f.file)), lines: string[] = [];
  for (const p of pictures.slice(0, SIGHT_MOST)) {
    try { lines.push(sightNote(p.name, await seePicture(p.file))); }
    catch (err) { lines.push(`Your eyes could not look at ${p.name}: ${err instanceof Error ? err.message : String(err)}.`); }
  }
  if (pictures.length > SIGHT_MOST) lines.push(`${pictures.length - SIGHT_MOST} more pictures were not looked at.`);
  return lines.length ? `\n\n${lines.join("\n")}` : "";
}

/** A shared picture right now, or null when it is not shared or none has come yet. */
export type SharedPicture = () => Uint8Array | null;

/**
 * On a screen a word needs a higher score than on a photo: the net learned on photos, and on plain windows of text its
 * low scores were noise (a table of numbers gave "train" at 0.25, photos on the screen gave right words above 0.3).
 */
const SCREEN_LEAST = 0.3;
/** What was seen in a picture, kept only as long as the picture itself is. */
const seen = new WeakMap<Uint8Array, NamedWord[]>();

/**
 * What the eyes see on the shared screen and through the shared camera, for one message, each as a line to go
 * right under what else is told of it (apart, the small Kimi passed over them). Empty when sight is off or it is not shared. Pictures stay in memory, and nothing is told of one whose sharing stopped while the eyes looked.
 */
export async function lookAtShared(from: { screen: SharedPicture; camera: SharedPicture }): Promise<{ screen: string; camera: string }> {
  const told = { screen: "", camera: "" };
  if (!sightOn()) return told;
  for (const which of ["screen", "camera"] as const) {
    const get = from[which], name = which === "screen" ? "the picture on the screen" : "the camera's picture";
    const picture = get();
    if (!picture) continue;
    try {
      const words = seen.get(picture) ?? await seePicture(picture);
      if (!get()) continue;
      seen.set(picture, words);
      const good = which === "screen" ? words.filter((w) => w.score >= SCREEN_LEAST) : words;
      if (good.length) told[which] = sightNote(name, good);
    } catch (err) { if (get()) told[which] = `Your eyes could not look at ${name}: ${err instanceof Error ? err.message : String(err)}.`; }
  }
  return told;
}
