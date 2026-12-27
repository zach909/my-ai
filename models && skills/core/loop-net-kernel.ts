/**
 * The loop network's two sums (LoopMath in loop-net.ts) for teaching it: the same arithmetic in WebAssembly, eight numbers
 * at a time. The module is written byte by byte here, as in open-model/kernel.ts; no toolchain and nothing from outside.
 *
 * One memory is shared by all threads: the weights first, then for every thread its gradient and its room to work in.
 */
import type { LoopMath } from "./loop-net.js";
import { name, section, sleb, uleb, vec } from "./open-model/kernel.js";

const I32 = 0x7f, V128 = 0x7b, LOOP = 0x03, END = 0x0b, BR_IF = 0x0d, EMPTY = 0x40, GET = 0x20, SET = 0x21, CONST = 0x41, ADD = 0x6a, LT = 0x49, F32_LOAD = 0x2a, F32_STORE = 0x38, F32_ADD = 0x92;
const simd = (op: number, ...rest: number[]): number[] => [0xfd, ...uleb(op), ...rest];
const LOAD = (offset: number): number[] => simd(0x00, 2, ...uleb(offset)), STORE = (offset: number): number[] => simd(0x0b, 2, ...uleb(offset));
const SPLAT = simd(0x13), LANE = (l: number): number[] => simd(0x1f, l), VADD = simd(0xe4), VMUL = simd(0xe6);
const get = (i: number): number[] => [GET, i], set = (i: number): number[] => [SET, i];
const more = (i: number, by: number[]): number[] => [...get(i), ...by, ADD, ...set(i)], num = (n: number): number[] => [CONST, ...sleb(n)];
const at = (base: number, k: number): number[] => [...get(base), ...get(k), ADD];
/** `body` again while local i, going up by `by`, is under local `end`. */
const again = (i: number, by: number, end: number, body: number[]): number[] => [...num(0), ...set(i), LOOP, EMPTY, ...body, ...more(i, num(by)), ...get(i), ...get(end), LT, BR_IF, 0, END];

function moduleBytes(): Uint8Array<ArrayBuffer> {
  // pull(0 w, 1 x, 2 y, 3 rows, 4 bytes a row)   5 r, 6 k   7 and 8 the running sums
  const zero = simd(0x0c, ...new Array<number>(16).fill(0));
  const pull = again(5, 1, 3, [
    ...zero, ...set(7), ...zero, ...set(8),
    ...again(6, 32, 4, [0, 16].flatMap((o, i) => [...at(0, 6), ...LOAD(o), ...at(1, 6), ...LOAD(o), ...VMUL, ...get(7 + i), ...VADD, ...set(7 + i)])),
    ...get(7), ...get(8), ...VADD, ...set(7),
    ...get(2), ...get(7), ...LANE(0), ...get(7), ...LANE(1), F32_ADD, ...get(7), ...LANE(2), F32_ADD, ...get(7), ...LANE(3), F32_ADD, F32_STORE, 2, 0,
    ...more(0, get(4)), ...more(2, num(4)),
  ]);
  // push(0 g, 1 w, 2 d, 3 x, 4 back, 5 rows, 6 bytes a row)   7 r, 8 k   9 d[r] four times
  const push = again(7, 1, 5, [
    ...get(2), F32_LOAD, 2, 0, ...SPLAT, ...set(9),
    ...again(8, 32, 6, [0, 16].flatMap((o) => [[0, 3], [4, 1]].flatMap(([to, from]) => [...at(to, 8), ...at(to, 8), ...LOAD(o), ...get(9), ...at(from, 8), ...LOAD(o), ...VMUL, ...VADD, ...STORE(o)]))),
    ...more(0, get(6)), ...more(1, get(6)), ...more(2, num(4)),
  ]);
  const func = (locals: number[][], body: number[]): number[] => { const b = [...vec(locals), ...body, END]; return [...uleb(b.length), ...b]; };
  const type = (n: number): number[] => [0x60, ...vec(new Array<number[]>(n).fill([I32])), 0];
  return new Uint8Array([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vec([type(5), type(7)])),
    ...section(2, vec([[...name("env"), ...name("mem"), 2, 3, 1, ...uleb(65536)]])),
    ...section(3, vec([[0], [1]])),
    ...section(7, vec([[...name("pull"), 0, 0], [...name("push"), 0, 1]])),
    ...section(10, vec([func([[2, I32], [2, V128]], pull), func([[2, I32], [1, V128]], push)])),
  ]);
}

const PAGE = 65536, ROOM = 32 << 20;
const whole = (bytes: number): number => Math.ceil(bytes / 16) * 16;

/** The shared memory for `threads` threads and `weights` weights. */
export function loopMemory(weights: number, threads: number): WebAssembly.Memory {
  return new WebAssembly.Memory({ initial: Math.ceil((whole(weights * 4) * (1 + threads) + threads * ROOM) / PAGE), maximum: 65536, shared: true });
}
/** The weights, and for thread `i` its gradient and its sums. Every row has to be a multiple of eight numbers long. */
export function loopKernel(memory: WebAssembly.Memory, weights: number, threads: number, i: number): { w: Float32Array; g: Float32Array; math: LoopMath } {
  const { pull, push } = new WebAssembly.Instance(new WebAssembly.Module(moduleBytes()), { env: { mem: memory } }).exports as Record<string, (...a: number[]) => void>;
  const size = whole(weights * 4), from = size * (1 + threads) + i * ROOM, a = (x: Float32Array, k: number): number => x.byteOffset + k * 4;
  let next = from;
  const right = (n: number): void => { if (n % 8) throw new Error("the kernel needs rows of a multiple of eight numbers"); };
  return {
    w: new Float32Array(memory.buffer, 0, weights), g: new Float32Array(memory.buffer, size * (1 + i), weights),
    math: {
      again() { next = from; },
      make(n) {
        const here = next;
        if ((next += whole(n * 4)) > from + ROOM) throw new Error("this lesson is too long");
        return new Float32Array(memory.buffer, here, n).fill(0);
      },
      pull(w, wi, x, xi, y, yi, rows, n) { right(n); pull(a(w, wi), a(x, xi), a(y, yi), rows, n * 4); },
      push(g, w, wi, d, di, x, xi, back, bi, rows, n) { right(n); push(a(g, wi), a(w, wi), a(d, di), a(x, xi), a(back, bi), rows, n * 4); },
    },
  };
}
