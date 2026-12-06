// Rubik's Cube solver — Kociemba two-phase algorithm, written from scratch.
// Node 22 runs this file directly (erasable TypeScript syntax only).
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string, faces U R F D L B)
// and writes /output/<id>/solution.txt (moves separated by spaces, half-turn metric).
// Deterministic: the search is bounded by node counts, never by the wall clock.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cubie model. Faces U R F D L B (indices 0..5). A move is face*3 + power:
// power 0 = quarter turn, 1 = half turn, 2 = counter-quarter.
// A transform T means: newCp[to] = oldCp[T.cp[to]], newCo[to] = (oldCo[T.cp[to]] + T.co[to]) % 3,
// and the same pattern for edges with % 2.
type Transform = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

function compose(a: Transform, b: Transform): Transform {
  // Apply a, then b.
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    cp[to] = a.cp[b.cp[to]];
    co[to] = (a.co[b.cp[to]] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = a.ep[b.ep[to]];
    eo[to] = (a.eo[b.ep[to]] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}

const MOVES: Transform[] = [];
for (let f = 0; f < 6; f++) {
  const base: Transform = { cp: BASIC_CP[f], co: BASIC_CO[f], ep: BASIC_EP[f], eo: BASIC_EO[f] };
  const half = compose(base, base);
  MOVES.push(base, half, compose(half, base));
}

const FACES = 'URFDLB';
const MOVE_NAMES: string[] = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + s);
// faceOf[m] and axisOfFace: U/D axis 0, R/L axis 1, F/B axis 2.
const FACE_OF = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];
const AXIS_OF_FACE = [0, 1, 2, 0, 1, 2];
// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ---------------------------------------------------------------------------
// Facelet parsing. Facelet index = face*9 + (row*3 + col), faces U R F D L B.
// Corner positions URF UFL ULB UBR DFR DLF DBL DRB; edge positions
// UR UF UL UB DR DF DL DB FR FL BL BR.
const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

type Cube = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCube(): Cube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function applyMove(c: Cube, m: number): void {
  const t = MOVES[m];
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    cp[to] = c.cp[t.cp[to]];
    co[to] = (c.co[t.cp[to]] + t.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = c.ep[t.ep[to]];
    eo[to] = (c.eo[t.ep[to]] + t.eo[to]) % 2;
  }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}

function cloneCube(c: Cube): Cube {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

function isSolved(c: Cube): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function toFacelets(c: Cube): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

function fromFacelets(s: string): Cube | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const first = s[CORNER_FACELET[i][ori]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === first && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Coordinates. All move tables and pruning tables are generated at startup
// from the definitions above, so the repository ships only this source file.
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const FACT8 = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const FACT4 = [1, 1, 2, 6, 24];

function cnk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// --- phase 1: twist (3^7), flip (2^11), slice (C(12,4) = 495) ---
function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistToCo(t: number, co: number[]): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function flipToEo(f: number, eo: number[]): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = sum % 2;
}
// Slice: index of the 4 E-slice edges' positions among the 12, combinadic,
// numbered so the solved state (E-slice edges at positions 8..11) is 0.
const SLICE_MAX = 494;
function sliceOf(ep: number[]): number {
  let idx = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) {
      k++;
      idx += cnk(i, k);
    }
  }
  return SLICE_MAX - idx;
}
function sliceToEp(s: number, ep: number[]): void {
  const pos: number[] = [];
  let rem = SLICE_MAX - s;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (cnk(n + 1, k) <= rem) n++;
    pos.push(n);
    rem -= cnk(n, k);
  }
  pos.sort((a, b) => a - b);
  let u = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = 8 + pos.indexOf(i);
    else ep[i] = u++;
  }
}

// --- phase 2: corner perm (8!), UD-edge perm (8!), E-slice perm (4!) ---
function permIndexN(p: number[], fact: number[]): number {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * fact[n - 1 - i];
  }
  return idx;
}
function indexToPerm(idx: number, n: number, fact: number[], out: number[]): void {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  for (let i = 0; i < n; i++) {
    const f = fact[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    out[i] = pool.splice(q, 1)[0];
  }
}

// Move tables (built once at startup).
let TWIST_MOVE: Int16Array;
let FLIP_MOVE: Int16Array;
let SLICE_MOVE: Int16Array;
let TWIST_PRUN: Int8Array;
let FLIP_PRUN: Int8Array;
let SLICE_PRUN: Int8Array;
let CP_MOVE: Uint16Array;
let EP_MOVE: Uint16Array;
let SP_MOVE: Uint16Array;
let CP_PRUN: Int8Array;
let EP_PRUN: Int8Array;
let SP_PRUN: Int8Array;

// Per-depth scratch buffers for the twist-based move ordering in searchP1
// (one per recursion depth, so no allocation in the hot loop).
const P1_KEY: Int8Array[] = Array.from({ length: 16 }, () => new Int8Array(18));
const P1_ORDER: Int8Array[] = Array.from({ length: 16 }, () => new Int8Array(18));

// Per-depth scratch buffers for the phase-2 move ordering in searchP2.
const P2_KEY: Int8Array[] = Array.from({ length: 20 }, () => new Int8Array(10));
const P2_ORDER: Int8Array[] = Array.from({ length: 20 }, () => new Int8Array(10));

function buildTables(): void {
  // Twist move table.
  TWIST_MOVE = new Int16Array(2187 * 18);
  {
    const co = new Array<number>(8);
    const nc = new Array<number>(8);
    for (let t = 0; t < 2187; t++) {
      twistToCo(t, co);
      for (let m = 0; m < 18; m++) {
        const mv = MOVES[m];
        for (let to = 0; to < 8; to++) nc[to] = (co[mv.cp[to]] + mv.co[to]) % 3;
        TWIST_MOVE[t * 18 + m] = twistOf(nc);
      }
    }
  }
  // Flip move table.
  FLIP_MOVE = new Int16Array(2048 * 18);
  {
    const eo = new Array<number>(12);
    const ne = new Array<number>(12);
    for (let f = 0; f < 2048; f++) {
      flipToEo(f, eo);
      for (let m = 0; m < 18; m++) {
        const mv = MOVES[m];
        for (let to = 0; to < 12; to++) ne[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2;
        FLIP_MOVE[f * 18 + m] = flipOf(ne);
      }
    }
  }
  // Slice move table.
  SLICE_MOVE = new Int16Array(495 * 18);
  {
    const ep = new Array<number>(12);
    const ne = new Array<number>(12);
    for (let s = 0; s < 495; s++) {
      sliceToEp(s, ep);
      for (let m = 0; m < 18; m++) {
        const mv = MOVES[m];
        for (let to = 0; to < 12; to++) ne[to] = ep[mv.ep[to]];
        SLICE_MOVE[s * 18 + m] = sliceOf(ne);
      }
    }
  }
  // Phase-2 move tables.
  CP_MOVE = new Uint16Array(40320 * 10);
  EP_MOVE = new Uint16Array(40320 * 10);
  SP_MOVE = new Uint16Array(24 * 10);
  {
    const cp = new Array<number>(8);
    const nc = new Array<number>(8);
    for (let v = 0; v < 40320; v++) {
      indexToPerm(v, 8, FACT8, cp);
      for (let k = 0; k < 10; k++) {
        const mv = MOVES[P2_MOVES[k]];
        for (let to = 0; to < 8; to++) nc[to] = cp[mv.cp[to]];
        CP_MOVE[v * 10 + k] = permIndexN(nc, FACT8);
      }
    }
    const ep8 = new Array<number>(8);
    const ne8 = new Array<number>(8);
    for (let v = 0; v < 40320; v++) {
      indexToPerm(v, 8, FACT8, ep8);
      for (let k = 0; k < 10; k++) {
        const mv = MOVES[P2_MOVES[k]];
        for (let to = 0; to < 8; to++) ne8[to] = ep8[mv.ep[to]];
        EP_MOVE[v * 10 + k] = permIndexN(ne8, FACT8);
      }
    }
    const sp = new Array<number>(4);
    const ns = new Array<number>(4);
    for (let v = 0; v < 24; v++) {
      indexToPerm(v, 4, FACT4, sp);
      for (let k = 0; k < 10; k++) {
        const mv = MOVES[P2_MOVES[k]];
        for (let to = 0; to < 4; to++) ns[to] = sp[mv.ep[8 + to] - 8];
        SP_MOVE[v * 10 + k] = permIndexN(ns, FACT4);
      }
    }
  }
  // Pruning tables by BFS from the solved coordinate.
  const bfs = (size: number, move: { length: number }, moves: number[], stride: number): Int8Array => {
    const prun = new Int8Array(size).fill(-1);
    prun[0] = 0;
    const queue = [0];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const d = prun[cur];
      for (let k = 0; k < moves.length; k++) {
        const nxt = (move as unknown as { [k: number]: number })[cur * stride + moves[k]];
        if (prun[nxt] < 0) {
          prun[nxt] = d + 1;
          queue.push(nxt);
        }
      }
    }
    return prun;
  };
  TWIST_PRUN = bfs(2187, TWIST_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], 18);
  FLIP_PRUN = bfs(2048, FLIP_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], 18);
  SLICE_PRUN = bfs(495, SLICE_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], 18);
  CP_PRUN = bfs(40320, CP_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 10);
  EP_PRUN = bfs(40320, EP_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 10);
  SP_PRUN = bfs(24, SP_MOVE, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 10);
}

// ---------------------------------------------------------------------------
// IDA* search. Node caps make the work deterministic (never clock-based).
type SearchCtx = { nodes: number; cap: number; aborted: boolean };

function h1(tw: number, fl: number, sl: number): number {
  const a = TWIST_PRUN[tw];
  const b = FLIP_PRUN[fl];
  const c = SLICE_PRUN[sl];
  return a > b ? (a > c ? a : c) : b > c ? b : c;
}
function h2(cp: number, ep: number, sp: number): number {
  const a = CP_PRUN[cp];
  const b = EP_PRUN[ep];
  const c = SP_PRUN[sp];
  return a > b ? (a > c ? a : c) : b > c ? b : c;
}

// Dive phase-1: single DFS to maxDepth, recording the first solutions found
// at ANY depth <= maxDepth (not exactly maxDepth). This avoids the cost of
// proving that no solution exists at shallower depths.
function searchP1Dive(
  tw: number, fl: number, sl: number,
  depth: number, maxDepth: number,
  prevFace: number, prevAxis: number, prevPrevFace: number,
  path: number[], out: number[][], ctx: SearchCtx, limit: number,
): void {
  ctx.nodes++;
  if (ctx.nodes > ctx.cap || out.length >= limit) { ctx.aborted = true; return; }
  if (tw === 0 && fl === 0 && sl === 0) {
    if (depth > 0) out.push(path.slice());
    return;
  }
  if (depth === maxDepth) return;
  if (depth + h1(tw, fl, sl) > maxDepth) return;
  // Best-first move order, as in searchP1.
  const hv: number[] = new Array<number>(18);
  for (let m = 0; m < 18; m++) {
    hv[m] = h1(TWIST_MOVE[tw * 18 + m], FLIP_MOVE[fl * 18 + m], SLICE_MOVE[sl * 18 + m]);
  }
  let used = 0;
  for (let n = 0; n < 18; n++) {
    let bm = -1;
    let bh = 99;
    for (let m = 0; m < 18; m++) {
      if (used & (1 << m)) continue;
      if (hv[m] < bh) { bh = hv[m]; bm = m; }
    }
    used |= 1 << bm;
    const m = bm;
    if (depth + 1 + bh > maxDepth) continue;
    const face = FACE_OF[m];
    if (face === prevFace) continue;
    const axis = AXIS_OF_FACE[face];
    if (prevFace >= 0 && axis === prevAxis) {
      const opp = (prevFace + 3) % 6;
      if (prevPrevFace === opp) continue;
    }
    path.push(m);
    searchP1Dive(
      TWIST_MOVE[tw * 18 + m], FLIP_MOVE[fl * 18 + m], SLICE_MOVE[sl * 18 + m],
      depth + 1, maxDepth, face, axis, prevFace, path, out, ctx, limit,
    );
    path.pop();
    if (ctx.aborted || out.length >= limit) return;
  }
}

// Enumerate phase-1 solutions of exactly maxDepth. Appends move arrays to `out`
// until out.length reaches limit or ctx.cap nodes are spent.
// Enumerate phase-1 solutions of exactly maxDepth, invoking onSolution for
// each one found (in DFS order). If onSolution returns true, the search
// stops immediately. Returns true if stopped early by the callback.
function searchP1(
  tw: number, fl: number, sl: number,
  depth: number, maxDepth: number,
  prevFace: number, prevAxis: number, prevPrevFace: number,
  path: number[], ctx: SearchCtx,
  onSolution: (path: number[]) => boolean,
  orderMode = 0,
): boolean {
  ctx.nodes++;
  if (ctx.nodes > ctx.cap) { ctx.aborted = true; return false; }
  if (depth === maxDepth) {
    if (tw === 0 && fl === 0 && sl === 0) return onSolution(path);
    return false;
  }
  if (depth + h1(tw, fl, sl) > maxDepth) return false;
  // Move order: sort by the successor heuristic with a counting sort over
  // per-depth scratch buffers. Mode 0 sorts by the full h1 of the successor
  // (best guidance); mode 1 sorts by the twist value only (a different
  // exploration order). key[m] is reused for the prune below.
  const key = P1_KEY[depth];
  const order = P1_ORDER[depth];
  for (let m = 0; m < 18; m++) {
    key[m] = orderMode === 0
      ? h1(TWIST_MOVE[tw * 18 + m], FLIP_MOVE[fl * 18 + m], SLICE_MOVE[sl * 18 + m])
      : TWIST_PRUN[TWIST_MOVE[tw * 18 + m]];
  }
  const vmax = orderMode === 0 ? 13 : 6;
  let idx = 0;
  for (let v = 0; v <= vmax; v++) {
    for (let m = 0; m < 18; m++) {
      if (key[m] === v) order[idx++] = m;
    }
  }
  for (let n = 0; n < 18; n++) {
    const m = order[n];
    // key[m] is a valid lower bound (max(twist, flip) in mode 0, twist in
    // mode 1), so it is safe to prune with it directly.
    if (depth + 1 + key[m] > maxDepth) continue;
    const face = FACE_OF[m];
    if (face === prevFace) continue;
    const axis = AXIS_OF_FACE[face];
    if (prevFace >= 0 && axis === prevAxis) {
      const opp = (prevFace + 3) % 6;
      if (prevPrevFace === opp) continue;
    }
    path.push(m);
    const stop = searchP1(
      TWIST_MOVE[tw * 18 + m], FLIP_MOVE[fl * 18 + m], SLICE_MOVE[sl * 18 + m],
      depth + 1, maxDepth, face, axis, prevFace, path, ctx, onSolution, orderMode,
    );
    path.pop();
    if (stop || ctx.aborted) return stop;
  }
  return false;
}

// Find the shortest phase-2 solution for the cube given by coords, with total
// depth at most `limit`. Returns the move list or null.
function searchP2(
  cp: number, ep: number, sp: number,
  depth: number, maxDepth: number,
  prevFace: number, prevAxis: number, prevPrevFace: number,
  path: number[], ctx: SearchCtx,
): boolean {
  ctx.nodes++;
  if (ctx.nodes > ctx.cap) { ctx.aborted = true; return false; }
  if (depth === maxDepth) return cp === 0 && ep === 0 && sp === 0;
  if (depth + h2(cp, ep, sp) > maxDepth) return false;
  // Try moves best-first: order by the heuristic of the successor state
  // with a counting sort over per-depth scratch buffers, so the dive heads
  // toward the goal without a costly allocation or full sort.
  const key = P2_KEY[depth];
  const order = P2_ORDER[depth];
  for (let k = 0; k < 10; k++) {
    key[k] = h2(CP_MOVE[cp * 10 + k], EP_MOVE[ep * 10 + k], SP_MOVE[sp * 10 + k]);
  }
  let idx = 0;
  for (let v = 0; v <= 13; v++) {
    for (let k = 0; k < 10; k++) {
      if (key[k] === v) order[idx++] = k;
    }
  }
  for (let n = 0; n < 10; n++) {
    const k = order[n];
    if (depth + 1 + key[k] > maxDepth) continue;
    const m = P2_MOVES[k];
    const face = FACE_OF[m];
    if (face === prevFace) continue;
    const axis = AXIS_OF_FACE[face];
    if (prevFace >= 0 && axis === prevAxis) {
      const opp = (prevFace + 3) % 6;
      if (prevPrevFace === opp) continue;
    }
    path.push(m);
    if (
      searchP2(
        CP_MOVE[cp * 10 + k], EP_MOVE[ep * 10 + k], SP_MOVE[sp * 10 + k],
        depth + 1, maxDepth, face, axis, prevFace, path, ctx,
      )
    ) return true;
    path.pop();
    if (ctx.aborted) return false;
  }
  return false;
}

function solvePhase2(c: Cube, maxDepth: number, ctx: SearchCtx): number[] | null {
  const cp = permIndexN(c.cp, FACT8);
  const ep = permIndexN(c.ep.slice(0, 8), FACT8);
  const sp = permIndexN(c.ep.slice(8).map((e) => e - 8), FACT4);
  // Single depth-first dive to the first solution within maxDepth. Iterative
  // deepening wastes most of its time proving no shorter solution exists;
  // the outer loop tightens maxDepth as the best total improves.
  if (maxDepth < h2(cp, ep, sp)) return null;
  const path: number[] = [];
  const ok = searchP2(cp, ep, sp, 0, maxDepth, -1, -1, -1, path, ctx);
  return ok ? path : null;
}

// ---------------------------------------------------------------------------
// Whole-cube solve.
function solveCube(cube: Cube): number[] {
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const h = h1(tw0, fl0, sl0);

  let best: number[] | null = null;
  let nodesUsed = 0;
  let NODE_BUDGET = 7000000;
  const DBG = !!process.env.MAKEFUN_SOLVE_DEBUG;

  // Lazy streaming phase-1 enumeration: for each prefix found (in DFS
  // order), immediately run a first-solution phase-2 dive that only accepts
  // a strictly better total. This avoids enumerating all prefixes at a
  // depth before testing any of them; a good prefix is usually found after
  // a few dozen cheap failed phase-2 tests.
  const tryDepth = (d1: number, enumNodeCap: number, orderMode = 0, maxTests = 120): void => {
    const ctx: SearchCtx = { nodes: 0, cap: enumNodeCap, aborted: false };
    let tested = 0;
    const onSolution = (path: number[]): boolean => {
      if (nodesUsed >= NODE_BUDGET) return true;
      if (best !== null && best.length <= 19) return true;
      tested++;
      if (tested > maxTests) return true;
      const limit = best === null ? 22 - d1 : best.length - d1 - 1;
      const c1 = cloneCube(cube);
      for (const m of path) applyMove(c1, m);
      const cp = permIndexN(c1.cp, FACT8);
      const ep = permIndexN(c1.ep.slice(0, 8), FACT8);
      const sp = permIndexN(c1.ep.slice(8).map((e) => e - 8), FACT4);
      const h2v = h2(cp, ep, sp);
      if (limit < h2v) return false;
      const ctx2: SearchCtx = { nodes: 0, cap: Math.min(400000, NODE_BUDGET - nodesUsed), aborted: false };
      if (ctx2.cap <= 0) return true;
      const s2 = solvePhase2(c1, limit, ctx2);
      nodesUsed += ctx2.nodes;
      if (s2 !== null) {
        const total = path.concat(s2);
        if (best === null || total.length < best.length) best = total;
      }
      return false;
    };
    searchP1(tw0, fl0, sl0, 0, d1, -1, -1, -1, [], ctx, onSolution, orderMode);
    nodesUsed += ctx.nodes;
    if (DBG) console.log(`  [dbg] d1=${d1} mode${orderMode} tested=${tested} enumNodes=${ctx.nodes} aborted=${ctx.aborted} nodesUsed=${nodesUsed} best=${best === null ? 'NONE' : best.length}`);
  };

  // Depth order: minimal depth first (cheap, best for easy cubes), then
  // 11 and 10 where good prefixes live for hard cubes, then 12.
  const depths: number[] = [];
  depths.push(h);
  if (11 > h) depths.push(11);
  if (10 > h && 10 !== 11) depths.push(10);
  if (12 > h) depths.push(12);
  for (const d1 of depths) {
    if (nodesUsed >= NODE_BUDGET) break;
    if (best !== null && best.length <= 19) break;
    const cap = Math.min(d1 === 10 ? 5000000 : d1 === 11 ? 4000000 : 1000000, NODE_BUDGET - nodesUsed);
    if (cap <= 0) break;
    tryDepth(d1, cap, 0, 150);
  }
  // If still nothing, retry depth 11 with the twist-only move order,
  // giving it a fresh slice of budget so it can actually run.
  if (best === null) {
    NODE_BUDGET = nodesUsed + 3000000;
    tryDepth(11, 3000000, 1, 150);
  }
  // Guaranteed fallback: first phase-1 solution, then first phase-2 solution.
  if (best === null) {
    for (let d1 = h; d1 <= 12 && best === null; d1++) {
      const c3: SearchCtx = { nodes: 0, cap: 3000000, aborted: false };
      let found: number[] | null = null;
      searchP1(tw0, fl0, sl0, 0, d1, -1, -1, -1, [], c3, (p) => { found = p.slice(); return true; }, 0);
      if (found !== null) {
        const c1 = cloneCube(cube);
        for (const m of found) applyMove(c1, m);
        const ctx2: SearchCtx = { nodes: 0, cap: 5000000, aborted: false };
        const s2 = solvePhase2(c1, 18, ctx2);
        if (s2 !== null) best = found.concat(s2);
      }
    }
  }
  if (best === null) throw new Error('no solution found');
  return best;
}

// ---------------------------------------------------------------------------
// Entry point.
function main(): void {
  buildTables();
    const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  for (const id of ids) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(facelets);
    if (cube === null) throw new Error(`instance ${id}: cube.txt names no cube`);
    const moves = solveCube(cube);
    const check = cloneCube(cube);
    for (const m of moves) applyMove(check, m);
    if (!isSolved(check)) throw new Error(`instance ${id}: solution does not solve the cube`);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
}

// Debug diagnostics (MAKEFUN_DEBUG=1): table sanity + phase-1 probe on i001.
function debug(): void {
  buildTables();
  const stat = (name: string, a: { length: number }, maxv: number): void => {
    let neg = 0;
    let mx = -1;
    for (let i = 0; i < a.length; i++) {
      const v = (a as unknown as number[])[i];
      if (v < 0) neg++;
      if (v > mx) mx = v;
    }
    console.log(`${name}: size=${a.length} max=${mx} unreached=${neg} (expect max ${maxv})`);
  };
  stat('TWIST_PRUN', TWIST_PRUN, 6);
  stat('FLIP_PRUN', FLIP_PRUN, 6);
  stat('SLICE_PRUN', SLICE_PRUN, 6);
  stat('CP_PRUN', CP_PRUN, 18);
  stat('EP_PRUN', EP_PRUN, 18);
  stat('SP_PRUN', SP_PRUN, 18);
  // Coordinate encode/decode round-trips.
  let rt = true;
  for (let t = 0; t < 2187; t++) { const co = new Array<number>(8); twistToCo(t, co); if (twistOf(co) !== t) rt = false; }
  for (let f = 0; f < 2048; f++) { const eo = new Array<number>(12); flipToEo(f, eo); if (flipOf(eo) !== f) rt = false; }
  for (let s = 0; s < 495; s++) { const ep = new Array<number>(12); sliceToEp(s, ep); if (sliceOf(ep) !== s) rt = false; }
  for (let v = 0; v < 40320; v += 37) {
    const p = new Array<number>(8); indexToPerm(v, 8, FACT8, p);
    if (permIndexN(p, FACT8) !== v) rt = false;
    const q = new Array<number>(4); indexToPerm(v % 24, 4, FACT4, q);
    if (permIndexN(q, FACT4) !== v % 24) rt = false;
  }
  console.log('coordinate round-trips OK:', rt);
  let ok = true;
  for (let t = 0; t < 2187; t += 37) {
    for (let m = 0; m < 18; m += 5) {
      const inv = (m % 3 === 0) ? m + 2 : (m % 3 === 2) ? m - 2 : m;
      if (TWIST_MOVE[TWIST_MOVE[t * 18 + m] * 18 + inv] !== t) ok = false;
    }
  }
  for (let f = 0; f < 2048; f += 31) {
    for (let m = 0; m < 18; m += 5) {
      const inv = (m % 3 === 0) ? m + 2 : (m % 3 === 2) ? m - 2 : m;
      if (FLIP_MOVE[FLIP_MOVE[f * 18 + m] * 18 + inv] !== f) ok = false;
    }
  }
  for (let s = 0; s < 495; s += 7) {
    for (let m = 0; m < 18; m += 5) {
      const inv = (m % 3 === 0) ? m + 2 : (m % 3 === 2) ? m - 2 : m;
      if (SLICE_MOVE[SLICE_MOVE[s * 18 + m] * 18 + inv] !== s) ok = false;
    }
  }
  console.log('move then inverse returns coordinates:', ok);
  // Face-turn 4x = identity, and U then U' = identity.
  const c = solvedCube();
  for (let f = 0; f < 6; f++) {
    const d = solvedCube();
    for (let k = 0; k < 4; k++) applyMove(d, f * 3);
    if (!isSolved(d)) console.log('FAIL: face', f, 'x4 not identity');
  }
  const e = solvedCube();
  applyMove(e, 0);
  applyMove(e, 2);
  console.log("U then U' is identity:", isSolved(e));
  // i001 probe.
  const s = readFileSync(join(process.env.MAKEFUN_INPUT_DIR ?? '/input', 'i001', 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(s);
  if (cube === null) { console.log('i001 parse FAILED'); return; }
  const tw = twistOf(cube.co);
  const fl = flipOf(cube.eo);
  const sl = sliceOf(cube.ep);
  console.log('i001 coords twist/flip/slice:', tw, fl, sl, 'h1:', h1(tw, fl, sl));
  for (let d = h1(tw, fl, sl); d <= 12; d++) {
    const ctx: SearchCtx = { nodes: 0, cap: 2000000, aborted: false };
    const sols: number[][] = [];
    searchP1(tw, fl, sl, 0, d, -1, -1, -1, [], ctx, (p) => { sols.push(p.slice()); return sols.length >= 3; }, 0);
    console.log(`phase1 depth ${d}: solutions=${sols.length} nodes=${ctx.nodes} aborted=${ctx.aborted}`);
    if (sols.length > 0) {
      console.log('  first:', sols[0].map((m) => MOVE_NAMES[m]).join(' '));
      const c1 = cloneCube(cube);
      for (const m of sols[0]) applyMove(c1, m);
      const cp = permIndexN(c1.cp, FACT8);
      const ep = permIndexN(c1.ep.slice(0, 8), FACT8);
      const sp = permIndexN(c1.ep.slice(8).map((x) => x - 8), FACT4);
      console.log('  after p1: co sum', c1.co.reduce((a, b) => a + b, 0), 'eo sum', c1.eo.reduce((a, b) => a + b, 0), 'slice edges in place:', [8, 9, 10, 11].every((p) => c1.ep[p] >= 8), 'h2:', h2(cp, ep, sp));
      const ctx2: SearchCtx = { nodes: 0, cap: 100000000, aborted: false };
      const s2 = solvePhase2(c1, 18, ctx2);
      console.log('  phase2:', s2 === null ? 'NONE' : `${s2.length} moves, nodes=${ctx2.nodes} aborted=${ctx2.aborted}`, s2 === null ? '' : s2.map((m) => MOVE_NAMES[m]).join(' '));
      break;
    }
  }
  // Experiment: take the house baseline's own 22-move solution for i001 and
  // find its phase-1 prefix (first point where the cube enters subgroup H),
  // then run MY phase-2 on that state with the exact remaining length.
  const baseSol = readFileSync('/tmp/base-out/i001/solution.txt', 'utf8').trim().split(/\s+/);
  console.log('baseline i001 solution:', baseSol.length, 'moves');
  const bCube = cloneCube(cube);
  let p1len = -1;
  for (let i = 0; i < baseSol.length; i++) {
    const mi = MOVE_NAMES.indexOf(baseSol[i]);
    applyMove(bCube, mi);
    const inH = bCube.co.reduce((a, b) => a + b, 0) === 0 &&
      bCube.eo.reduce((a, b) => a + b, 0) === 0 &&
      [8, 9, 10, 11].every((p) => bCube.ep[p] >= 8);
    if (inH) { p1len = i + 1; break; }
  }
  console.log('baseline phase-1 prefix length:', p1len, 'remaining:', baseSol.length - p1len);
  if (p1len > 0) {
    const cp = permIndexN(bCube.cp, FACT8);
    const ep = permIndexN(bCube.ep.slice(0, 8), FACT8);
    const sp = permIndexN(bCube.ep.slice(8).map((x) => x - 8), FACT4);
    console.log('baseline prefix state h2:', h2(cp, ep, sp));
    const ctx3: SearchCtx = { nodes: 0, cap: 100000000, aborted: false };
    const s2b = solvePhase2(bCube, baseSol.length - p1len, ctx3);
    console.log('my phase2 on baseline prefix:', s2b === null ? 'NONE' : `${s2b.length} moves, nodes=${ctx3.nodes} aborted=${ctx3.aborted}`, s2b === null ? '' : s2b.map((m) => MOVE_NAMES[m]).join(' '));
  }
}

export {
  MOVES, MOVE_NAMES, solvedCube, cloneCube, applyMove, isSolved,
  fromFacelets, toFacelets, twistOf, flipOf, sliceOf,
  buildTables, solveCube, main,
  twistToCo, flipToEo, sliceToEp, indexToPerm, permIndexN,
  TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CP_MOVE, EP_MOVE, SP_MOVE,
  P2_MOVES, FACT8, FACT4, searchP1, searchP1Dive, h1, h2, solvePhase2,
};

if (process.env.MAKEFUN_DEBUG) {
  debug();
} else if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
