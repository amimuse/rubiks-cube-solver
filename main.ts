// ===================== 可调确定性预算参数 =====================
const ENGINE1_NODES = 2_000_000;   // Engine 1: 35MB大表 6轴 Two-Phase 每方向节点预算
const ENGINE2_TOP_K = 600;         // Engine 2: 35MB大表加持 Priority Sandwich (|Y|<=3) 前K候选
const ENGINE2_NODES = 16_000;      // Engine 2: 每个 Sandwich 候选节点预算
const ENGINE3_D6_LEAVES = 800_000; // Engine 3: MITM d_X=6 每方向叶子预算 (cPos/ePos极速版)
const ENGINE4_OPT_NODES = 3_000_000; // Engine 4: 3轴联合大表最优直搜 (仅 lim<=15)

// ===================== 基础常量 =====================
const FACE_CHARS = "URFDLB";
const POW_CHARS = ["", "2", "'"];
const OPP_FACE = new Int8Array([3, 4, 5, 0, 1, 2]);
const INV_MOVE = new Int8Array(18);
const MOVE_NAMES: string[] = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    INV_MOVE[f * 3 + p] = f * 3 + (2 - p);
    MOVE_NAMES.push(FACE_CHARS[f] + POW_CHARS[p]);
  }
}

const G1_MOVES = new Int8Array([0, 1, 2, 4, 7, 9, 10, 11, 13, 16]);
const G1_FACE = new Int8Array([0, 0, 0, 1, 2, 3, 3, 3, 4, 5]);
const NON_G1_MOVES = new Int8Array([3, 5, 6, 8, 12, 14, 15, 17]);
const NON_G1_FACE = new Int8Array([1, 1, 2, 2, 4, 4, 5, 5]);
const IS_G1 = new Uint8Array(18);
for (let i = 0; i < 10; i++) IS_G1[G1_MOVES[i]] = 1;

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR = [
  [0, 1, 2], [0, 2, 4], [0, 4, 5], [0, 5, 1],
  [3, 2, 1], [3, 4, 2], [3, 5, 4], [3, 1, 5],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR = [
  [0, 1], [0, 2], [0, 4], [0, 5],
  [3, 1], [3, 2], [3, 4], [3, 5],
  [2, 1], [2, 4], [5, 4], [5, 1],
];

// ===================== Cubie 与零 GC 原地运算 =====================
interface Cubie { cp: Uint8Array; co: Uint8Array; ep: Uint8Array; eo: Uint8Array; }

function allocCubie(): Cubie {
  return { cp: new Uint8Array(8), co: new Uint8Array(8), ep: new Uint8Array(12), eo: new Uint8Array(12) };
}
function makeCubie(cp: number[], co: number[], ep: number[], eo: number[]): Cubie {
  return { cp: Uint8Array.from(cp), co: Uint8Array.from(co), ep: Uint8Array.from(ep), eo: Uint8Array.from(eo) };
}
function copyCubie(src: Cubie, dst: Cubie): void {
  dst.cp.set(src.cp); dst.co.set(src.co); dst.ep.set(src.ep); dst.eo.set(src.eo);
}
function multCubieInto(a: Cubie, b: Cubie, out: Cubie): void {
  const acp = a.cp, aco = a.co, aep = a.ep, aeo = a.eo;
  const bcp = b.cp, bco = b.co, bep = b.ep, beo = b.eo;
  const ocp = out.cp, oco = out.co, oep = out.ep, oeo = out.eo;
  for (let i = 0; i < 8; i++) {
    const k = bcp[i]; ocp[i] = acp[k];
    const s = aco[k] + bco[i]; oco[i] = s >= 3 ? s - 3 : s;
  }
  for (let i = 0; i < 12; i++) {
    const k = bep[i]; oep[i] = aep[k]; oeo[i] = aeo[k] ^ beo[i];
  }
}
function multPermOnlyInto(a: Cubie, b: Cubie, out: Cubie): void {
  const acp = a.cp, aep = a.ep, bcp = b.cp, bep = b.ep, ocp = out.cp, oep = out.ep;
  for (let i = 0; i < 8; i++) ocp[i] = acp[bcp[i]];
  for (let i = 0; i < 12; i++) oep[i] = aep[bep[i]];
}
function multCubie(a: Cubie, b: Cubie): Cubie { const o = allocCubie(); multCubieInto(a, b, o); return o; }
function invCubie(a: Cubie): Cubie {
  const o = allocCubie();
  for (let i = 0; i < 8; i++) { const k = a.cp[i]; o.cp[k] = i; o.co[k] = a.co[i] === 0 ? 0 : 3 - a.co[i]; }
  for (let i = 0; i < 12; i++) { const k = a.ep[i]; o.ep[k] = i; o.eo[k] = a.eo[i]; }
  return o;
}
function isSolved(a: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (a.cp[i] !== i || a.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (a.ep[i] !== i || a.eo[i] !== 0) return false;
  return true;
}
function eqCubie(a: Cubie, b: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (a.cp[i] !== b.cp[i] || a.co[i] !== b.co[i]) return false;
  for (let i = 0; i < 12; i++) if (a.ep[i] !== b.ep[i] || a.eo[i] !== b.eo[i]) return false;
  return true;
}

const ID = makeCubie(
  [0, 1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
);
const BASE_MOVES: Cubie[] = [
  makeCubie([3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
  makeCubie([0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]),
];
const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  const m1 = BASE_MOVES[f], m2 = multCubie(m1, m1), m3 = multCubie(m2, m1);
  MOVES.push(m1, m2, m3);
}

// ===================== 3 轴旋转 (S_URF3) 与 16 对称性 (D4h) =====================
const S_URF3 = makeCubie([0, 4, 5, 1, 3, 7, 6, 2], [1, 2, 1, 2, 2, 1, 2, 1], [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1]);
const S_URF3_INV = invCubie(S_URF3);
function conjURF3(c: Cubie): Cubie { return multCubie(multCubie(S_URF3, c), S_URF3_INV); }

const S_F2 = makeCubie([5, 4, 7, 6, 1, 0, 3, 2], [0, 0, 0, 0, 0, 0, 0, 0], [6, 5, 4, 7, 2, 1, 0, 3, 9, 8, 11, 10], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const S_U4 = makeCubie([3, 0, 1, 2, 7, 4, 5, 6], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 7, 4, 5, 6, 11, 8, 9, 10], [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
const S_LR2_CP = [1, 0, 3, 2, 5, 4, 7, 6], S_LR2_EP = [2, 1, 0, 3, 6, 5, 4, 7, 9, 8, 11, 10];
const ROT8: Cubie[] = [], ROT8_INV: Cubie[] = [];
for (let f2 = 0; f2 < 2; f2++) {
  for (let u4 = 0; u4 < 4; u4++) {
    let r = ID;
    if (f2) r = multCubie(r, S_F2);
    for (let k = 0; k < u4; k++) r = multCubie(r, S_U4);
    ROT8.push(r); ROT8_INV.push(invCubie(r));
  }
}
function conjLR2(c: Cubie): Cubie {
  const o = allocCubie();
  for (let i = 0; i < 8; i++) { o.cp[i] = S_LR2_CP[c.cp[S_LR2_CP[i]]]; const v = c.co[S_LR2_CP[i]]; o.co[i] = v === 0 ? 0 : 3 - v; }
  for (let i = 0; i < 12; i++) { o.ep[i] = S_LR2_EP[c.ep[S_LR2_EP[i]]]; o.eo[i] = c.eo[S_LR2_EP[i]]; }
  return o;
}
function applySym(sIdx: number, c: Cubie): Cubie {
  const cur = (sIdx & 1) ? conjLR2(c) : c;
  return multCubie(multCubie(ROT8[sIdx >> 1], cur), ROT8_INV[sIdx >> 1]);
}

const URF3_MOVE_MAP = new Int8Array(18);
const AX_INV_MAP: Int8Array[] = [];
const MOVE_SYM = new Int8Array(16 * 18);
const SYM_MULT = new Uint8Array(16 * 16);
const SYM_INV = new Uint8Array(16);

// ===================== 坐标编码与零循环叶子加速表 =====================
const COMB = new Uint16Array(13 * 5);
for (let n = 0; n <= 12; n++) {
  COMB[n * 5] = 1;
  for (let k = 1; k <= Math.min(n, 4); k++) COMB[n * 5 + k] = COMB[(n - 1) * 5 + k - 1] + COMB[(n - 1) * 5 + k];
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const POW3 = new Int16Array([729, 243, 81, 27, 9, 3, 1, 0]);
const FLIP_BIT = new Int32Array([1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1, 0]);
const DELTA_CO = new Int8Array([0, 1, 2, 0, 1, -1, 0, -2, -1]);

function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r;
}
const SL_S3 = new Int16Array(12), SL_S2 = new Int16Array(12), SL_S1 = new Int16Array(12), SL_S0 = new Int16Array(12);
for (let p = 0; p < 12; p++) {
  SL_S3[p] = 495 + binom(p, 3) - binom(p + 1, 4);
  SL_S2[p] = binom(p, 2) - binom(p + 1, 3);
  SL_S1[p] = binom(p, 1) - binom(p + 1, 2);
  SL_S0[p] = -binom(p + 1, 1);
}
const leafCK = new Uint8Array(32), leafCA = new Uint8Array(32), leafHasFlip = new Uint8Array(8);
const leafEF = new Uint8Array(32), leafEPre = new Uint8Array(32);
for (let ni = 0; ni < 8; ni++) {
  const mv = MOVES[INV_MOVE[NON_G1_MOVES[ni]]];
  let ci = 0, fi = 0, pi = 0;
  for (let k = 0; k < 8; k++) if (mv.co[k] !== 0) { leafCK[ni * 4 + ci] = k; leafCA[ni * 4 + ci] = mv.co[k]; ci++; }
  for (let k = 0; k < 12; k++) {
    if (mv.eo[k] === 1) leafEF[ni * 4 + fi++] = k;
    if (mv.ep[k] >= 8) leafEPre[ni * 4 + pi++] = k;
  }
  leafHasFlip[ni] = fi > 0 ? 1 : 0;
}

function permToIdx(arr: Uint8Array | number[], offset: number, n: number, sub = 0): number {
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let cnt = 0; const ai = arr[offset + i] - sub;
    for (let j = i + 1; j < n; j++) if (arr[offset + j] - sub < ai) cnt++;
    idx = idx * (n - i) + cnt;
  }
  return idx;
}
function idxToPerm(idx: number, n: number): number[] {
  const vals: number[] = []; for (let i = 0; i < n; i++) vals.push(i);
  const res = new Array<number>(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (idx / f) | 0; idx %= f; res[i] = vals.splice(q, 1)[0]; }
  return res;
}
function getTwist(co: Uint8Array): number { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function setTwist(t: number): Uint8Array {
  const co = new Uint8Array(8); let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3; return co;
}
function getFlip(eo: Uint8Array): number { let fl = 0; for (let i = 0; i < 11; i++) fl = (fl << 1) | eo[i]; return fl; }
function setFlip(fl: number): Uint8Array {
  const eo = new Uint8Array(12); let par = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = fl & 1; par ^= eo[i]; fl >>= 1; }
  eo[11] = par; return eo;
}
function getSlice(ep: Uint8Array): number {
  let s = 0, k = 4;
  for (let i = 11; i >= 0; i--) { if (ep[i] >= 8) { if (--k === 0) break; } else s += COMB[i * 5 + k - 1]; }
  return s;
}
const ssValsBuf = new Uint8Array(4);
function getSS(ep: Uint8Array): number {
  let s = 0, k = 4;
  for (let i = 11; i >= 0; i--) {
    if (ep[i] >= 8) { ssValsBuf[--k] = ep[i] - 8; if (k === 0) break; }
    else s += COMB[i * 5 + k - 1];
  }
  return s * 24 + permToIdx(ssValsBuf, 0, 4);
}
function setSS(ss: number): Uint8Array {
  let s = (ss / 24) | 0; const p = idxToPerm(ss - s * 24, 4);
  const ep = new Uint8Array(12); let k = 4, other = 0, pi = 3;
  for (let i = 11; i >= 0; i--) {
    const c = COMB[i * 5 + k - 1];
    if (k > 0 && s >= c) { s -= c; ep[i] = other++; } else if (k > 0) { ep[i] = 8 + p[pi--]; k--; } else ep[i] = other++;
  }
  return ep;
}

// ===================== 全局查表、35.2MB 大表与 18MB MITM 表 =====================
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const ssMove18 = new Uint16Array(11880 * 18);
const ssToSlice = new Uint16Array(11880);
const cpMove18 = new Uint16Array(40320 * 18);
const cpMove10 = new Uint16Array(40320 * 10);
const epMove10 = new Uint16Array(40320 * 10);
const spMove10 = new Uint8Array(24 * 10);

const prunTS = new Uint8Array(2187 * 495);
const prunFS = new Uint8Array(2048 * 495);
const prunCP = new Uint8Array(40320 * 24);
const prunEP = new Uint8Array(40320 * 24);

const twistSym = new Uint16Array(2187 * 16);
const flipSym = new Uint16Array(2048 * 16);
const sliceSym = new Uint16Array(495 * 16);
const sliceFlipXor = new Uint16Array(495 * 16);
const sliceMinVal = new Uint16Array(495);
const sliceMinOff = new Uint16Array(496);
const sliceMinSyms = new Uint8Array(495 * 16);

const fsToSymIdx = new Uint16Array(2048 * 495);
const fsToSymOp = new Uint8Array(2048 * 495);
const fsSymRep = new Int32Array(64430);
const prunP1Big = new Uint8Array(Math.ceil((64430 * 2187) / 4)); // 35.2 MB

// Engine 2: 短尾段 Y (|Y| = 1..3, 1556 条)
interface ShortYEntry { moves: Int8Array; cubie: Cubie; }
const SHORT_Y: ShortYEntry[] = [];

// Engine 3: 16x 破缺 MITM Y-Table (d_Y <= 7, 2M 槽, 18 MB + 1 MB 布隆过滤器)
const Y_BITS = 21, Y_CAP = 1 << Y_BITS, Y_MASK = Y_CAP - 1;
const yKeys = new Uint32Array(Y_CAP);
const yMoves = new Uint32Array(Y_CAP);
const yMeta = new Uint8Array(Y_CAP);
const yBloom = new Uint32Array(1 << 18);

const cubiePool: Cubie[] = Array.from({ length: 16 }, () => allocCubie());
const leafCubie = allocCubie(), tmpCubieA = allocCubie(), tmpCubieB = allocCubie();
const epBufA = new Uint8Array(12), epBufB = new Uint8Array(12);
const cPosBuf = new Uint8Array(8), ePosBuf = new Uint8Array(12);
let isInitialized = false;

let outCanon = 0, outSym = 0;
function canonicalizeFast(t: number, fl: number, sl: number): void {
  const start = sliceMinOff[sl], end = sliceMinOff[sl + 1];
  const tOff = t << 4, fOff = fl << 4, sOff = sl << 4;
  let minTf = 0x7fffffff, minS = 0;
  for (let i = start; i < end; i++) {
    const s = sliceMinSyms[i];
    const tf = (twistSym[tOff + s] << 11) | (flipSym[fOff + s] ^ sliceFlipXor[sOff + s]);
    if (tf < minTf) { minTf = tf; minS = s; }
  }
  outCanon = (minTf * 495 + sliceMinVal[sl]) >>> 0;
  outSym = minS;
}

function getP1Bound(t: number, fl: number, sl: number): number {
  const fs = (fl * 495 + sl) | 0;
  const idx = fsToSymIdx[fs] * 2187 + twistSym[(t << 4) + fsToSymOp[fs]];
  const code = (prunP1Big[idx >>> 2] >>> ((idx & 3) << 1)) & 3;
  if (code !== 0) return code + 6;
  const a = prunTS[t * 495 + sl], b = prunFS[fs];
  return a > b ? a : b;
}

function buildBFSPrun(out: Uint8Array, moveA: Uint16Array, moveB: Uint16Array | Uint8Array, nA: number, nB: number, nMoves: number): void {
  out.fill(255);
  const q = new Int32Array(nA * nB);
  let head = 0, tail = 0;
  out[0] = 0; q[tail++] = 0;
  while (head < tail) {
    const st = q[head++], d = out[st] + 1;
    const a = (st / nB) | 0, b = st - a * nB;
    const aOff = a * nMoves, bOff = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = moveA[aOff + m] * nB + moveB[bOff + m];
      if (out[ns] === 255) { out[ns] = d; q[tail++] = ns; }
    }
  }
}

export function initSolver(): void {
  if (isInitialized) return;
  isInitialized = true;

  for (let m = 0; m < 18; m++) {
    const cm = conjURF3(MOVES[m]);
    for (let k = 0; k < 18; k++) if (eqCubie(cm, MOVES[k])) { URF3_MOVE_MAP[m] = k; break; }
  }
  AX_INV_MAP.push(
    Int8Array.from({ length: 18 }, (_, i) => i),
    Int8Array.from({ length: 18 }, (_, i) => URF3_MOVE_MAP[URF3_MOVE_MAP[i]]),
    Int8Array.from({ length: 18 }, (_, i) => URF3_MOVE_MAP[i])
  );
  for (let s = 0; s < 16; s++) {
    for (let m = 0; m < 18; m++) {
      const sm = applySym(s, MOVES[m]);
      for (let k = 0; k < 18; k++) if (eqCubie(sm, MOVES[k])) { MOVE_SYM[s * 18 + m] = k; break; }
    }
  }
  const probe = multCubie(MOVES[0], multCubie(MOVES[3], MOVES[6]));
  for (let s1 = 0; s1 < 16; s1++) {
    for (let s2 = 0; s2 < 16; s2++) {
      const c12 = applySym(s1, applySym(s2, probe));
      for (let s3 = 0; s3 < 16; s3++) {
        if (eqCubie(applySym(s3, probe), c12)) {
          SYM_MULT[s1 * 16 + s2] = s3;
          if (s3 === 0) SYM_INV[s1] = s2;
          break;
        }
      }
    }
  }

  for (let t = 0; t < 2187; t++) {
    const c: Cubie = { cp: ID.cp, co: setTwist(t), ep: ID.ep, eo: ID.eo };
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = getTwist(multCubie(c, MOVES[m]).co);
    for (let s = 0; s < 16; s++) twistSym[(t << 4) + s] = getTwist(applySym(s, c).co);
  }
  for (let fl = 0; fl < 2048; fl++) {
    const c: Cubie = { cp: ID.cp, co: ID.co, ep: ID.ep, eo: setFlip(fl) };
    for (let m = 0; m < 18; m++) flipMove[fl * 18 + m] = getFlip(multCubie(c, MOVES[m]).eo);
    for (let s = 0; s < 16; s++) flipSym[(fl << 4) + s] = getFlip(applySym(s, c).eo);
  }

  const tmp12 = new Uint8Array(12);
  for (let ss = 0; ss < 11880; ss++) {
    ssToSlice[ss] = (ss / 24) | 0;
    const ep = setSS(ss), off = ss * 18;
    for (let m = 0; m < 18; m++) {
      const mep = MOVES[m].ep;
      for (let i = 0; i < 12; i++) tmp12[i] = ep[mep[i]];
      ssMove18[off + m] = getSS(tmp12);
    }
  }
  let symCursor = 0;
  for (let sl = 0; sl < 495; sl++) {
    const ssOff = sl * 24 * 18;
    for (let m = 0; m < 18; m++) sliceMove[sl * 18 + m] = ssToSlice[ssMove18[ssOff + m]];
    const c: Cubie = { cp: ID.cp, co: ID.co, ep: setSS(sl * 24), eo: ID.eo };
    let minSl = 495;
    for (let s = 0; s < 16; s++) {
      const sc = applySym(s, c), nsl = getSlice(sc.ep);
      sliceSym[(sl << 4) + s] = nsl;
      sliceFlipXor[(sl << 4) + s] = getFlip(sc.eo);
      if (nsl < minSl) minSl = nsl;
    }
    sliceMinVal[sl] = minSl; sliceMinOff[sl] = symCursor;
    for (let s = 0; s < 16; s++) if (sliceSym[(sl << 4) + s] === minSl) sliceMinSyms[symCursor++] = s;
  }
  sliceMinOff[495] = symCursor;
  for (let sp = 0; sp < 24; sp++) for (let mi = 0; mi < 10; mi++) spMove10[sp * 10 + mi] = ssMove18[sp * 18 + G1_MOVES[mi]];

  const tmp8 = new Uint8Array(8);
  for (let idx = 0; idx < 40320; idx++) {
    const p = idxToPerm(idx, 8), off18 = idx * 18, off10 = idx * 10;
    for (let m = 0; m < 18; m++) {
      const mcp = MOVES[m].cp;
      for (let i = 0; i < 8; i++) tmp8[i] = p[mcp[i]];
      cpMove18[off18 + m] = permToIdx(tmp8, 0, 8);
    }
    for (let mi = 0; mi < 10; mi++) {
      const g1m = G1_MOVES[mi];
      cpMove10[off10 + mi] = cpMove18[off18 + g1m];
      const mep = MOVES[g1m].ep;
      for (let i = 0; i < 8; i++) tmp8[i] = p[mep[i]];
      epMove10[off10 + mi] = permToIdx(tmp8, 0, 8);
    }
  }

  buildBFSPrun(prunTS, twistMove, sliceMove, 2187, 495, 18);
  buildBFSPrun(prunFS, flipMove, sliceMove, 2048, 495, 18);
  buildBFSPrun(prunCP, cpMove10, spMove10, 40320, 24, 10);
  buildBFSPrun(prunEP, epMove10, spMove10, 40320, 24, 10);

  // 构建 64,430 FlipSlice 等价类 + 35.2 MB prunP1Big (精确至 d=8)
  const canonMap = new Int32Array(2048 * 495).fill(-1);
  let numClasses = 0;
  for (let fl = 0; fl < 2048; fl++) {
    const fOff = fl << 4;
    for (let sl = 0; sl < 495; sl++) {
      const fs = fl * 495 + sl, start = sliceMinOff[sl], end = sliceMinOff[sl + 1], sOff = sl << 4;
      let minFs = 0x7fffffff, minS = 0;
      for (let i = start; i < end; i++) {
        const s = sliceMinSyms[i];
        const cfs = (flipSym[fOff + s] ^ sliceFlipXor[sOff + s]) * 495 + sliceMinVal[sl];
        if (cfs < minFs) { minFs = cfs; minS = s; }
      }
      let cls = canonMap[minFs];
      if (cls === -1) { cls = numClasses++; canonMap[minFs] = cls; fsSymRep[cls] = minFs; }
      fsToSymIdx[fs] = cls; fsToSymOp[fs] = minS;
    }
  }

  prunP1Big.fill(0xff);
  prunP1Big[0] &= ~3;
  let q = new Int32Array(1);
  q[0] = 0;
  for (let d = 1; d <= 8; d++) {
    const code = d <= 6 ? 0 : (d === 7 ? 1 : 2);
    const nq = d < 8 ? new Int32Array(d <= 6 ? 120000 : 850000) : new Int32Array(0);
    let tail = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const st = q[qi], cls = (st / 2187) | 0, tw = st - cls * 2187;
      const repFs = fsSymRep[cls], fl = (repFs / 495) | 0, sl = repFs - fl * 495;
      const tOff = tw * 18, fOff = fl * 18, sOff = sl * 18;
      for (let m = 0; m < 18; m++) {
        const nFs = flipMove[fOff + m] * 495 + sliceMove[sOff + m];
        const nIdx = fsToSymIdx[nFs] * 2187 + twistSym[(twistMove[tOff + m] << 4) + fsToSymOp[nFs]];
        const bIdx = nIdx >>> 2, sh = (nIdx & 3) << 1;
        if (((prunP1Big[bIdx] >>> sh) & 3) === 3) {
          prunP1Big[bIdx] = (prunP1Big[bIdx] & ~(3 << sh)) | (code << sh);
          if (d < 8) nq[tail++] = nIdx;
        }
      }
    }
    q = nq.subarray(0, tail);
  }

  // 构建 Engine 2 SHORT_Y (|Y| = 1..3)
  const yPath3: number[] = [];
  function genShortY(d: number, lim: number, lastF: number, cur: Cubie): void {
    if (d === lim) { SHORT_Y.push({ moves: Int8Array.from(yPath3), cubie: cur }); return; }
    for (let m = 0; m < 18; m++) {
      if (d === 0 && IS_G1[m]) continue;
      const face = (m / 3) | 0;
      if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
      yPath3.push(m); genShortY(d + 1, lim, face, multCubie(cur, MOVES[m])); yPath3.pop();
    }
  }
  for (let l = 1; l <= 3; l++) genShortY(0, l, -1, ID);

  // 构建 Engine 3 的 16x 破缺 MITM Y-Table (d_Y = 0..7) + 1 MB 布隆过滤器
  function insertY(key: number, lenY: number, sY: number, packedTail: number, cap: number): void {
    const h1 = Math.imul(key, 2654435761) >>> 0;
    let slot = (h1 >>> (32 - Y_BITS)) & Y_MASK, sameCnt = 0;
    while (true) {
      const k = yKeys[slot];
      if (k === 0) {
        yKeys[slot] = key; yMoves[slot] = packedTail >>> 0; yMeta[slot] = (sY << 3) | lenY;
        const b1 = h1 >>> 9, b2 = Math.imul(key ^ (h1 >>> 16), 2246822519) >>> 9;
        yBloom[b1 >>> 5] |= 1 << (b1 & 31); yBloom[b2 >>> 5] |= 1 << (b2 & 31);
        return;
      }
      if (k === key) { if ((yMeta[slot] & 7) < lenY) return; if (++sameCnt >= cap) return; }
      slot = (slot + 1) & Y_MASK;
    }
  }
  insertY(1, 0, 0, 0, 1);
  let curLim = 0, curCap = 1;
  function dfsY(d: number, lastF: number, t: number, fl: number, sl: number, broken: boolean, packed: number): void {
    if (d === curLim) { canonicalizeFast(t, fl, sl); insertY((outCanon + 1) >>> 0, curLim, outSym, packed, curCap); return; }
    const tOff = t * 18, fOff = fl * 18, sOff = sl * 18, shift = (d - 1) * 5;
    for (let m = 0; m < 18; m++) {
      if (d === 1 && m === 13) continue;
      const face = (m / 3) | 0;
      if (face === lastF || (face === OPP_FACE[lastF] && face < lastF)) continue;
      let nb = broken;
      if (!broken) { if (face === 3 || face === 5) continue; if (face === 0 || face === 2) nb = true; }
      dfsY(d + 1, face, twistMove[tOff + m], flipMove[fOff + m], sliceMove[sOff + m], nb, packed | (m << shift));
    }
  }
  const tR = twistMove[3], fR = flipMove[3], sR = sliceMove[3];
  for (let lim = 1; lim <= 7; lim++) { curLim = lim; curCap = lim <= 5 ? 8 : (lim === 6 ? 3 : 1); dfsY(1, 1, tR, fR, sR, false, 0); }
}

// ===================== 面块解析与步数合并 =====================
function parseFacelets(str: string): Cubie {
  const s = str.trim();
  if (s.length !== 54) throw new Error(`Invalid facelet length: ${s.length}`);
  const centerMap = new Map<string, number>();
  for (let i = 0; i < 6; i++) centerMap.set(s[i * 9 + 4], i);
  const f = new Uint8Array(54);
  for (let i = 0; i < 54; i++) f[i] = centerMap.get(s[i])!;
  const out = allocCubie();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) { const col = f[CORNER_FACELET[i][ori]]; if (col === 0 || col === 3) break; }
    const c1 = f[CORNER_FACELET[i][(ori + 1) % 3]], c2 = f[CORNER_FACELET[i][(ori + 2) % 3]];
    for (let j = 0; j < 8; j++) if (c1 === CORNER_COLOR[j][1] && c2 === CORNER_COLOR[j][2]) { out.cp[i] = j; out.co[i] = ori; break; }
  }
  for (let i = 0; i < 12; i++) {
    const c0 = f[EDGE_FACELET[i][0]], c1 = f[EDGE_FACELET[i][1]];
    for (let j = 0; j < 12; j++) {
      if (c0 === EDGE_COLOR[j][0] && c1 === EDGE_COLOR[j][1]) { out.ep[i] = j; out.eo[i] = 0; break; }
      if (c0 === EDGE_COLOR[j][1] && c1 === EDGE_COLOR[j][0]) { out.ep[i] = j; out.eo[i] = 1; break; }
    }
  }
  return out;
}

function mergeMoves(seq: number[]): number[] {
  const res: number[] = [];
  for (let i = 0; i < seq.length; i++) {
    const m = seq[i], f = (m / 3) | 0; let p = (m % 3) + 1;
    while (res.length > 0) {
      const top = res[res.length - 1], lf = (top / 3) | 0;
      if (lf === f) {
        const np = ((top % 3) + 1 + p) & 3; res.pop();
        if (np === 0) { p = 0; break; }
        p = np;
      } else if (lf === OPP_FACE[f] && res.length >= 2 && ((res[res.length - 2] / 3) | 0) === f) {
        const np = ((res[res.length - 2] % 3) + 1 + p) & 3;
        const mid = res.pop()!; res.pop();
        if (np !== 0) res.push(f * 3 + np - 1);
        res.push(mid); p = 0; break;
      } else break;
    }
    if (p !== 0) res.push(f * 3 + p - 1);
  }
  return res;
}

// ===================== 通用搜索引擎 =====================
const p1Path = new Int8Array(32), p2Path = new Int8Array(32), xPath = new Int8Array(16), optPath = new Int8Array(32);

function ida2(rem: number, lastF: number, cp: number, ep: number, sp: number, depth: number): boolean {
  const h1 = prunCP[cp * 24 + sp], h2 = prunEP[ep * 24 + sp];
  const h = h1 > h2 ? h1 : h2;
  if (h > rem) return false;
  if (h === 0) return true;
  const cpOff = cp * 10, epOff = ep * 10, spOff = sp * 10;
  for (let mi = 0; mi < 10; mi++) {
    const face = G1_FACE[mi];
    if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
    p2Path[depth] = G1_MOVES[mi];
    if (ida2(rem - 1, face, cpMove10[cpOff + mi], epMove10[epOff + mi], spMove10[spOff + mi], depth + 1)) return true;
  }
  return false;
}

function solvePhase2(cp: number, ep: number, sp: number, maxD: number): number {
  const h1 = prunCP[cp * 24 + sp], h2 = prunEP[ep * 24 + sp];
  const lb = h1 > h2 ? h1 : h2;
  if (lb > maxD) return -1;
  if (lb === 0) return 0;
  for (let lim = lb; lim <= maxD; lim++) if (ida2(lim, -1, cp, ep, sp, 0)) return lim;
  return -1;
}

function runTwoPhaseBig(C: Cubie, maxTotalLen: number, nodeBudget: number, onHit: (d1: number, len2: number) => number): void {
  const t0 = getTwist(C.co), f0 = getFlip(C.eo), ss0 = getSS(C.ep), cp0 = permToIdx(C.cp, 0, 8);
  const lb1 = getP1Bound(t0, f0, ssToSlice[ss0]);
  let nodes = 0, curLimit = maxTotalLen;
  const baseEp = C.ep;

  function ida1(d: number, rem: number, lastF: number, t: number, fl: number, ss: number, cp: number): void {
    if (++nodes > nodeBudget) return;
    if (rem < 9 && getP1Bound(t, fl, ssToSlice[ss]) > rem) return; // rem>=9 零查表!
    if (rem === 0) {
      const rem2 = curLimit - d;
      if (rem2 < 0 || prunCP[cp * 24 + ss] > rem2) return;
      epBufA.set(baseEp);
      for (let i = 0; i < d; i++) {
        const mep = MOVES[p1Path[i]].ep;
        for (let j = 0; j < 12; j++) epBufB[j] = epBufA[mep[j]];
        epBufA.set(epBufB);
      }
      const ep = permToIdx(epBufA, 0, 8);
      if (prunEP[ep * 24 + ss] > rem2) return;
      const len2 = solvePhase2(cp, ep, ss, rem2);
      if (len2 >= 0) curLimit = onHit(d, len2);
      return;
    }
    const tOff = t * 18, fOff = fl * 18, ssOff = ss * 18, cpOff = cp * 18;
    if (rem === 1) {
      for (let ni = 0; ni < 8; ni++) {
        const face = NON_G1_FACE[ni];
        if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
        const m = NON_G1_MOVES[ni];
        if (twistMove[tOff + m] !== 0 || flipMove[fOff + m] !== 0) continue;
        const nss = ssMove18[ssOff + m];
        if (nss >= 24) continue;
        const ncp = cpMove18[cpOff + m], rem2 = curLimit - d - 1;
        if (rem2 < 0 || prunCP[ncp * 24 + nss] > rem2) continue;
        p1Path[d] = m;
        epBufA.set(baseEp);
        for (let i = 0; i <= d; i++) {
          const mep = MOVES[p1Path[i]].ep;
          for (let j = 0; j < 12; j++) epBufB[j] = epBufA[mep[j]];
          epBufA.set(epBufB);
        }
        const ep = permToIdx(epBufA, 0, 8);
        if (prunEP[ep * 24 + nss] > rem2) continue;
        const len2 = solvePhase2(ncp, ep, nss, rem2);
        if (len2 >= 0) curLimit = onHit(d + 1, len2);
      }
      return;
    }
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
      p1Path[d] = m;
      ida1(d + 1, rem - 1, face, twistMove[tOff + m], flipMove[fOff + m], ssMove18[ssOff + m], cpMove18[cpOff + m]);
      if (nodes > nodeBudget || d + 1 > curLimit) return;
    }
  }
  for (let lim = lb1; lim <= curLimit; lim++) { if (nodes > nodeBudget) break; ida1(0, lim, -1, t0, f0, ss0, cp0); }
}

// ===================== 四引擎融合主求解器 =====================
export function solveCube(facelets: string): string {
  if (!isInitialized) initSolver();
  const C_orig = parseFacelets(facelets);
  if (isSolved(C_orig)) return "";

  let bestLen = 26;
  let bestSol: number[] = [];

  const axesC: Cubie[] = [C_orig, conjURF3(C_orig), ID];
  axesC[2] = conjURF3(axesC[1]);
  const axesCInv: Cubie[] = [invCubie(axesC[0]), invCubie(axesC[1]), invCubie(axesC[2])];

  function record(raw: number[], ax: number, isInv: boolean): void {
    const merged = mergeMoves(raw);
    if (merged.length < bestLen) {
      bestLen = merged.length;
      if (!isInv) bestSol = merged.map((m) => AX_INV_MAP[ax][m]);
      else {
        bestSol = [];
        for (let i = merged.length - 1; i >= 0; i--) bestSol.push(AX_INV_MAP[ax][INV_MOVE[merged[i]]]);
      }
    }
  }

  // ---------- Engine 1: 35MB 大表 6 轴 Two-Phase IDA* ----------
  for (let ax = 0; ax < 3; ax++) {
    for (let dir = 0; dir < 2; dir++) {
      const base = dir === 0 ? axesC[ax] : axesCInv[ax];
      runTwoPhaseBig(base, bestLen, ENGINE1_NODES, (d1, len2) => {
        const raw: number[] = [];
        for (let i = 0; i < d1; i++) raw.push(p1Path[i]);
        for (let i = 0; i < len2; i++) raw.push(p2Path[i]);
        record(raw, ax, dir === 1);
        return bestLen;
      });
    }
  }

  // ---------- Engine 2: 35MB 大表加持 Priority G1-Sandwich (|Y| <= 3) ----------
  interface Cand3 { score: number; lenY: number; ax: number; dir: number; yi: number; yc: Cubie; }
  const cands: Cand3[] = [];
  for (let ax = 0; ax < 3; ax++) {
    for (let dir = 0; dir < 2; dir++) {
      const base = dir === 0 ? axesC[ax] : axesCInv[ax];
      for (let yi = 0; yi < SHORT_Y.length; yi++) {
        const yEntry = SHORT_Y[yi];
        const yc = multCubie(yEntry.cubie, base);
        const score = getP1Bound(getTwist(yc.co), getFlip(yc.eo), getSlice(yc.ep)) + yEntry.moves.length;
        if (score < bestLen) cands.push({ score, lenY: yEntry.moves.length, ax, dir, yi, yc });
      }
    }
  }
  cands.sort((a, b) => a.score - b.score || a.lenY - b.lenY || a.ax - b.ax || a.dir - b.dir || a.yi - b.yi);
  const limitK = Math.min(ENGINE2_TOP_K, cands.length);
  for (let i = 0; i < limitK; i++) {
    const c = cands[i];
    if (c.score >= bestLen) break;
    const yMoves = SHORT_Y[c.yi].moves;
    runTwoPhaseBig(c.yc, bestLen - c.lenY, ENGINE2_NODES, (d1, len2) => {
      const raw: number[] = [];
      for (let k = 0; k < d1; k++) raw.push(p1Path[k]);
      for (let k = 0; k < len2; k++) raw.push(p2Path[k]);
      for (let k = 0; k < yMoves.length; k++) raw.push(yMoves[k]);
      record(raw, c.ax, c.dir === 1);
      return bestLen - c.lenY;
    });
  }

  // ---------- Engine 3: 零循环叶子 + 布隆过滤器 16x 破缺 MITM (d_Y <= 7, d_X <= 6) ----------
  function checkHits(slotStart: number, key: number, sX: number, S: Cubie, dx: number, ax: number, isInv: boolean): void {
    let slot = slotStart;
    while (true) {
      const k = yKeys[slot];
      if (k === 0) break;
      if (k === key) {
        const meta = yMeta[slot], lenY = meta & 7, rem2 = bestLen - dx - lenY;
        if (rem2 >= 0) {
          const sY = meta >>> 3, packed = yMoves[slot];
          const s = SYM_MULT[SYM_INV[sX] * 16 + sY], symOff = s * 18;
          tmpCubieA.cp.set(S.cp); tmpCubieA.ep.set(S.ep);
          for (let i = lenY - 1; i >= 0; i--) {
            const ym = i === 0 ? 3 : ((packed >>> ((i - 1) * 5)) & 31);
            multPermOnlyInto(tmpCubieA, MOVES[INV_MOVE[MOVE_SYM[symOff + ym]]], tmpCubieB);
            tmpCubieA.cp.set(tmpCubieB.cp); tmpCubieA.ep.set(tmpCubieB.ep);
          }
          const cp = permToIdx(tmpCubieA.cp, 0, 8), sp = permToIdx(tmpCubieA.ep, 8, 4, 8);
          if (prunCP[cp * 24 + sp] <= rem2) {
            const ep = permToIdx(tmpCubieA.ep, 0, 8);
            if (prunEP[ep * 24 + sp] <= rem2) {
              const len2 = solvePhase2(cp, ep, sp, rem2);
              if (len2 >= 0) {
                const raw: number[] = [];
                for (let i = 0; i < dx; i++) raw.push(xPath[i]);
                for (let i = len2 - 1; i >= 0; i--) raw.push(INV_MOVE[p2Path[i]]);
                if (lenY > 0) {
                  raw.push(MOVE_SYM[symOff + 3]);
                  for (let i = 1; i < lenY; i++) raw.push(MOVE_SYM[symOff + ((packed >>> ((i - 1) * 5)) & 31)]);
                }
                record(raw, ax, isInv);
              }
            }
          }
        }
      }
      slot = (slot + 1) & Y_MASK;
    }
  }

  function runMitmDepth(ax: number, dir: number, targetD: number, leafBudget: number): void {
    const isInv = dir === 1;
    copyCubie(dir === 0 ? axesCInv[ax] : axesC[ax], cubiePool[0]);
    let leaves = 0;
    function dfsX(d: number, lastF: number): void {
      if (leaves >= leafBudget) return;
      const curS = cubiePool[d];
      if (d === targetD - 1) {
        const curT = getTwist(curS.co), curF = getFlip(curS.eo);
        const scp = curS.cp, sco = curS.co, sep = curS.ep;
        for (let i = 0; i < 8; i++) cPosBuf[scp[i]] = i;
        for (let i = 0; i < 12; i++) ePosBuf[sep[i]] = i;
        for (let ni = 0; ni < 8; ni++) {
          const face = NON_G1_FACE[ni];
          if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
          if (++leaves > leafBudget) return;
          const o4 = ni << 2;
          const p0 = cPosBuf[leafCK[o4]], p1 = cPosBuf[leafCK[o4 + 1]], p2 = cPosBuf[leafCK[o4 + 2]], p3 = cPosBuf[leafCK[o4 + 3]];
          const t = curT + DELTA_CO[sco[p0] * 3 + leafCA[o4]] * POW3[p0] + DELTA_CO[sco[p1] * 3 + leafCA[o4 + 1]] * POW3[p1]
            + DELTA_CO[sco[p2] * 3 + leafCA[o4 + 2]] * POW3[p2] + DELTA_CO[sco[p3] * 3 + leafCA[o4 + 3]] * POW3[p3];
          let fl = curF;
          if (leafHasFlip[ni]) {
            fl ^= FLIP_BIT[ePosBuf[leafEF[o4]]] ^ FLIP_BIT[ePosBuf[leafEF[o4 + 1]]]
                ^ FLIP_BIT[ePosBuf[leafEF[o4 + 2]]] ^ FLIP_BIT[ePosBuf[leafEF[o4 + 3]]];
          }
          let a = ePosBuf[leafEPre[o4]], b = ePosBuf[leafEPre[o4 + 1]], c = ePosBuf[leafEPre[o4 + 2]], e = ePosBuf[leafEPre[o4 + 3]];
          if (a > b) { const x = a; a = b; b = x; } if (c > e) { const x = c; c = e; e = x; }
          if (a > c) { const x = a; a = c; c = x; } if (b > e) { const x = b; b = e; e = x; }
          if (b > c) { const x = b; b = c; c = x; }
          canonicalizeFast(t, fl, SL_S3[e] + SL_S2[c] + SL_S1[b] + SL_S0[a]);
          const key = (outCanon + 1) >>> 0, h1 = Math.imul(key, 2654435761) >>> 0;
          const b1 = h1 >>> 9;
          if (((yBloom[b1 >>> 5] >>> (b1 & 31)) & 1) === 0) continue;
          const b2 = Math.imul(key ^ (h1 >>> 16), 2246822519) >>> 9;
          if (((yBloom[b2 >>> 5] >>> (b2 & 31)) & 1) === 0) continue;
          let slot = (h1 >>> (32 - Y_BITS)) & Y_MASK;
          while (true) {
            const yk = yKeys[slot];
            if (yk === 0) break;
            if (yk === key) {
              const m = NON_G1_MOVES[ni]; xPath[d] = m;
              multPermOnlyInto(MOVES[INV_MOVE[m]], curS, leafCubie);
              checkHits(slot, key, outSym, leafCubie, targetD, ax, isInv);
              break;
            }
            slot = (slot + 1) & Y_MASK;
          }
        }
        return;
      }
      const nxtS = cubiePool[d + 1];
      for (let m = 0; m < 18; m++) {
        const face = (m / 3) | 0;
        if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
        xPath[d] = m; multCubieInto(MOVES[INV_MOVE[m]], curS, nxtS);
        dfsX(d + 1, face);
        if (leaves >= leafBudget) return;
      }
    }
    dfsX(0, -1);
  }

  for (let dx = 1; dx <= 5; dx++) {
    if (dx >= bestLen) break;
    for (let ax = 0; ax < 3; ax++) for (let dir = 0; dir < 2; dir++) runMitmDepth(ax, dir, dx, 1_000_000);
  }
  if (6 < bestLen && ENGINE3_D6_LEAVES > 0) {
    for (let ax = 0; ax < 3; ax++) for (let dir = 0; dir < 2; dir++) runMitmDepth(ax, dir, 6, ENGINE3_D6_LEAVES);
  }

  // ---------- Engine 4: 3 轴联合大表最优直搜 (仅 lim <= 15，零浪费) ----------
  if (bestLen > 15 && ENGINE4_OPT_NODES > 0) {
    const t0I = getTwist(axesC[0].co), f0I = getFlip(axesC[0].eo), s0I = getSlice(axesC[0].ep);
    const t1I = getTwist(axesC[1].co), f1I = getFlip(axesC[1].eo), s1I = getSlice(axesC[1].ep);
    const t2I = getTwist(axesC[2].co), f2I = getFlip(axesC[2].eo), s2I = getSlice(axesC[2].ep);
    const cpI = permToIdx(C_orig.cp, 0, 8), baseEpOpt = C_orig.ep;
    const lbOpt = Math.max(getP1Bound(t0I, f0I, s0I), getP1Bound(t1I, f1I, s1I), getP1Bound(t2I, f2I, s2I));
    let optNodes = 0, optFound = false;

    function idaOpt(d: number, rem: number, lastF: number, t0: number, f0: number, s0: number,
      t1: number, f1: number, s1: number, t2: number, f2: number, s2: number, cp: number): void {
      if (++optNodes > ENGINE4_OPT_NODES || optFound) return;
      if (rem < 9) {
        if (getP1Bound(t0, f0, s0) > rem || getP1Bound(t1, f1, s1) > rem || getP1Bound(t2, f2, s2) > rem) return;
      }
      if (rem === 0) {
        if (cp !== 0) return;
        epBufA.set(baseEpOpt);
        for (let i = 0; i < d; i++) {
          const mep = MOVES[optPath[i]].ep;
          for (let j = 0; j < 12; j++) epBufB[j] = epBufA[mep[j]];
          epBufA.set(epBufB);
        }
        for (let i = 0; i < 12; i++) if (epBufA[i] !== i) return;
        const raw: number[] = []; for (let i = 0; i < d; i++) raw.push(optPath[i]);
        record(raw, 0, false); optFound = true; return;
      }
      const t0o = t0 * 18, f0o = f0 * 18, s0o = s0 * 18, t1o = t1 * 18, f1o = f1 * 18, s1o = s1 * 18;
      const t2o = t2 * 18, f2o = f2 * 18, s2o = s2 * 18, cpO = cp * 18;
      for (let m = 0; m < 18; m++) {
        const face = (m / 3) | 0;
        if (face === lastF || (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF)) continue;
        const m1 = URF3_MOVE_MAP[m], m2 = URF3_MOVE_MAP[m1];
        optPath[d] = m;
        idaOpt(d + 1, rem - 1, face,
          twistMove[t0o + m], flipMove[f0o + m], sliceMove[s0o + m],
          twistMove[t1o + m1], flipMove[f1o + m1], sliceMove[s1o + m1],
          twistMove[t2o + m2], flipMove[f2o + m2], sliceMove[s2o + m2], cpMove18[cpO + m]);
        if (optNodes > ENGINE4_OPT_NODES || optFound) return;
      }
    }
    for (let lim = lbOpt; lim < bestLen && lim <= 15; lim++) {
      if (optNodes > ENGINE4_OPT_NODES || optFound) break;
      idaOpt(0, lim, -1, t0I, f0I, s0I, t1I, f1I, s1I, t2I, f2I, s2I, cpI);
    }
  }

  // 独立自检
  copyCubie(C_orig, tmpCubieA);
  for (let i = 0; i < bestSol.length; i++) {
    multCubieInto(tmpCubieA, MOVES[bestSol[i]], tmpCubieB);
    copyCubie(tmpCubieB, tmpCubieA);
  }
  if (!isSolved(tmpCubieA)) throw new Error("Self-verification failed!");
  return bestSol.map((m) => MOVE_NAMES[m]).join(" ");
}
