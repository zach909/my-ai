/**
 * The thinking-power ladder of solids (owner, 2026-12-18: "make 5 perfect solids correspond to thinking power,
 * neurons amount", "more sides more power", then his chart of the Platonic solids with their dual, truncated,
 * rectified, snubbed, rectified x2 and rectified-then-truncated forms). Those 35 pictures are 18 different shapes:
 * the 5 Platonic solids and the 13 Archimedean solids (the rest repeat, such as the rectified tetrahedron, which is
 * the octahedron). They are ordered by faces, and by corners where the faces tie. The more neurons a turn runs, the
 * further up it goes: 0 is the tetrahedron, 17 the snub dodecahedron.
 *
 * Plain numbers, worked out here from each solid's corner coordinates; the edges join the closest corners (every
 * edge of these solids is the same length). Used by the chat's thinking icon (interface/thinking-icon.ts) and the
 * top bar icon (scripts/tray/icon.mjs, from the built dist/ copy).
 */

export interface Solid {
  name: string;
  /** Which of the owner's chart rows it is, e.g. "truncated cube"; the Platonic ones say "Platonic". */
  from: string;
  faces: number;
  /** Corners, scaled so the farthest is 1 from the centre. */
  vertices: number[][];
  /** Pairs of corner indexes. */
  edges: number[][];
}

const PHI = (1 + Math.sqrt(5)) / 2;
const R2 = Math.SQRT2;

type V = number[];
const EVEN: number[][] = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
const ODD: number[][] = [[0, 2, 1], [2, 1, 0], [1, 0, 2]];

/** Every sign choice of v (a zero keeps one sign), filtered by `keep(plusCount)` when given. */
function signed(v: V, keep?: (plus: number) => boolean): V[] {
  const out: V[] = [];
  for (let m = 0; m < 8; m++) {
    const w = v.map((x, k) => ((m >> k) & 1 ? -x : x));
    if (v.some((x, k) => x === 0 && (m >> k) & 1)) continue;
    const plus = w.filter((x) => x > 0).length;
    if (!keep || keep(plus)) out.push(w);
  }
  return out;
}
const permute = (v: V, perms: number[][]): V[] => perms.map((p) => p.map((i) => v[i]));
const evenPerms = (vs: V[], keep?: (plus: number) => boolean): V[] => vs.flatMap((v) => permute(v, EVEN).flatMap((w) => signed(w, keep)));
const allPerms = (vs: V[], keep?: (plus: number) => boolean): V[] => vs.flatMap((v) => permute(v, [...EVEN, ...ODD]).flatMap((w) => signed(w, keep)));

function unique(vs: V[]): V[] {
  const seen = new Set<string>();
  return vs.filter((v) => { const k = v.map((x) => x.toFixed(6)).join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}

function solid(name: string, from: string, faces: number, raw: V[]): Solid {
  const pts = unique(raw);
  const far = Math.max(...pts.map((v) => Math.hypot(...v)));
  const vertices = pts.map((v) => v.map((x) => x / far));
  const d = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let best = Infinity;
  for (let i = 0; i < vertices.length; i++) for (let j = i + 1; j < vertices.length; j++) best = Math.min(best, d(vertices[i], vertices[j]));
  const edges: number[][] = [];
  for (let i = 0; i < vertices.length; i++) for (let j = i + 1; j < vertices.length; j++) if (d(vertices[i], vertices[j]) < best * 1.001) edges.push([i, j]);
  return { name, from, faces, vertices, edges };
}

// The snub cube's tribonacci constant, and the snub dodecahedron's numbers (Wikipedia's coordinates).
const T = (1 + Math.cbrt(19 + 3 * Math.sqrt(33)) + Math.cbrt(19 - 3 * Math.sqrt(33))) / 3;
const XI = Math.cbrt(PHI / 2 + Math.sqrt(PHI - 5 / 27) / 2) + Math.cbrt(PHI / 2 - Math.sqrt(PHI - 5 / 27) / 2);
const A = XI - 1 / XI;
const B = XI * PHI + PHI * PHI + PHI / XI;
const evenPlus = (p: number) => p % 2 === 0;
const oddPlus = (p: number) => p % 2 === 1;
/** The four sign choices of v that flip an even number of its numbers (one hand of a snub solid). */
const evenFlips = (v: V): V[] => [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]].map((f) => v.map((x, k) => x * f[k]));

/** Fewest faces (least thinking power) first. */
export const SOLIDS: Solid[] = [
  solid('tetrahedron', 'Platonic', 4, signed([1, 1, 1], (p) => p % 2 === 1)),
  solid('cube', 'Platonic', 6, signed([1, 1, 1])),
  solid('octahedron', 'Platonic', 8, allPerms([[1, 0, 0]])),
  solid('truncated tetrahedron', 'truncated tetrahedron', 8, allPerms([[3, 1, 1]], (p) => p % 2 === 1)),
  solid('dodecahedron', 'Platonic', 12, [...signed([1, 1, 1]), ...evenPerms([[0, 1 / PHI, PHI]])]),
  solid('cuboctahedron', 'rectified cube', 14, allPerms([[1, 1, 0]])),
  solid('truncated cube', 'truncated cube', 14, allPerms([[R2 - 1, 1, 1]])),
  solid('truncated octahedron', 'truncated octahedron', 14, allPerms([[0, 1, 2]])),
  solid('icosahedron', 'Platonic', 20, evenPerms([[0, 1, PHI]])),
  solid('rhombicuboctahedron', 'rectified x2 cube', 26, allPerms([[1, 1, 1 + R2]])),
  solid('truncated cuboctahedron', 'rectified, then truncated cube', 26, allPerms([[1, 1 + R2, 1 + 2 * R2]])),
  solid('icosidodecahedron', 'rectified dodecahedron', 32, evenPerms([[0, 0, PHI], [0.5, PHI / 2, (PHI * PHI) / 2]])),
  solid('truncated dodecahedron', 'truncated dodecahedron', 32, evenPerms([[0, 1 / PHI, 2 + PHI], [1 / PHI, PHI, 2 * PHI], [PHI, 2, PHI + 1]])),
  solid('truncated icosahedron', 'truncated icosahedron', 32, evenPerms([[0, 1, 3 * PHI], [1, 2 + PHI, 2 * PHI], [PHI, 2, PHI ** 3]])),
  solid('snub cube', 'snubbed cube', 38, [
    ...[[1, 1 / T, T]].flatMap((v) => permute(v, EVEN).flatMap((w) => signed(w, evenPlus))),
    ...[[1, 1 / T, T]].flatMap((v) => permute(v, ODD).flatMap((w) => signed(w, oddPlus))),
  ]),
  solid('rhombicosidodecahedron', 'rectified x2 dodecahedron', 62, evenPerms([[1, 1, PHI ** 3], [PHI * PHI, PHI, 2 * PHI], [2 + PHI, 0, PHI * PHI]])),
  solid('truncated icosidodecahedron', 'rectified, then truncated dodecahedron', 62, evenPerms([
    [1 / PHI, 1 / PHI, 3 + PHI], [2 / PHI, PHI, 1 + 2 * PHI], [1 / PHI, PHI * PHI, -1 + 3 * PHI], [2 * PHI - 1, 2, 2 + PHI], [PHI, 3, 2 * PHI],
  ])),
  solid('snub dodecahedron', 'snubbed dodecahedron', 92, ([
    [2 * A, 2, 2 * B],
    [A + B / PHI + PHI, -A * PHI + B + 1 / PHI, A / PHI + B * PHI - 1],
    [A + B / PHI - PHI, A * PHI - B + 1 / PHI, A / PHI + B * PHI + 1],
    [-A / PHI + B * PHI + 1, -A + B / PHI - PHI, A * PHI + B - 1 / PHI],
    [-A / PHI + B * PHI - 1, A - B / PHI - PHI, A * PHI + B + 1 / PHI],
  ].flatMap((v) => permute(v, EVEN).flatMap((w) => evenFlips(w))))),
];

/** Which rung a turn shows: the Neurons dial (0 to 100) spread over the 18 solids; Instant is the tetrahedron. Pure. */
export function solidLevel(neurons: number | null | undefined, instant = false): number {
  if (instant) return 0;
  const n = typeof neurons === 'number' && Number.isFinite(neurons) ? Math.max(0, Math.min(100, neurons)) : 50;
  return Math.min(SOLIDS.length - 1, Math.floor((n * SOLIDS.length) / 101));
}
