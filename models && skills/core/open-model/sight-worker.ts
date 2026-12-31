/**
 * The thread the eyes run in (sight.ts starts it): a picture takes seconds, and the app must not wait for it.
 *
 * Messages in:  { id, picture }  (a file's path, or the bytes)   Messages out: { id, words } | { id, error }
 */
import { readFileSync } from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
import { Eyes } from "./sight-eyes.js";
import { readPicture, toPatches } from "./sight-picture.js";
import { SightWords } from "./sight-words.js";

const { dir, patches, net } = workerData as { dir: string; patches: number; net: string };
const words = SightWords.parse(net);
// Rounding each side up to whole pieces can add a row and a column.
const eyes = new Eyes(dir, patches + 4 * Math.ceil(Math.sqrt(patches)) + 300);

parentPort!.on("message", (msg: { id: number; picture: string | Uint8Array }) => {
  try {
    parentPort!.postMessage({ id: msg.id, words: words.name(eyes.see(toPatches(readPicture(typeof msg.picture === "string" ? readFileSync(msg.picture) : msg.picture), patches))) });
  } catch (err) {
    parentPort!.postMessage({ id: msg.id, error: err instanceof Error ? err.message : String(err) });
  }
});
