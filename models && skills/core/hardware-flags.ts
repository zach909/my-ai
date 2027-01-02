/**
 * The hardware switches, in one place (Zach, Dec 27: "Add flags for AI hardware, including a CPU, GPU, in one").
 *
 * One setting says what of this computer the AI may use:
 *
 *   NEUROCLAW_HARDWARE="cpu=6,gpu=off,ram=4096,native=off"     (or --hardware=... on a run command, scripts/hardware-flag.mjs)
 *
 * or in Settings > General > Hardware (settings.json, group "hardware"; npu and tpu have no control there yet).
 *
 * The word "amd" by itself is the AMD processor and AMD graphics in one (Zach, Dec 31: "Flag for AMD gpu/cpu in one"):
 *
 *   --hardware=amd            the CPU as usual (all threads, at most 8) and gpu=amd
 *   --hardware=amd,cpu=6      the same with 6 threads; a later part wins over an earlier one
 *
 *   cpu     auto | how many CPU threads the AI's math uses (1-16, never more than the computer has)
 *   gpu     auto | off | amd | intel | a card's number. See "GPU" below. "auto" never picks an AMD or Intel card by itself.
 *   npu     auto | off | a number. An AI chip inside the processor. Nothing here can use one yet.
 *   tpu     auto | off | a number. A Google AI chip. Nothing here can use one yet.
 *   ram     auto | off | MB of memory for keeping Kimi's islands loaded, on top of what the model itself needs
 *   native  auto | off: the Rust kernels made for this CPU, or the WebAssembly / TypeScript ones
 *
 * "auto", or leaving a switch out, is exactly what happened before this file existed. For each switch the order is:
 * its own older variable (NEUROCLAW_OPEN_MODEL_THREADS, NEUROCLAW_NATIVE_THREADS, NEUROCLAW_KIMI_RAM_MB,
 * NEUROCLAW_NATIVE), then NEUROCLAW_HARDWARE, then Settings. They are read when the model loads, so a change takes
 * effect the next time the app starts.
 *
 * GPU: the open model and the mesh have no GPU code. They run on the CPU whatever this says, and hardwareReport()
 * says so rather than pretending. The one part that looks at a GPU is the Python quantizer (quantize/hardware.py),
 * which sizes a model for an NVIDIA card's memory: gpu=off makes it plan for normal memory, a number picks the card.
 * gpu=amd makes it look at the AMD card instead: a separate card's own free memory, or normal memory when the graphics
 * are built into the processor, because those two share it. An engine written for AMD must ask for gpu === "amd".
 * gpu=intel is the same plan for an Intel card (the i915/xe driver): its own memory when it has some, normal memory
 * when the graphics are built into the processor. The Settings Hardware page shows the name of each card it finds and
 * offers "Intel graphics" as a choice when one is there.
 *
 * NPU and TPU: found and reported, and the switch is read and kept, but no code in this repo runs on either, so today
 * the switch changes nothing. An engine written for one must ask hardwareFlags().npu / .tpu before using it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { cpus } from "node:os";
import { configFile } from "../../interface/platform/app-paths.js";

export const HARDWARE_SWITCHES = ["cpu", "gpu", "npu", "tpu", "ram", "native"] as const;
export type HardwareSwitch = (typeof HARDWARE_SWITCHES)[number];

export interface HardwareFlags {
  /** CPU threads, or null for automatic. */
  cpu: number | null;
  /** null automatic, "off", "amd" or "intel" for that maker's graphics, or the number of the card. */
  gpu: number | "off" | "amd" | "intel" | null;
  /** Like gpu, for AI chips. Read and reported; nothing runs on one yet. */
  npu: number | "off" | null;
  tpu: number | "off" | null;
  /** MB for keeping islands loaded (0 = off), or null for automatic. */
  ram: number | null;
  /** false turns the Rust kernels off; null is automatic. */
  native: false | null;
}

export type HardwareSource = "NEUROCLAW_HARDWARE" | "Settings" | "automatic";
export interface ReadFlags { flags: HardwareFlags; from: Record<HardwareSwitch, HardwareSource>; problems: string[] }

const NOTHING: HardwareFlags = { cpu: null, gpu: null, npu: null, tpu: null, ram: null, native: null };
export const MAX_THREADS = 16;
const logical = (): number => Math.max(1, cpus().length || 1);
const OFF = /^(off|no|none|false)$/;

/** One switch's value. `undefined` when it makes no sense. */
function readValue(name: HardwareSwitch, raw: string, cores: number): HardwareFlags[HardwareSwitch] | undefined {
  const v = raw.trim().toLowerCase();
  if (v === "" || v === "auto") return null;
  const n = /^\d+$/.test(v) ? Number(v) : NaN;
  switch (name) {
    case "cpu": return n >= 1 ? Math.min(n, cores, MAX_THREADS) : undefined;
    case "gpu": if (v === "amd" || v === "intel") return v; // then as the other two
    // falls through
    case "npu": case "tpu": return OFF.test(v) ? "off" : Number.isInteger(n) ? n : undefined;
    case "ram": return OFF.test(v) ? 0 : Number.isInteger(n) ? n : undefined;
    case "native": return OFF.test(v) || v === "0" ? false : undefined;
  }
}

/** Reads "cpu=6,gpu=off" or "amd" (commas or spaces between). A part that makes no sense is left out and named in `problems`. */
export function parseHardware(text: string, cores = logical()): { flags: Partial<HardwareFlags>; problems: string[] } {
  const flags: Record<string, unknown> = {}, problems: string[] = [];
  for (const part of text.split(/[,\s]+/).filter(Boolean)) {
    if (part.toLowerCase() === "amd") { flags.cpu = null; flags.gpu = "amd"; continue; }
    const [, key, raw] = /^([^=]*)=?(.*)$/.exec(part)!;
    const name = key.toLowerCase() as HardwareSwitch;
    if (!HARDWARE_SWITCHES.includes(name)) { problems.push(`"${part}": the switches are ${HARDWARE_SWITCHES.join(", ")}, or amd`); continue; }
    const value = raw === "" ? undefined : readValue(name, raw, cores);
    if (value === undefined) { problems.push(`"${part}": ${name} cannot be "${raw}"`); continue; }
    flags[name] = value;
  }
  return { flags: flags as Partial<HardwareFlags>, problems };
}

function savedSettings(): Record<string, unknown> {
  try {
    const { read } = configFile("settings.json", process.env.NEUROCLAW_SETTINGS_FILE);
    const s = JSON.parse(readFileSync(read, "utf8")) as { hardware?: unknown };
    return typeof s.hardware === "object" && s.hardware !== null ? s.hardware as Record<string, unknown> : {};
  } catch { return {}; }
}

/** What each switch is set to, and by what. */
export function readHardware(env: NodeJS.ProcessEnv = process.env, saved: Record<string, unknown> = savedSettings(), cores = logical()): ReadFlags {
  const flags: Record<string, unknown> = { ...NOTHING };
  const from: Record<HardwareSwitch, HardwareSource> = { cpu: "automatic", gpu: "automatic", npu: "automatic", tpu: "automatic", ram: "automatic", native: "automatic" };
  const asked = parseHardware(env.NEUROCLAW_HARDWARE ?? "", cores);
  for (const name of HARDWARE_SWITCHES) {
    if (name in asked.flags) {
      // "cpu=auto" on the command line also overrules a number saved in Settings
      flags[name] = asked.flags[name];
      from[name] = "NEUROCLAW_HARDWARE";
      continue;
    }
    const value = typeof saved[name] === "string" ? readValue(name, saved[name] as string, cores) : null;
    if (value !== undefined && value !== null) { flags[name] = value; from[name] = "Settings"; }
  }
  return { flags: flags as unknown as HardwareFlags, from, problems: asked.problems };
}

let told = false;
/** The switches now. Says once per thread when a part of NEUROCLAW_HARDWARE was not understood. */
export function hardwareFlags(): HardwareFlags {
  const r = readHardware();
  if (r.problems.length && !told) {
    told = true;
    console.error(`[hardware] left out ${r.problems.join("; ")}`);
  }
  return r.flags;
}

const set = (v: string | undefined): v is string => v !== undefined && v.trim() !== "";

/** Threads for the open model's math, or undefined to let the model choose (its cores, at most 8). */
export function modelThreads(env: NodeJS.ProcessEnv = process.env): number | undefined {
  return Number(env.NEUROCLAW_OPEN_MODEL_THREADS) || hardwareFlags().cpu || undefined;
}

/** Threads for the mesh's Rust loops, or undefined to let them choose. */
export function meshThreads(env: NodeJS.ProcessEnv = process.env): number | undefined {
  return set(env.NEUROCLAW_NATIVE_THREADS) ? undefined : hardwareFlags().cpu ?? undefined; // the Rust code reads its own variable
}

/** MB for keeping Kimi's islands loaded, or undefined to let the model choose. */
export function islandRamMB(env: NodeJS.ProcessEnv = process.env): number | undefined {
  if (env.NEUROCLAW_KIMI_RAM_MB !== undefined && env.NEUROCLAW_KIMI_RAM_MB !== "") return Number(env.NEUROCLAW_KIMI_RAM_MB);
  return hardwareFlags().ram ?? undefined;
}

/** What turned the Rust kernels off, or "" when they may be used. */
export function nativeOff(env: NodeJS.ProcessEnv = process.env): string {
  if (set(env.NEUROCLAW_NATIVE)) return /^(off|0|false)$/i.test(env.NEUROCLAW_NATIVE) ? "NEUROCLAW_NATIVE=off" : "";
  return hardwareFlags().native === false ? "hardware switch native=off" : "";
}

/** AMD and Intel: true when the graphics are built into the processor and share normal memory, null when the driver does not say. */
export interface GpuCard {
  name: string; driver: string; vramMB: number | null;
  builtIn?: boolean | null;
}

const VENDORS: Record<string, string> = { "0x10de": "NVIDIA", "0x1002": "AMD", "0x8086": "Intel" };

/** The third byte of the amdgpu driver's gpu_metrics file is its format: 1 for a separate card, 2 and 3 for a processor's own graphics. */
function amdBuiltIn(dir: string): boolean | null {
  try {
    const format = readFileSync(`${dir}/gpu_metrics`)[2];
    return format === 1 ? false : format === 2 || format === 3 ? true : null;
  } catch { return null; }
}

/** Intel's drivers have no gpu_metrics. A card whose driver says nothing about dedicated memory that can be read
 * (BAR1) is the processor's own graphics, sharing normal memory; one with some may still share it too, so this says null. */
function intelBuiltIn(dir: string, vramMB: number | null): boolean | null {
  if (vramMB !== null) return null; // its own memory is known: could be a separate card
  let resizable = "";
  try { resizable = readdirSync(`${dir}/resizable_bar1`).join(""); } catch { /* no such file */ }
  return resizable === "" ? true : null;
}

/** The graphics cards Linux lists. Files only: no program is run and no driver is loaded. */
export function findGpus(sys = "/sys/class/drm"): GpuCard[] {
  const read = (f: string): string => { try { return readFileSync(f, "utf8").trim(); } catch { return ""; } };
  let cards: string[];
  try { cards = readdirSync(sys).filter((n) => /^card\d+$/.test(n)); } catch { return []; }
  cards.sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  return cards.flatMap((card) => {
    const dir = `${sys}/${card}/device`;
    const vendor = read(`${dir}/vendor`);
    if (!vendor) return []; // a virtual screen, not a card
    const vram = Number(read(`${dir}/mem_info_vram_total`)); // only AMD's driver gives this
    const bar1 = Number(read(`${dir}/resource0_bar1_length`)); // Intel's driver: the card's own memory window, when it has one
    return [{
      name: `${VENDORS[vendor] ?? `vendor ${vendor}`} graphics (${read(`${dir}/device`) || "unknown model"})`,
      driver: /^DRIVER=(.+)$/m.exec(read(`${dir}/uevent`))?.[1] ?? "none",
      vramMB: vram > 0 ? Math.round(vram / 2 ** 20) : null,
      ...(vendor === "0x1002" ? { builtIn: amdBuiltIn(dir) } : {}),
      ...(vendor === "0x8086" ? { builtIn: intelBuiltIn(dir, bar1 > 0 ? Math.round(bar1 / 2 ** 20) : null) } : {}),
    }];
  });
}

export interface AiChip { name: string; driver: string }

/** The AI chips Linux lists: NPUs as "accel" devices, Google's Edge TPU as an "apex" device. Files only. */
export function findChips(kind: "npu" | "tpu", sys = "/sys/class"): AiChip[] {
  const [folder, pattern] = kind === "npu" ? ["accel", /^accel\d+$/] as const : ["apex", /^apex_\d+$/] as const;
  let found: string[];
  try { found = readdirSync(`${sys}/${folder}`).filter((n) => pattern.test(n)).sort(); } catch { return []; }
  return found.map((name) => {
    let uevent = "";
    try { uevent = readFileSync(`${sys}/${folder}/${name}/device/uevent`, "utf8"); } catch { /* name only */ }
    return { name, driver: /^DRIVER=(.+)$/m.exec(uevent)?.[1] ?? "unknown" };
  });
}

/** The maker's word a gpu switch takes for that card ("amd", "intel"), or "" for a card no switch names. */
const gpuWord = (name: string): string => name.startsWith("AMD ") ? "amd" : name.startsWith("Intel ") ? "intel" : "";

/** Everything about the switches for a page or a terminal: what is set, by what, and what this computer has. */
export function hardwareReport(): ReadFlags & { cpu: { model: string; threads: number }; gpus: GpuCard[]; npus: AiChip[]; tpus: AiChip[]; note: string } {
  const read = readHardware(), gpus = findGpus();
  const want = typeof read.flags.gpu === "string" && read.flags.gpu !== "off" ? read.flags.gpu : "";
  const found = want ? gpus.some((g) => gpuWord(g.name) === want) : false;
  const said = !want ? "" : found
    ? ` gpu=${want} is set and an ${want === "amd" ? "AMD" : "Intel"} card was found, but the AI's math still runs on the CPU.`
    : ` gpu=${want} is set, but no ${want} card was found.`;
  return {
    ...read,
    cpu: { model: cpus()[0]?.model.trim() || "unknown", threads: logical() },
    gpus,
    npus: findChips("npu"),
    tpus: findChips("tpu"),
    note: "The AI runs on the CPU: it has no GPU, NPU or TPU code yet, so the npu and tpu switches change nothing today. The gpu switch only changes how the Python quantizer sizes a model." + said,
  };
}
