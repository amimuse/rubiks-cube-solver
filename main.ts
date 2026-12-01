// ===================== 可调确定性预算参数 =====================
const ENGINE1_NODES = 1_500_000;     // Engine 1: 零 GC 6 轴 Two-Phase 每方向节点预算
const ENGINE2_TOP_K = 700;           // Engine 2: Priority G1-Sandwich 选取最优前 K 个候选
const ENGINE2_NODES = 24_000;        // Engine 2: 每个 Sandwich 候选的零 GC 节点预算
const ENGINE3_D6_LEAVES = 1_000_000; // Engine 3B: d_X = 6 每方向叶子预算 (全树 3,425,328)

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

// ===================== Cubie 结构与零 GC 原地运算 =====================
interface Cubie {
  cp: Uint8Array;
  co: Uint8Array;
  ep: Uint8Array;
  eo: Uint8Array;
}

function allocCubie(): Cubie {
  return {
    cp: new Uint8Array(8),
    co: new Uint8Array(8),
    ep: new Uint8Array(12),
    eo: new Uint8Array(12),
  };
}

function makeCubie(cp: number[], co: number[], ep: number[], eo: number[]): Cubie {
  return {
    cp: Uint8Array.from(cp),
    co: Uint8Array.from(co),
    ep: Uint8Array.from(ep),
    eo: Uint8Array.from(eo),
  };
}

function copyCubie(src: Cubie, dst: Cubie): void {
  dst.cp.set(src.cp);
  dst.co.set(src.co);
  dst.ep.set(src.ep);
  dst.eo.set(src.eo);
}

function multCubieInto(a: Cubie, b: Cubie, out: Cubie): void {
  const acp = a.cp, aco = a.co, aep = a.ep, aeo = a.eo;
  const bcp = b.cp, bco = b.co, bep = b.ep, beo = b.eo;
  const ocp = out.cp, oco = out.co, oep = out.ep, oeo = out.eo;
  for (let i = 0; i < 8; i++) {
    const k = bcp[i];
    ocp[i] = acp[k];
    const s = aco[k] + bco[i];
    oco[i] = s >= 3 ? s - 3 : s;
  }
  for (let i = 0; i < 12; i++) {
    const k = bep[i];
    oep[i] = aep[k];
    oeo[i] = aeo[k] ^ beo[i];
  }
}

// 仅乘法置换部分（用于 G1 内 M = S * Y^-1 快速计算）
function multPermOnlyInto(a: Cubie, b: Cubie, out: Cubie): void {
  const acp = a.cp, aep = a.ep, bcp = b.cp, bep = b.ep;
  const ocp = out.cp, oep = out.ep;
  for (let i = 0; i < 8; i++) ocp[i] = acp[bcp[i]];
  for (let i = 0; i < 12; i++) oep[i] = aep[bep[i]];
}

function multCubie(a: Cubie, b: Cubie): Cubie {
  const out = allocCubie();
  multCubieInto(a, b, out);
  return out;
}

function invCubie(a: Cubie): Cubie {
  const out = allocCubie();
  for (let i = 0; i < 8; i++) {
    const k = a.cp[i];
    out.cp[k] = i;
    out.co[k] = a.co[i] === 0 ? 0 : 3 - a.co[i];
  }
  for (let i = 0; i < 12; i++) {
    const k = a.ep[i];
    out.ep[k] = i;
    out.eo[k] = a.eo[i];
  }
  return out;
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

const ID: Cubie = makeCubie(
  [0, 1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
);

const BASE_MOVES: Cubie[] = [
  makeCubie([3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0],
            [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2],
            [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0],
            [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
  makeCubie([0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0],
            [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0],
            [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  makeCubie([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1],
            [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]),
];

const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  const m1 = BASE_MOVES[f];
  const m2 = multCubie(m1, m1);
  const m3 = multCubie(m2, m1);
  MOVES.push(m1, m2, m3);
}

// ===================== 3 轴旋转 (S_URF3) 与 16 对称性 (D4h) =====================
const S_URF3: Cubie = makeCubie(
  [0, 4, 5, 1, 3, 7, 6, 2], [1, 2, 1, 2, 2, 1, 2, 1],
  [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1]
);
const S_URF3_INV = invCubie(S_URF3);
function conjURF3(c: Cubie): Cubie { return multCubie(multCubie(S_URF3, c), S_URF3_INV); }

const S_F2: Cubie = makeCubie(
  [5, 4, 7, 6, 1, 0, 3, 2], [0, 0, 0, 0, 0, 0, 0, 0],
  [6, 5, 4, 7, 2, 1, 0, 3, 9, 8, 11, 10], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
);
const S_U4: Cubie = makeCubie(
  [3, 0, 1, 2, 7, 4, 5, 6], [0, 0, 0, 0, 0, 0, 0, 0],
  [3, 0, 1, 2, 7, 4, 5, 6, 11, 8, 9, 10], [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]
);
const S_LR2_CP = [1, 0, 3, 2, 5, 4, 7, 6];
const S_LR2_EP = [2, 1, 0, 3, 6, 5, 4, 7, 9, 8, 11, 10];

const ROT8: Cubie[] = [];
const ROT8_INV: Cubie[] = [];
for (let f2 = 0; f2 < 2; f2++) {
  for (let u4 = 0; u4 < 4; u4++) {
    let r = ID;
    if (f2) r = multCubie(r, S_F2);
    for (let k = 0; k < u4; k++) r = multCubie(r, S_U4);
    ROT8.push(r);
    ROT8_INV.push(invCubie(r));
  }
}

function conjLR2(c: Cubie): Cubie {
  const out = allocCubie();
  for (let i = 0; i < 8; i++) {
    out.cp[i] = S_LR2_CP[c.cp[S_LR2_CP[i]]];
    const v = c.co[S_LR2_CP[i]];
    out.co[i] = v === 0 ? 0 : 3 - v;
  }
  for (let i = 0; i < 12; i++) {
    out.ep[i] = S_LR2_EP[c.ep[S_LR2_EP[i]]];
    out.eo[i] = c.eo[S_LR2_EP[i]];
  }
  return out;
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

// ===================== 坐标编码与解码 =====================
const COMB = new Uint16Array(13 * 5);
for (let n = 0; n <= 12; n++) {
  COMB[n * 5] = 1;
  for (let k = 1; k <= Math.min(n, 4); k++) {
    COMB[n * 5 + k] = COMB[(n - 1) * 5 + k - 1] + COMB[(n - 1) * 5 + k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function getTwist(co: Uint8Array): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function setTwist(t: number): Uint8Array {
  const co = new Uint8Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function getFlip(eo: Uint8Array): number {
  let fl = 0;
  for (let i = 0; i < 11; i++) fl = (fl << 1) | eo[i];
  return fl;
}
function setFlip(fl: number): Uint8Array {
  const eo = new Uint8Array(12);
  let par = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = fl & 1; par ^= eo[i]; fl >>= 1; }
  eo[11] = par;
  return eo;
}
function getSlice(ep: Uint8Array): number {
  let s = 0, k = 4;
  for (let i = 11; i >= 0; i--) {
    if (ep[i] >= 8) { if (--k === 0) break; } else { s += COMB[i * 5 + k - 1]; }
  }
  return s;
}
function setSlice(s: number): Uint8Array {
  const ep = new Uint8Array(12);
  let k = 4, other = 0, sl = 8;
  for (let i = 11; i >= 0; i--) {
    const c = COMB[i * 5 + k - 1];
    if (k > 0 && s >= c) { s -= c; ep[i] = other++; }
    else if (k > 0) { ep[i] = sl++; k--; }
    else { ep[i] = other++; }
  }
  return ep;
}
function permToIdx(arr: Uint8Array | number[], offset: number, n: number, sub = 0): number {
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let cnt = 0;
    const ai = arr[offset + i] - sub;
    for (let j = i + 1; j < n; j++) if (arr[offset + j] - sub < ai) cnt++;
    idx = idx * (n - i) + cnt;
  }
  return idx;
}
function idxToPerm(idx: number, n: number): number[] {
  const vals: number[] = [];
  for (let i = 0; i < n; i++) vals.push(i);
  const res = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx %= f;
    res[i] = vals.splice(q, 1)[0];
  }
  return res;
}

// ===================== 全局查表与剪枝表 =====================
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const twistSym = new Uint16Array(2187 * 16);
const flipSym = new Uint16Array(2048 * 16);
const sliceSym = new Uint16Array(495 * 16);
const sliceFlipXor = new Uint16Array(495 * 16);

// Slice-first 快速规范化索引表（平均仅查 1.45 个对称）
const sliceMinVal = new Uint16Array(495);
const sliceMinOff = new Uint16Array(496);
const sliceMinSyms = new Uint8Array(495 * 16);

const cpMove = new Uint16Array(40320 * 10);
const epMove = new Uint16Array(40320 * 10);
const spMove = new Uint8Array(24 * 10);

const prunTS = new Uint8Array(2187 * 495);
const prunFS = new Uint8Array(2048 * 495);
const prunCP = new Uint8Array(40320 * 24);
const prunEP = new Uint8Array(40320 * 24);

// Engine 2: 短尾段 Y (|Y| <= 3, 共 1,556 条)
interface ShortYEntry {
  moves: Int8Array;
  cubie: Cubie;
}
const SHORT_Y: ShortYEntry[] = [];

// Engine 3: 16x 对称破缺开放寻址 MITM Y-Table (d_Y <= 7, 826,556 唯一规范桶, 18 MB 零对象)
const Y_BITS = 21;
const Y_CAP = 1 << Y_BITS; // 2,097,152 槽 (总装填率 ~45%)
const Y_MASK = Y_CAP - 1;
const yKeys = new Uint32Array(Y_CAP);  // canon + 1 (0 为空槽)
const yMoves = new Uint32Array(Y_CAP); // 存 Y[1..6] (6 × 5 bit = 30 bit; Y[0] 恒为 R = 3)
const yMeta = new Uint8Array(Y_CAP);   // (sY << 3) | lenY

// 预分配 Cubie 池，彻底消除热循环 GC
const cubiePool: Cubie[] = Array.from({ length: 32 }, () => allocCubie());
const leafCubie = allocCubie();
const tmpCubieA = allocCubie();
const tmpCubieB = allocCubie();
let isInitialized = false;

let outCanon = 0;
let outSym = 0;
function canonicalizeFast(t: number, fl: number, sl: number): void {
  const start = sliceMinOff[sl];
  const end = sliceMinOff[sl + 1];
  const tOff = t << 4, fOff = fl << 4, sOff = sl << 4;
  let minTf = 0x7fffffff;
  let minS = 0;
  for (let i = start; i < end; i++) {
    const s = sliceMinSyms[i];
    const tf = (twistSym[tOff + s] << 11) | (flipSym[fOff + s] ^ sliceFlipXor[sOff + s]);
    if (tf < minTf) {
      minTf = tf;
      minS = s;
    }
  }
  outCanon = (minTf * 495 + sliceMinVal[sl]) >>> 0;
  outSym = minS;
}

function buildBFSPrun(
  out: Uint8Array,
  moveA: Uint16Array,
  moveB: Uint16Array | Uint8Array,
  nA: number,
  nB: number,
  nMoves: number
): void {
  out.fill(255);
  const q = new Int32Array(nA * nB);
  let head = 0, tail = 0;
  out[0] = 0;
  q[tail++] = 0;
  while (head < tail) {
    const st = q[head++];
    const d = out[st] + 1;
    const a = (st / nB) | 0;
    const b = st - a * nB;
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

  // 1. 3 轴映射表
  for (let m = 0; m < 18; m++) {
    const cm = conjURF3(MOVES[m]);
    for (let k = 0; k < 18; k++) if (eqCubie(cm, MOVES[k])) { URF3_MOVE_MAP[m] = k; break; }
  }
  AX_INV_MAP.push(
    Int8Array.from({ length: 18 }, (_, i) => i),
    Int8Array.from({ length: 18 }, (_, i) => URF3_MOVE_MAP[URF3_MOVE_MAP[i]]),
    Int8Array.from({ length: 18 }, (_, i) => URF3_MOVE_MAP[i])
  );

  // 2. 16 对称性 Move 映射与群乘法表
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

  // 3. Phase 1 Move & Sym 表 + Slice-first 规范化表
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
  let symCursor = 0;
  for (let sl = 0; sl < 495; sl++) {
    const c: Cubie = { cp: ID.cp, co: ID.co, ep: setSlice(sl), eo: ID.eo };
    for (let m = 0; m < 18; m++) sliceMove[sl * 18 + m] = getSlice(multCubie(c, MOVES[m]).ep);
    let minSl = 495;
    for (let s = 0; s < 16; s++) {
      const sc = applySym(s, c);
      const nsl = getSlice(sc.ep);
      sliceSym[(sl << 4) + s] = nsl;
      sliceFlipXor[(sl << 4) + s] = getFlip(sc.eo);
      if (nsl < minSl) minSl = nsl;
    }
    sliceMinVal[sl] = minSl;
    sliceMinOff[sl] = symCursor;
    for (let s = 0; s < 16; s++) {
      if (sliceSym[(sl << 4) + s] === minSl) sliceMinSyms[symCursor++] = s;
    }
  }
  sliceMinOff[495] = symCursor;

  // 4. Phase 2 Move 表
  const tmp8 = new Uint8Array(8), tmp4 = new Uint8Array(4);
  for (let idx = 0; idx < 40320; idx++) {
    const p = idxToPerm(idx, 8);
    for (let mi = 0; mi < 10; mi++) {
      const mv = MOVES[G1_MOVES[mi]];
      for (let i = 0; i < 8; i++) tmp8[i] = p[mv.cp[i]];
      cpMove[idx * 10 + mi] = permToIdx(tmp8, 0, 8);
      for (let i = 0; i < 8; i++) tmp8[i] = p[mv.ep[i]];
      epMove[idx * 10 + mi] = permToIdx(tmp8, 0, 8);
    }
  }
  for (let idx = 0; idx < 24; idx++) {
    const p = idxToPerm(idx, 4);
    for (let mi = 0; mi < 10; mi++) {
      const mv = MOVES[G1_MOVES[mi]];
      for (let i = 0; i < 4; i++) tmp4[i] = p[mv.ep[8 + i] - 8];
      spMove[idx * 10 + mi] = permToIdx(tmp4, 0, 4);
    }
  }

  // 5. BFS 剪枝表
  buildBFSPrun(prunTS, twistMove, sliceMove, 2187, 495, 18);
  buildBFSPrun(prunFS, flipMove, sliceMove, 2048, 495, 18);
  buildBFSPrun(prunCP, cpMove, spMove, 40320, 24, 10);
  buildBFSPrun(prunEP, epMove, spMove, 40320, 24, 10);

  // 6. 构建 Engine 2 短尾段 SHORT_Y (|Y| = 1..3)
  const yPath3: number[] = [];
  function genShortY(d: number, lim: number, lastF: number, cur: Cubie): void {
    if (d === lim) {
      SHORT_Y.push({ moves: Int8Array.from(yPath3), cubie: cur });
      return;
    }
    for (let m = 0; m < 18; m++) {
      if (d === 0 && IS_G1[m]) continue;
      const face = (m / 3) | 0;
      if (face === lastF) continue;
      if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
      yPath3.push(m);
      genShortY(d + 1, lim, face, multCubie(cur, MOVES[m]));
      yPath3.pop();
    }
  }
  for (let l = 1; l <= 3; l++) genShortY(0, l, -1, ID);

  // 7. 构建 Engine 3 的 16x 对称破缺 MITM Y-Table (d_Y = 0..7)
  function insertY(key: number, lenY: number, sY: number, packedTail: number, cap: number): void {
    let slot = (Math.imul(key, 2654435761) >>> (32 - Y_BITS)) & Y_MASK;
    let sameCnt = 0;
    while (true) {
      const k = yKeys[slot];
      if (k === 0) {
        yKeys[slot] = key;
        yMoves[slot] = packedTail >>> 0;
        yMeta[slot] = (sY << 3) | lenY;
        return;
      }
      if (k === key) {
        if ((yMeta[slot] & 7) < lenY) return;
        if (++sameCnt >= cap) return;
      }
      slot = (slot + 1) & Y_MASK;
    }
  }

  // depth 0 (空序列)
  insertY(1, 0, 0, 0, 1);

  let curLim = 0;
  let curCap = 1;
  function dfsY(d: number, lastF: number, t: number, fl: number, sl: number, broken: boolean, packed: number): void {
    if (d === curLim) {
      canonicalizeFast(t, fl, sl);
      insertY((outCanon + 1) >>> 0, curLim, outSym, packed, curCap);
      return;
    }
    const tOff = t * 18, fOff = fl * 18, sOff = sl * 18;
    const shift = (d - 1) * 5;
    for (let m = 0; m < 18; m++) {
      if (d === 1 && m === 13) continue; // R L2 = L2 R (L2 ∈ G1)
      const face = (m / 3) | 0;
      if (face === lastF) continue;
      if (face === OPP_FACE[lastF] && face < lastF) continue;
      let nb = broken;
      if (!broken) {
        if (face === 3 || face === 5) continue; // s=12 破缺：禁 D/B
        if (face === 0 || face === 2) nb = true; // U/F 破缺稳定子
      }
      dfsY(d + 1, face, twistMove[tOff + m], flipMove[fOff + m], sliceMove[sOff + m], nb, packed | (m << shift));
    }
  }

  const tR = twistMove[3], fR = flipMove[3], sR = sliceMove[3];
  for (let lim = 1; lim <= 7; lim++) {
    curLim = lim;
    curCap = lim <= 5 ? 8 : (lim === 6 ? 3 : 1);
    // 固定 Y[0] = R (move 3, face 1)
    dfsY(1, 1, tR, fR, sR, false, 0);
  }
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
    for (; ori < 3; ori++) {
      const col = f[CORNER_FACELET[i][ori]];
      if (col === 0 || col === 3) break;
    }
    const c1 = f[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = f[CORNER_FACELET[i][(ori + 2) % 3]];
    for (let j = 0; j < 8; j++) {
      if (c1 === CORNER_COLOR[j][1] && c2 === CORNER_COLOR[j][2]) { out.cp[i] = j; out.co[i] = ori; break; }
    }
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
    const m = seq[i];
    const f = (m / 3) | 0;
    let p = (m % 3) + 1;
    while (res.length > 0) {
      const top = res[res.length - 1];
      const lf = (top / 3) | 0;
      if (lf === f) {
        const np = ((top % 3) + 1 + p) & 3;
        res.pop();
        if (np === 0) { p = 0; break; }
        p = np;
      } else if (lf === OPP_FACE[f] && res.length >= 2 && ((res[res.length - 2] / 3) | 0) === f) {
        const prev = res[res.length - 2];
        const np = ((prev % 3) + 1 + p) & 3;
        const mid = res.pop()!;
        res.pop();
        if (np !== 0) res.push(f * 3 + np - 1);
        res.push(mid);
        p = 0;
        break;
      } else {
        break;
      }
    }
    if (p !== 0) res.push(f * 3 + p - 1);
  }
  return res;
}

// ===================== Phase 2 IDA* (零 GC) =====================
const p2Path = new Int8Array(32);

function ida2(rem: number, lastF: number, cp: number, ep: number, sp: number, depth: number): boolean {
  const h1 = prunCP[cp * 24 + sp], h2 = prunEP[ep * 24 + sp];
  const h = h1 > h2 ? h1 : h2;
  if (h > rem) return false;
  if (h === 0) return true;
  const cpOff = cp * 10, epOff = ep * 10, spOff = sp * 10;
  for (let mi = 0; mi < 10; mi++) {
    const face = G1_FACE[mi];
    if (face === lastF) continue;
    if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
    p2Path[depth] = G1_MOVES[mi];
    if (ida2(rem - 1, face, cpMove[cpOff + mi], epMove[epOff + mi], spMove[spOff + mi], depth + 1)) return true;
  }
  return false;
}

function solvePhase2(cp: number, ep: number, sp: number, maxD: number): number {
  const h1 = prunCP[cp * 24 + sp], h2 = prunEP[ep * 24 + sp];
  const lb = h1 > h2 ? h1 : h2;
  if (lb > maxD) return -1;
  if (lb === 0) return 0;
  for (let lim = lb; lim <= maxD; lim++) {
    if (ida2(lim, -1, cp, ep, sp, 0)) return lim;
  }
  return -1;
}

// ===================== 零 GC Two-Phase 搜索引擎 =====================
const p1Path = new Int8Array(32);

function runTwoPhaseZeroGC(
  C: Cubie,
  maxTotalLen: number,
  nodeBudget: number,
  onHit: (d1: number, len2: number) => number
): void {
  const t0 = getTwist(C.co), f0 = getFlip(C.eo), sl0 = getSlice(C.ep);
  const lb1 = Math.max(prunTS[t0 * 495 + sl0], prunFS[f0 * 495 + sl0]);
  let nodes = 0;
  let curLimit = maxTotalLen;

  function ida1(d: number, rem: number, lastF: number, t: number, fl: number, sl: number): void {
    if (++nodes > nodeBudget) return;
    const h1 = prunTS[t * 495 + sl], h2 = prunFS[fl * 495 + sl];
    if ((h1 > h2 ? h1 : h2) > rem) return;
    if (rem === 0) {
      copyCubie(C, cubiePool[0]);
      for (let i = 0; i < d; i++) multCubieInto(cubiePool[i], MOVES[p1Path[i]], cubiePool[i + 1]);
      const M = cubiePool[d];
      const rem2 = curLimit - d;
      if (rem2 < 0) return;
      const len2 = solvePhase2(permToIdx(M.cp, 0, 8), permToIdx(M.ep, 0, 8), permToIdx(M.ep, 8, 4, 8), rem2);
      if (len2 >= 0) curLimit = onHit(d, len2);
      return;
    }
    const tOff = t * 18, fOff = fl * 18, sOff = sl * 18;
    for (let m = 0; m < 18; m++) {
      if (rem === 1 && IS_G1[m]) continue;
      const face = (m / 3) | 0;
      if (face === lastF) continue;
      if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
      p1Path[d] = m;
      ida1(d + 1, rem - 1, face, twistMove[tOff + m], flipMove[fOff + m], sliceMove[sOff + m]);
      if (nodes > nodeBudget || d + 1 > curLimit) return;
    }
  }

  for (let lim = lb1; lim <= curLimit; lim++) {
    if (nodes > nodeBudget) break;
    ida1(0, lim, -1, t0, f0, sl0);
  }
}

// ===================== 三引擎主求解器 =====================
const xPath = new Int8Array(16);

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
      if (!isInv) {
        bestSol = merged.map((m) => AX_INV_MAP[ax][m]);
      } else {
        bestSol = [];
        for (let i = merged.length - 1; i >= 0; i--) {
          bestSol.push(AX_INV_MAP[ax][INV_MOVE[merged[i]]]);
        }
      }
    }
  }

  // ---------- Engine 1: 零 GC 6 轴 Two-Phase IDA* ----------
  for (let ax = 0; ax < 3; ax++) {
    for (let dir = 0; dir < 2; dir++) {
      const base = dir === 0 ? axesC[ax] : axesCInv[ax];
      runTwoPhaseZeroGC(base, bestLen - 1, ENGINE1_NODES, (d1, len2) => {
        const raw: number[] = [];
        for (let i = 0; i < d1; i++) raw.push(p1Path[i]);
        for (let i = 0; i < len2; i++) raw.push(p2Path[i]);
        record(raw, ax, dir === 1);
        return bestLen - 1;
      });
    }
  }

  // ---------- Engine 2: 零 GC Priority G1-Sandwich IDA* (|Y| <= 3，专抓非对称短解) ----------
  interface SandwichCand {
    score: number;
    lenY: number;
    ax: number;
    dir: number;
    yi: number;
    yc: Cubie;
  }
  const cands: SandwichCand[] = [];
  for (let ax = 0; ax < 3; ax++) {
    for (let dir = 0; dir < 2; dir++) {
      const base = dir === 0 ? axesC[ax] : axesCInv[ax];
      for (let yi = 0; yi < SHORT_Y.length; yi++) {
        const yEntry = SHORT_Y[yi];
        const yc = multCubie(yEntry.cubie, base);
        const t = getTwist(yc.co), fl = getFlip(yc.eo), sl = getSlice(yc.ep);
        const lb1 = Math.max(prunTS[t * 495 + sl], prunFS[fl * 495 + sl]);
        const score = lb1 + yEntry.moves.length;
        if (score < bestLen) {
          cands.push({ score, lenY: yEntry.moves.length, ax, dir, yi, yc });
        }
      }
    }
  }
  cands.sort((a, b) =>
    a.score - b.score || a.lenY - b.lenY || a.ax - b.ax || a.dir - b.dir || a.yi - b.yi
  );
  const limitK = Math.min(ENGINE2_TOP_K, cands.length);
  for (let i = 0; i < limitK; i++) {
    const c = cands[i];
    if (c.score >= bestLen) break;
    const yMoves = SHORT_Y[c.yi].moves;
    runTwoPhaseZeroGC(c.yc, bestLen - c.lenY, ENGINE2_NODES, (d1, len2) => {
      const raw: number[] = [];
      for (let k = 0; k < d1; k++) raw.push(p1Path[k]);
      for (let k = 0; k < len2; k++) raw.push(p2Path[k]);
      for (let k = 0; k < yMoves.length; k++) raw.push(yMoves[k]);
      record(raw, c.ax, c.dir === 1);
      return bestLen - c.lenY;
    });
  }

  // ---------- Engine 3: 16x 对称破缺极速 MITM (d_Y <= 7, d_X <= 6) ----------
  function checkHits(
    slotStart: number,
    key: number,
    sX: number,
    S: Cubie,
    dx: number,
    ax: number,
    isInv: boolean
  ): void {
    let slot = slotStart;
    while (true) {
      const k = yKeys[slot];
      if (k === 0) break;
      if (k === key) {
        const meta = yMeta[slot];
        const lenY = meta & 7;
        const rem2 = bestLen - dx - lenY;
        if (rem2 >= 0) {
          const sY = meta >>> 3;
          const packed = yMoves[slot];
          const s = SYM_MULT[SYM_INV[sX] * 16 + sY];
          const symOff = s * 18;

          // 构造 M = S * (s * Y * s^-1)^-1 (仅算置换部分，极快)
          tmpCubieA.cp.set(S.cp);
          tmpCubieA.ep.set(S.ep);
          for (let i = lenY - 1; i >= 0; i--) {
            const ym = i === 0 ? 3 : ((packed >>> ((i - 1) * 5)) & 31);
            const conjM = MOVE_SYM[symOff + ym];
            multPermOnlyInto(tmpCubieA, MOVES[INV_MOVE[conjM]], tmpCubieB);
            tmpCubieA.cp.set(tmpCubieB.cp);
            tmpCubieA.ep.set(tmpCubieB.ep);
          }
          const cp = permToIdx(tmpCubieA.cp, 0, 8);
          const ep = permToIdx(tmpCubieA.ep, 0, 8);
          const sp = permToIdx(tmpCubieA.ep, 8, 4, 8);
          const len2 = solvePhase2(cp, ep, sp, rem2);
          if (len2 >= 0) {
            const raw: number[] = [];
            for (let i = 0; i < dx; i++) raw.push(xPath[i]);
            for (let i = len2 - 1; i >= 0; i--) raw.push(INV_MOVE[p2Path[i]]);
            if (lenY > 0) {
              raw.push(MOVE_SYM[symOff + 3]);
              for (let i = 1; i < lenY; i++) {
                raw.push(MOVE_SYM[symOff + ((packed >>> ((i - 1) * 5)) & 31)]);
              }
            }
            record(raw, ax, isInv);
          }
        }
      }
      slot = (slot + 1) & Y_MASK;
    }
  }

  function runMitmDepth(ax: number, dir: number, targetD: number, leafBudget: number): void {
    const isInv = dir === 1;
    const S0 = dir === 0 ? axesCInv[ax] : axesC[ax];
    if (targetD === 0) {
      canonicalizeFast(getTwist(S0.co), getFlip(S0.eo), getSlice(S0.ep));
      const key = (outCanon + 1) >>> 0;
      const slot = (Math.imul(key, 2654435761) >>> (32 - Y_BITS)) & Y_MASK;
      if (yKeys[slot] !== 0) checkHits(slot, key, outSym, S0, 0, ax, isInv);
      return;
    }

    copyCubie(S0, cubiePool[0]);
    let leaves = 0;

    function dfsX(d: number, lastF: number): void {
      if (leaves >= leafBudget) return;
      const curS = cubiePool[d];

      // 叶子层：仅遍历 8 个非 G1 步，零内存写直算 (t, fl, sl)
      if (d === targetD - 1) {
        const scp = curS.cp, sco = curS.co, sep = curS.ep, seo = curS.eo;
        for (let ni = 0; ni < 8; ni++) {
          const face = NON_G1_FACE[ni];
          if (face === lastF) continue;
          if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
          if (++leaves > leafBudget) return;

          const m = NON_G1_MOVES[ni];
          const mv = MOVES[INV_MOVE[m]];
          const mco = mv.co, mep = mv.ep, meo = mv.eo;

          let t = 0;
          for (let i = 0; i < 7; i++) {
            const s = mco[scp[i]] + sco[i];
            t = t * 3 + (s >= 3 ? s - 3 : s);
          }
          let fl = 0;
          for (let i = 0; i < 11; i++) fl = (fl << 1) | (meo[sep[i]] ^ seo[i]);
          let sl = 0, k = 4;
          for (let i = 11; i >= 0; i--) {
            if (mep[sep[i]] >= 8) { if (--k === 0) break; } else { sl += COMB[i * 5 + k - 1]; }
          }

          canonicalizeFast(t, fl, sl);
          const key = (outCanon + 1) >>> 0;
          let slot = (Math.imul(key, 2654435761) >>> (32 - Y_BITS)) & Y_MASK;
          // 99.4% 未命中在此 O(1) 截断，仅命中时才物化 leafCubie
          while (true) {
            const yk = yKeys[slot];
            if (yk === 0) break;
            if (yk === key) {
              xPath[d] = m;
              multPermOnlyInto(mv, curS, leafCubie);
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
        if (face === lastF) continue;
        if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
        xPath[d] = m;
        multCubieInto(MOVES[INV_MOVE[m]], curS, nxtS);
        dfsX(d + 1, face);
        if (leaves >= leafBudget) return;
      }
    }

    dfsX(0, -1);
  }

  // Pass 3A: 6 方向全扫 d_X = 0..5 (极快，立即收紧 bestLen)
  for (let dx = 0; dx <= 5; dx++) {
    if (dx >= bestLen) break;
    for (let ax = 0; ax < 3; ax++) {
      for (let dir = 0; dir < 2; dir++) {
        runMitmDepth(ax, dir, dx, 1_000_000);
      }
    }
  }

  // Pass 3B: 在紧上界下 6 方向深扫 d_X = 6 (与 d_Y <= 7 组成 (6,7)/(7,6) 覆盖)
  if (6 < bestLen && ENGINE3_D6_LEAVES > 0) {
    for (let ax = 0; ax < 3; ax++) {
      for (let dir = 0; dir < 2; dir++) {
        runMitmDepth(ax, dir, 6, ENGINE3_D6_LEAVES);
      }
    }
  }

  // 独立自检：确保 100% 合法解
  copyCubie(C_orig, tmpCubieA);
  for (let i = 0; i < bestSol.length; i++) {
    multCubieInto(tmpCubieA, MOVES[bestSol[i]], tmpCubieB);
    copyCubie(tmpCubieB, tmpCubieA);
  }
  if (!isSolved(tmpCubieA)) throw new Error("Self-verification failed!");

  return bestSol.map((m) => MOVE_NAMES[m]).join(" ");
}
