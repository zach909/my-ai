/**
 * Reads what a compiled program (an executable or library) says about itself: what it is for, where it starts, and which
 * parts of the file go to which memory addresses. Linux programs (ELF) are read in full; Windows (PE) and macOS (Mach-O)
 * ones are only recognised. Nothing is ever run. Node built-ins only.
 */
import { open } from "node:fs/promises";
import { createHash } from "node:crypto";

export interface ProgramSegment { offset: number; address: number; fileSize: number; memorySize: number; flags: string }
export interface ProgramInfo {
  format: "ELF" | "PE" | "Mach-O";
  bits: 32 | 64 | null;
  machine: string;
  kind: string;
  entry: number | null;
  /** The parts loaded into memory, with the bytes of machine code marked x. */
  segments: ProgramSegment[];
}

const MACHINES: Record<number, string> = { 3: "x86", 8: "MIPS", 20: "PowerPC", 21: "PowerPC 64", 40: "ARM", 62: "x86-64", 183: "ARM 64", 243: "RISC-V" };
const KINDS: Record<number, string> = { 1: "object file", 2: "program", 3: "program or shared library", 4: "core dump" };
const MACH_O = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]);

/** From the first bytes and the program header table (`table`: how to read more of the file). */
async function parse(head: Buffer, table: (at: number, length: number) => Promise<Buffer>): Promise<ProgramInfo> {
  const none = { bits: null, machine: "unknown", entry: null, segments: [] };
  if (head.length >= 4 && MACH_O.has(head.readUInt32BE(0))) return { ...none, format: "Mach-O", kind: "macOS program or library" };
  if (head.length >= 64 && head[0] === 0x4d && head[1] === 0x5a) {
    const sig = await table(head.readUInt32LE(60), 4);
    if (sig.toString("latin1") === "PE\0\0") return { ...none, format: "PE", kind: "Windows program or library" };
  }
  if (head.length < 52 || head.readUInt32BE(0) !== 0x7f454c46) throw new Error("This is not a compiled program (no ELF, PE or Mach-O header).");
  const wide = head[4] === 2, le = head[5] === 1;
  if ((head[4] !== 1 && head[4] !== 2) || (head[5] !== 1 && head[5] !== 2) || (wide && head.length < 64)) throw new Error("The program's header is damaged.");
  const u16 = (b: Buffer, at: number) => (le ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (b: Buffer, at: number) => (le ? b.readUInt32LE(at) : b.readUInt32BE(at));
  const word = (b: Buffer, at: number) => (wide ? Number(le ? b.readBigUInt64LE(at) : b.readBigUInt64BE(at)) : u32(b, at));
  const entry = word(head, 24), phoff = word(head, wide ? 32 : 28);
  const size = u16(head, wide ? 54 : 42), count = u16(head, wide ? 56 : 44);
  const segments: ProgramSegment[] = [];
  if (count && size >= (wide ? 56 : 32)) {
    const t = await table(phoff, size * count);
    for (let i = 0; i + size <= t.length; i += size) {
      const p = t.subarray(i, i + size);
      if (u32(p, 0) !== 1) continue; // only what is loaded
      const flags = u32(p, wide ? 4 : 24);
      const [offset, address, fileSize, memorySize] = wide ? [8, 16, 32, 40].map((a) => word(p, a)) : [4, 8, 16, 20].map((a) => word(p, a));
      segments.push({ offset, address, fileSize, memorySize, flags: `${flags & 4 ? "r" : "-"}${flags & 2 ? "w" : "-"}${flags & 1 ? "x" : "-"}` });
    }
  }
  const machine = u16(head, 18), kind = u16(head, 16);
  return { format: "ELF", bits: wide ? 64 : 32, machine: MACHINES[machine] ?? `machine ${machine}`, kind: KINDS[kind] ?? `type ${kind}`, entry, segments };
}

export async function readProgram(path: string): Promise<ProgramInfo> {
  const f = await open(path, "r");
  try {
    const at = async (from: number, length: number) => { const b = Buffer.alloc(length); const { bytesRead } = await f.read(b, 0, length, from); return b.subarray(0, bytesRead); };
    return await parse(await at(0, 64), at);
  } finally { await f.close(); }
}

export interface LoadedProgram { path: string; bytes: Buffer; info: ProgramInfo; sha256: string; ms: number }

/** The whole program read from disk into memory. Refused over `max` bytes. It is not run. */
export async function loadProgram(path: string, max: number): Promise<LoadedProgram> {
  const t0 = performance.now();
  const f = await open(path, "r");
  try {
    const st = await f.stat();
    if (!st.isFile()) throw new Error(`${path} is not a plain file.`);
    if (st.size > max) throw new Error(`It is ${st.size} bytes; at most ${max} are loaded into memory at once.`);
    // Look at the header first, so a file that is no program is turned away before it is read.
    const info = await readProgram(path);
    const bytes = await f.readFile();
    return { path, bytes, info, sha256: createHash("sha256").update(bytes).digest("hex"), ms: performance.now() - t0 };
  } finally { await f.close(); }
}
