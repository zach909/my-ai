/**
 * Teaches the net between the eyes and the AI (sight-words.ts) from photos and what people wrote about them.
 *
 *   node scripts/open-model.mjs sight-learn <pictures folder> <captions.json> [--out file]
 *
 * The eyes look at every photo once; the summary of what they saw is kept in <eyes>/lessons, so a stopped run carries on.
 * One photo in ten is held out to score the net; then it learns from all of them and is written.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Eyes } from "./sight-eyes.js";
import { readPicture, toPatches } from "./sight-picture.js";
import { learnWords, summary, wordsOf, type LearnOptions, type Lesson, type SightWords } from "./sight-words.js";
import { SIGHT_PATCHES } from "./sight.js";

export interface SightScore {
  photos: number;
  /** Of the net's five surest words, the share that somebody wrote about the photo. */
  right: number;
  /** Of the words at least three people wrote (everyone, when fewer wrote), the share among the net's twelve surest. */
  found: number;
}

export function scoreWords(net: SightWords, lessons: Lesson[]): SightScore {
  let right = 0, found = 0, withMain = 0;
  const known = new Set(net.words);
  for (const l of lessons) {
    const count = new Map<string, number>();
    for (const c of l.captions) for (const w of wordsOf(c)) count.set(w, (count.get(w) ?? 0) + 1);
    const s = net.scores(l.summary), best = net.words.map((w, i) => [w, s[i]] as const).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([w]) => w);
    right += best.slice(0, 5).filter((w) => count.has(w)).length / 5;
    const main = [...count].filter(([w, n]) => n >= Math.min(3, l.captions.length) && known.has(w)).map(([w]) => w);
    if (main.length) { found += main.filter((w) => best.includes(w)).length / main.length; withMain++; }
  }
  return { photos: lessons.length, right: right / Math.max(1, lessons.length), found: found / Math.max(1, withMain) };
}

export async function learnSight(o: { eyes: string; pictures: string; captions: string; out: string; most?: number; options?: LearnOptions; log?: (s: string) => void }): Promise<{ net: SightWords; score: SightScore }> {
  const log = o.log ?? (() => {});
  const raw = JSON.parse(readFileSync(o.captions, "utf8")) as { images: Array<{ id: number; file_name: string }>; annotations: Array<{ image_id: number; caption: string }> };
  const said = new Map<number, string[]>();
  for (const a of raw.annotations) said.set(a.image_id, [...(said.get(a.image_id) ?? []), a.caption]);
  const photos = raw.images.filter((p) => said.has(p.id) && existsSync(path.join(o.pictures, path.basename(p.file_name)))).slice(0, o.most);
  if (photos.length < 20) throw new Error(`only ${photos.length} photos with words were found; the net needs at least 20`);
  const kept = path.join(o.eyes, "lessons");
  mkdirSync(kept, { recursive: true });
  let eyes: Eyes | null = null;
  const lessons: Lesson[] = [];
  try {
    for (const p of photos) {
      const name = path.basename(p.file_name), file = path.join(kept, `${name}.f32`);
      if (!existsSync(file)) {
        eyes ??= new Eyes(o.eyes, SIGHT_PATCHES + 4 * Math.ceil(Math.sqrt(SIGHT_PATCHES)) + 300);
        const s = summary(eyes.see(toPatches(readPicture(readFileSync(path.join(o.pictures, name))), SIGHT_PATCHES)));
        writeFileSync(`${file}.part`, Buffer.from(s.buffer));
        renameSync(`${file}.part`, file);
      }
      const b = readFileSync(file);
      lessons.push({ summary: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), captions: said.get(p.id)! });
      if (lessons.length % 25 === 0) log(`${lessons.length} of ${photos.length} photos`);
      await new Promise((r) => setImmediate(r));
    }
  } finally { eyes?.close(); }
  const held = lessons.filter((_, i) => i % 10 === 9);
  const score = scoreWords(learnWords(lessons.filter((_, i) => i % 10 !== 9), o.options), held);
  log(`on ${score.photos} photos it did not learn from: ${(100 * score.right).toFixed(0)}% of its five surest words are right, and it finds ${(100 * score.found).toFixed(0)}% of the words most people used`);
  const net = learnWords(lessons, o.options), text = net.text();
  if (o.out.endsWith(".ts")) {
    const rows = text.match(/[^]{1,1000}/g) ?? [];
    writeFileSync(o.out, `/** The net that finds words for what the eyes see (sight-words.ts), written by sight-learn.ts: numbers as text, cut into rows. ${lessons.length} photos, ${net.words.length} words. */\nexport const SIGHT_WORDS = [\n${rows.map((r) => `  ${JSON.stringify(r)},`).join("\n")}\n].join("");\n`);
  } else writeFileSync(o.out, text);
  return { net, score };
}
