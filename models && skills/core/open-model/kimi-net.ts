/**
 * Kimi as a network (Zach, Dec 19: "make the part that talks run in my code").
 *
 * The part that talks is the reply path: a piece goes in, runs through every
 * layer, the output layer scores every word, one word is chosen, and it goes
 * back in as the next piece. Until now kimi-model.ts did that as one fixed
 * program. Here it is a network instead: named groups of neurons and the
 * connections between them, written in a text file the AI runs from
 * (<model>/net/net.txt). kimi-model.ts walks the connections in order, every
 * piece, and does what each one says. Nothing else decides how a reply is
 * made, so editing the file (dropping a connection, adding a net skill after
 * layer 10, switching a whole layer's islands off) changes how the AI talks,
 * with no code change.
 *
 * With the file as built here the AI writes exactly what the fixed program
 * wrote (same weights, same order of every sum: tested bit for bit). The old
 * program is still there behind NEUROCLAW_KIMI_NET=off.
 *
 * The file, one line each:
 *   neurons <group> <count> <what it is>
 *   <to> <= <op> <from> [<from> ...] [key=value ...]
 * Lines run top to bottom; a group must be made before a line reads it.
 *
 * The connections (ops):
 *   embed     word -> stream      the piece's row of Kimi's word table (a vector goes in as it is)
 *   skills    side=in|out         the net skills on that side, added to the rows
 *   norm      which=in|post|out   rms norm with layer `layer`'s weights (out = the last norm)
 *   attention layer=L             KDA or MLA; the connection keeps its own memory of earlier pieces
 *   add                           sum of its inputs (the residual stream)
 *   dense     layer=L             the dense feed-forward block (first layers)
 *   route     layer=L             the router: one gate neuron per island, the best `expertsUsed` open
 *   islands   layer=L             the open islands answer, weighted by their gate; the shared island always answers
 *   read                          the output layer: one neuron per word, its score
 *   choose                        picks the next word from the scores (temperature=, top_p=, top_k= override the chat's)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type NetOp = "embed" | "skills" | "norm" | "attention" | "add" | "dense" | "route" | "islands" | "read" | "choose";
const OPS = new Set<NetOp>(["embed", "skills", "norm", "attention", "add", "dense", "route", "islands", "read", "choose"]);

export interface NetGroup { name: string; size: number; what: string }
export interface NetLine { to: string; op: NetOp; from: string[]; args: Record<string, string> }
export interface KimiNet { groups: Map<string, NetGroup>; lines: NetLine[] }

/** What the network needs to know about the model it is built for. */
export interface NetShape {
  dim: number; layers: number; vocab: number; experts: number; expertsUsed: number;
  firstDense: number; kdaLayers: Set<number>; sharedExperts: number;
}

/** Whether the reply runs through the network file (on unless NEUROCLAW_KIMI_NET=off). */
export function kimiNetOn(): boolean {
  const v = (process.env.NEUROCLAW_KIMI_NET ?? "").trim().toLowerCase();
  return !(v === "off" || v === "0" || v === "false" || v === "no");
}

/** The network the model's own layers make: the same reply as the fixed program. */
export function buildKimiNet(s: NetShape): KimiNet {
  const groups = new Map<string, NetGroup>();
  const lines: NetLine[] = [];
  const g = (name: string, size: number, what: string) => { groups.set(name, { name, size, what }); };
  const line = (to: string, op: NetOp, from: string[], args: Record<string, string> = {}) => lines.push({ to, op, from, args });
  g("word", s.vocab, "the piece going in: one neuron per word");
  g("stream.0", s.dim, "the piece's meaning, before layer 0");
  line("stream.0", "embed", ["word"]);
  line("stream.0", "skills", ["stream.0"], { side: "in" });
  for (let l = 0; l < s.layers; l++) {
    const moe = l >= s.firstDense && s.experts > 0;
    g(`in.${l}`, s.dim, `layer ${l}: what attention reads`);
    g(`att.${l}`, s.dim, `layer ${l}: ${s.kdaLayers.has(l) ? "KDA" : "MLA"} attention, remembers earlier pieces`);
    g(`mid.${l}`, s.dim, `layer ${l}: stream after attention`);
    g(`ffin.${l}`, s.dim, `layer ${l}: what the feed-forward reads`);
    if (moe) {
      g(`gate.${l}`, s.experts, `layer ${l}: one gate neuron per island, ${s.expertsUsed} open a piece`);
      g(`ff.${l}`, s.dim, `layer ${l}: the islands' answer${s.sharedExperts ? " (and the shared island)" : ""}`);
    } else g(`ff.${l}`, s.dim, `layer ${l}: dense feed-forward`);
    g(`stream.${l + 1}`, s.dim, `stream after layer ${l}`);
    line(`in.${l}`, "norm", [`stream.${l}`], { which: "in", layer: String(l) });
    line(`att.${l}`, "attention", [`in.${l}`], { layer: String(l) });
    line(`mid.${l}`, "add", [`stream.${l}`, `att.${l}`]);
    line(`ffin.${l}`, "norm", [`mid.${l}`], { which: "post", layer: String(l) });
    if (moe) {
      line(`gate.${l}`, "route", [`ffin.${l}`], { layer: String(l) });
      line(`ff.${l}`, "islands", [`ffin.${l}`, `gate.${l}`], { layer: String(l) });
    } else line(`ff.${l}`, "dense", [`ffin.${l}`], { layer: String(l) });
    line(`stream.${l + 1}`, "add", [`mid.${l}`, `ff.${l}`]);
  }
  g("top", s.dim, "the final state (net skills added): what the loop and research skills read");
  g("final", s.dim, "the final state, normed for the output layer");
  g("words", s.vocab, "one neuron per word: how much the AI wants to say it next");
  line("top", "skills", [`stream.${s.layers}`], { side: "out" });
  line("final", "norm", ["top"], { which: "out" });
  line("words", "read", ["final"]);
  line("word", "choose", ["words"]);
  return { groups, lines };
}

export function netToText(net: KimiNet): string {
  const out = [
    "# Kimi as a network: groups of neurons and the connections between them.",
    "# The AI runs from this file, top to bottom, for every piece it reads or writes.",
    "# Edit it and the AI talks differently on its next start; delete it to get the built one back.",
    "#   neurons <group> <count> <what it is>",
    "#   <to> <= <op> <from> [<from> ...] [key=value ...]",
    "# ops: embed skills norm attention add dense route islands read choose (see kimi-net.ts)",
    "",
  ];
  for (const grp of net.groups.values()) out.push(`neurons ${grp.name} ${grp.size} ${grp.what}`);
  out.push("");
  for (const l of net.lines) out.push([l.to, "<=", l.op, ...l.from, ...Object.entries(l.args).map(([k, v]) => `${k}=${v}`)].join(" "));
  return out.join("\n") + "\n";
}

/** Read a network file; throws with the line number when something is wrong. */
export function netFromText(text: string, s: NetShape): KimiNet {
  const groups = new Map<string, NetGroup>();
  const lines: NetLine[] = [];
  const made = new Set<string>(["word"]);
  text.split("\n").forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t.startsWith("#")) return;
    const bad = (why: string) => new Error(`net.txt line ${i + 1}: ${why}`);
    const parts = t.split(/\s+/);
    if (parts[0] === "neurons") {
      const size = Number(parts[2]);
      if (!parts[1] || !Number.isInteger(size) || size < 1) throw bad("neurons <group> <count> <what>");
      groups.set(parts[1], { name: parts[1], size, what: parts.slice(3).join(" ") });
      return;
    }
    if (parts[1] !== "<=" || parts.length < 3) throw bad("expected <to> <= <op> <from> ...");
    const op = parts[2] as NetOp;
    if (!OPS.has(op)) throw bad(`unknown op "${parts[2]}"`);
    const from: string[] = [], args: Record<string, string> = {};
    for (const p of parts.slice(3)) { const eq = p.indexOf("="); if (eq > 0) args[p.slice(0, eq)] = p.slice(eq + 1); else from.push(p); }
    for (const f of from) if (!made.has(f)) throw bad(`"${f}" is read before anything makes it`);
    if (op !== "choose" && from.length === 0) throw bad(`${op} needs an input`);
    if ("layer" in args) { const l = Number(args.layer); if (!Number.isInteger(l) || l < 0 || l >= s.layers) throw bad(`layer ${args.layer} does not exist (the model has ${s.layers})`); }
    if (["attention", "dense", "route", "islands"].includes(op) && !("layer" in args)) throw bad(`${op} needs layer=`);
    if (op === "norm" && !["in", "post", "out"].includes(args.which ?? "")) throw bad("norm needs which=in|post|out");
    if (op === "norm" && args.which !== "out" && !("layer" in args)) throw bad("norm needs layer=");
    if (op === "islands" && from.length < 2) throw bad("islands reads <input> <gate>");
    if ((op === "dense") && Number(args.layer) >= s.firstDense && s.experts > 0) throw bad(`layer ${args.layer} has islands, not a dense block`);
    if ((op === "route" || op === "islands") && (Number(args.layer) < s.firstDense || s.experts === 0)) throw bad(`layer ${args.layer} has no islands`);
    if (op === "skills" && !["in", "out"].includes(args.side ?? "")) throw bad("skills needs side=in|out");
    lines.push({ to: parts[0], op, from, args });
    made.add(parts[0]);
  });
  if (!lines.some((l) => l.op === "read")) throw new Error("net.txt: no read line, so the AI could never say a word");
  return { groups, lines };
}

/**
 * The network for the model in `dir`: <dir>/net/net.txt when it is there and reads,
 * else the built one (written there, so it can be opened and edited).
 */
export function loadKimiNet(dir: string, s: NetShape): { net: KimiNet; file: string; note: string } {
  const file = path.join(dir, "net", "net.txt");
  if (existsSync(file)) {
    try { return { net: netFromText(readFileSync(file, "utf8"), s), file, note: "from net.txt" }; }
    catch (err) { return { net: buildKimiNet(s), file, note: `net.txt not used (${(err as Error).message}); running the built network` }; }
  }
  const net = buildKimiNet(s);
  try { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, netToText(net)); } catch { /* read-only model folder: run it anyway */ }
  return { net, file, note: "built" };
}
