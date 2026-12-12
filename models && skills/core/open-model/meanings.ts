/**
 * One meaning space for Kimi's pieces.
 *
 * Kimi's piece table gives many pieces the same meaning: " the", "the",
 * " The", "The" and "THE" are five pieces for one word. Here pieces with the
 * same meaning are joined into one meaning unit, and the units are written
 * out as a plain text file anyone can open and read (meanings.txt in the
 * model folder): one line per unit, its members with their piece numbers.
 *
 * Every island of Kimi already reads and writes one shared space (one
 * 2048-wide stream, one input table, one output table): the experts do not
 * each have their own pieces. What this adds is the join between pieces that
 * mean the same thing. With the flag NEUROCLAW_MEANING_SPACE=on (off by
 * default, because it changes what Kimi reads), every piece goes into Kimi as
 * its unit's head piece: Kimi then hears one meaning instead of five
 * spellings. Its effect is measured (meaningSpaceCost) before anyone turns it on.
 *
 * Same meaning here is a rule you can read: the same letters once leading
 * spaces are dropped and case is folded. The file also says how close the
 * members' input rows are in Kimi's own space, so the rule can be checked
 * against what Kimi learned.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface PieceSource {
  readonly size: number;
  decodeBytes(ids: number[]): Buffer;
  markers: Map<string, number>;
}

export interface MeaningUnit {
  /** The meaning, as plain text (folded). */
  meaning: string;
  /** Member pieces; the first is the head (the lowest number, Kimi's most common spelling). */
  members: number[];
  /** Mean cosine of each member's input row with the head's, in Kimi's space (when known). */
  closeness?: number;
}

/** The folded meaning of a piece's text, or null for pieces that are not plain words (bytes, markers, spaces). */
export function meaningOf(text: string): string | null {
  const t = text.replace(/^[\sĠĊ]+/, "").toLowerCase();
  if (!t || /�/.test(t) || !/[\p{L}\p{N}]/u.test(t)) return null;
  return t;
}

/** Join the pieces of a table that share a meaning. Only units with two or more pieces are kept. */
export function buildMeanings(table: PieceSource, inputRow?: (id: number) => Float32Array): MeaningUnit[] {
  const markerIds = new Set(table.markers.values());
  const groups = new Map<string, number[]>();
  for (let id = 0; id < table.size; id++) {
    if (markerIds.has(id)) continue;
    const bytes = table.decodeBytes([id]);
    if (!bytes.length) continue;
    const m = meaningOf(bytes.toString("utf8"));
    if (m === null) continue;
    const g = groups.get(m);
    if (g) g.push(id); else groups.set(m, [id]);
  }
  const units: MeaningUnit[] = [];
  for (const [meaning, members] of groups) {
    if (members.length < 2) continue;
    members.sort((a, b) => a - b);
    const unit: MeaningUnit = { meaning, members };
    if (inputRow) {
      const h = inputRow(members[0]);
      let sum = 0;
      for (const id of members.slice(1)) sum += cosine(h, inputRow(id));
      unit.closeness = sum / (members.length - 1);
    }
    units.push(unit);
  }
  return units.sort((a, b) => a.members[0] - b.members[0]);
}

function cosine(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / (Math.sqrt(aa * bb) + 1e-12);
}

export function meaningsFile(modelDir: string): string { return path.join(modelDir, "meanings.txt"); }

/**
 * meanings.txt: a header, then one line per unit:
 *   the | 0.71 | 279 " the" | 791 "The" | 1820 "the" | 9441 " THE"
 * (meaning | closeness in Kimi's space | each member: number and text).
 */
export function writeMeanings(modelDir: string, table: PieceSource, units: MeaningUnit[]): string {
  const f = meaningsFile(modelDir);
  const lines = [
    "# Kimi's meaning space: pieces that mean the same thing, joined into one unit.",
    "# meaning | how close the members are in Kimi's own space (cosine of input rows, 1 = same) | members (piece number and text; the first is the head)",
    `# ${units.length} units joining ${units.reduce((a, u) => a + u.members.length, 0)} pieces`,
    ...units.map((u) => `${u.meaning.replace(/\|/g, "/")} | ${u.closeness === undefined ? "-" : u.closeness.toFixed(2)} | ${u.members.map((id) => `${id} ${JSON.stringify(table.decodeBytes([id]).toString("utf8"))}`).join(" | ")}`),
  ];
  writeFileSync(f, lines.join("\n") + "\n");
  return f;
}

/** Read meanings.txt back: piece -> its unit's head piece (heads and lone pieces map to themselves, so they are left out). */
export function loadMeaningMap(modelDir: string): Map<number, number> {
  const out = new Map<number, number>();
  const f = meaningsFile(modelDir);
  if (!existsSync(f)) return out;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const ids = [...line.matchAll(/\| (\d+) "/g)].map((m) => Number(m[1]));
    for (const id of ids.slice(1)) out.set(id, ids[0]);
  }
  return out;
}

/** Flag: Kimi hears every piece as its meaning unit's head. Off by default. */
export function meaningSpaceOn(): boolean { return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_MEANING_SPACE ?? ""); }

/** Pieces as Kimi hears them in the meaning space. */
export function toMeanings(ids: number[], map: Map<number, number>): number[] {
  return ids.map((id) => map.get(id) ?? id);
}
