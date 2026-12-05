/**
 * Expert islands: a mixture-of-experts model kept as separate, disconnected
 * pieces in this app's own format.
 *
 * Converting an MoE model (text-weights.ts) gives every expert of every layer
 * its own folder, islands/blk.<layer>/expert.<n>/, holding gate.txt, up.txt,
 * down.txt and island.txt. No island reads another; the router (one row per
 * island in weights/blk.<layer>.ffn_gate_inp.weight.txt) picks the best few
 * for each piece and their answers are added into the same output (model.ts).
 *
 * Growing: growIsland() adds a new island beside the others. It starts as a
 * copy of an existing island's input side with its output side all zeros and
 * a router bias far below every real score, so the model's answers are
 * exactly what they were (the test checks this). It is a place to train into,
 * not a change in behaviour: training it (and lifting its bias) is what makes
 * it speak. Until an island has been trained and shown to help, it stays
 * silent, by the owner's rule that changes which make the AI worse stay off.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { islandDir, matrixFileShape, readIsland, writeIsland, writeMatrix, type IslandInfo } from "./text-weights.js";

/** A score no real router output reaches: the island is never chosen. */
export const SILENT_BIAS = -1e9;

export function listIslands(modelDir: string, layer: number): Array<IslandInfo & { dir: string }> {
  const root = path.join(modelDir, "islands", `blk.${layer}`);
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((n) => n.startsWith("expert.")).sort().map((n) => ({ ...readIsland(path.join(root, n)), dir: path.join(root, n) }));
}

/**
 * Add a silent island to `layer`, seeded from island `from` (default: the
 * most used one). Returns the new island's folder.
 */
export function growIsland(modelDir: string, layer: number, from?: number): string {
  const existing = listIslands(modelDir, layer);
  if (existing.length === 0) throw new Error(`layer ${layer} has no islands to grow from`);
  const seed = from !== undefined ? existing.find((i) => i.index === from) : [...existing].sort((a, b) => b.uses - a.uses)[0];
  if (!seed) throw new Error(`layer ${layer} has no island ${from}`);
  const index = Math.max(...existing.map((i) => i.index)) + 1;
  const dir = islandDir(modelDir, layer, index);
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(seed.dir, "gate.txt"), path.join(dir, "gate.txt"));
  copyFileSync(path.join(seed.dir, "up.txt"), path.join(dir, "up.txt"));
  const [rows, cols] = matrixFileShape(path.join(seed.dir, "down.txt"));
  writeMatrix(dir, "down", rows, cols, (_start, n) => new Float32Array(n * cols));
  writeIsland(dir, { layer, index, origin: `grown from expert ${seed.index} on ${new Date().toISOString().slice(0, 10)}; silent until trained`, bias: SILENT_BIAS, uses: 0 });
  return dir;
}
