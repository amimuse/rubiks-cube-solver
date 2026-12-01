import * as fs from "node:fs";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ===================== 可调确定性预算参数 =====================
// 建议先在练习集测总耗时，若 < 25s 可成倍调大以下 3 个参数以进一步压低步数
const ENGINE_A_NODES = 2_500_000; // Engine A：6 轴 Two-Phase 每方向节点预算
const SANDWICH_TOP_K = 900;       // Engine B：G1-Sandwich 选取最优前 K 个候选
const SANDWICH_NODES = 30_000;    // Engine B：每个 Sandwich 候选的节点预算
const MAX_SANDWICH_Y = 3;         // Sandwich 尾段 Y 最大长度 (1..3 -> 1556 条)

// ===================== 魔方基础定义 (Kociemba 顺序) =====================
// U:0..8, R:9..17, F:18..26, D:27..35, L:36..44, B:45..53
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

interface Cubie {
  cp: Uint8Array;
  co: Uint8Array;
  ep: Uint8Array;
  eo: Uint8Array;
}

function makeCubie(cp: number[], co: number[], ep: number[], eo: number[]): Cubie {
  return {
    cp: Uint8Array.from(cp),
    co: Uint8Array.from(co),
    ep: Uint8Array.from(ep),
    eo: Uint8Array.from(eo),
  };
}

const ID: Cubie = makeCubie(
  [0, 1, 2, 3, 4, 5, 6, 7],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
);

function multCubie(a: Cubie, b: Cubie): Cubie {
  const cp = new Uint8Array(8), co = new Uint8Array(8);
  const ep = new Uint8Array(12), eo = new Uint8Array(12);
  for (let i = 0; i < 8; i++) {
    const k = b.cp[i];
    cp[i] = a.cp[k];
    co[i] = (a.co[k] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const k = b.ep[i];
    ep[i] = a.ep[k];
    eo[i] = (a.eo[k] + b.eo[i]) & 1;
  }
  return { cp, co, ep, eo };
}

function invCubie(a: Cubie): Cubie {
  const cp = new Uint8Array(8), co = new Uint8Array(8);
  const ep = new Uint8Array(12), eo = new Uint8Array(12);
  for (let i = 0; i < 8; i++) {
    const k = a.cp[i];
    cp[k] = i;
    co[k] = (3 - a.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const k = a.ep[i];
    ep[k] = i;
    eo[k] = a.eo[i];
  }
  return { cp, co, ep, eo };
}

function isSolved(a: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (a.cp[i] !== i || a.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (a.ep[i] !== i || a.eo[i] !== 0) return false;
  return true;
}

const BASE_MOVES: Cubie[] = [
  // U
  makeCubie([3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0],
            [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  // R
  makeCubie([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2],
            [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  // F
  makeCubie([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0],
            [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
  // D
  makeCubie([0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0],
            [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  // L
  makeCubie([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0],
            [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  // B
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

// 经代数验证的 3 轴旋转 S_URF3 (映射 U->F, R->U, F->R, D->B, L->D, B->L)
const S_URF3: Cubie = makeCubie(
  [0, 4, 5, 1, 3, 7, 6, 2],
  [1, 2, 1, 2, 2, 1, 2, 1],
  [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2],
  [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1]
);
const S_URF3_INV = invCubie(S_URF3);

function conjURF3(c: Cubie): Cubie {
  return multCubie(multCubie(S_URF3, c), S_URF3_INV);
}

// 3 轴逆映射表：将轴 1/2 的解法映射回标准 UD 坐标系
const URF3_MOVE_MAP = new Int8Array(18);
for (let m = 0; m < 18; m++) {
  const cm = conjURF3(MOVES[m]);
  for (let k = 0; k < 18; k++) {
    let ok = true;
    for (let i = 0; i < 8; i++) if (cm.cp[i] !== MOVES[k].cp[i] || cm.co[i] !== MOVES[k].co[i]) { ok = false; break; }
    if (ok) for (let i = 0; i < 12; i++) if (cm.ep[i] !== MOVES[k].ep[i] || cm.eo[i] !== MOVES[k].eo[i]) { ok = false; break; }
    if (ok) { URF3_MOVE_MAP[m] = k; break; }
  }
}
const AX_INV_MAP: Int8Array[] = [
  Int8Array.from({ length: 18 }, (_, i) => i),
  Int8Array.from({ length: 18 }, (_, i) => URF3_MOVE_MAP[URF3_MOVE_MAP[i]]),
  Int8Array.from({ length: 18 }, (_, i) => URF3_MOVE_MAP[i]),
];

// ===================== 面块串解析 =====================
function parseFacelets(str: string): Cubie {
  const s = str.trim();
  if (s.length !== 54) throw new Error(`Invalid facelet length: ${s.length}`);
  // 按中心块动态识别颜色映射，兼容任意字母表示
  const centerMap = new Map<string, number>();
  for (let i = 0; i < 6; i++) centerMap.set(s[i * 9 + 4], i);
  const f = new Uint8Array(54);
  for (let i = 0; i < 54; i++) {
    const c = centerMap.get(s[i]);
    if (c === undefined) throw new Error(`Unknown facelet char: ${s[i]}`);
    f[i] = c;
  }
  const cp = new Uint8Array(8), co = new Uint8Array(8);
  const ep = new Uint8Array(12), eo = new Uint8Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) {
      const col = f[CORNER_FACELET[i][ori]];
      if (col === 0 || col === 3) break;
    }
    const c1 = f[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = f[CORNER_FACELET[i][(ori + 2) % 3]];
    for (let j = 0; j < 8; j++) {
      if (c1 === CORNER_COLOR[j][1] && c2 === CORNER_COLOR[j][2]) {
        cp[i] = j; co[i] = ori; break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    const c0 = f[EDGE_FACELET[i][0]], c1 = f[EDGE_FACELET[i][1]];
    for (let j = 0; j < 12; j++) {
      if (c0 === EDGE_COLOR[j][0] && c1 === EDGE_COLOR[j][1]) {
        ep[i] = j; eo[i] = 0; break;
      }
      if (c0 === EDGE_COLOR[j][1] && c1 === EDGE_COLOR[j][0]) {
        ep[i] = j; eo[i] = 1; break;
      }
    }
  }
  return { cp, co, ep, eo };
}

// ===================== 坐标编码与解码 =====================
const COMB: number[][] = Array.from({ length: 13 }, () => new Array(5).fill(0));
for (let n = 0; n <= 12; n++) {
  COMB[n][0] = 1;
  for (let k = 1; k <= Math.min(n, 4); k++) COMB[n][k] = COMB[n - 1][k - 1] + COMB[n - 1][k];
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
    if (ep[i] >= 8) {
      if (--k === 0) break;
    } else {
      s += COMB[i][k - 1];
    }
  }
  return s;
}
function setSlice(s: number): Uint8Array {
  const ep = new Uint8Array(12);
  let k = 4, other = 0, sl = 8;
  for (let i = 11; i >= 0; i--) {
    if (k > 0 && s >= COMB[i][k - 1]) {
      s -= COMB[i][k - 1]; ep[i] = other++;
    } else if (k > 0) {
      ep[i] = sl++; k--;
    } else {
      ep[i] = other++;
    }
  }
  return ep;
}
function permToIdx(arr: Uint8Array | number[], offset: number, n: number, sub = 0): number {
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let cnt = 0;
    const ai = arr[offset + i] - sub;
    for (let j = i + 1; j < n; j++) {
      if (arr[offset + j] - sub < ai) cnt++;
    }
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

// ===================== 运行时构建 Move 表与剪枝表 =====================
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const cpMove = new Uint16Array(40320 * 10);
const epMove = new Uint16Array(40320 * 10);
const spMove = new Uint8Array(24 * 10);

const prunTS = new Uint8Array(2187 * 495);
const prunFS = new Uint8Array(2048 * 495);
const prunCP = new Uint8Array(40320 * 24);
const prunEP = new Uint8Array(40320 * 24);

interface ShortYEntry {
  moves: Int8Array;
  cubie: Cubie;
}
const SHORT_Y: ShortYEntry[] = [];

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
    const aOff = a * nMoves;
    const bOff = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ns = moveA[aOff + m] * nB + moveB[bOff + m];
      if (out[ns] === 255) {
        out[ns] = d;
        q[tail++] = ns;
      }
    }
  }
}

function initTables(): void {
  // Phase 1 Move 表
  for (let t = 0; t < 2187; t++) {
    const c: Cubie = { cp: ID.cp, co: setTwist(t), ep: ID.ep, eo: ID.eo };
    for (let m = 0; m < 18; m++) twistMove[t * 18 + m] = getTwist(multCubie(c, MOVES[m]).co);
  }
  for (let fl = 0; fl < 2048; fl++) {
    const c: Cubie = { cp: ID.cp, co: ID.co, ep: ID.ep, eo: setFlip(fl) };
    for (let m = 0; m < 18; m++) flipMove[fl * 18 + m] = getFlip(multCubie(c, MOVES[m]).eo);
  }
  for (let sl = 0; sl < 495; sl++) {
    const c: Cubie = { cp: ID.cp, co: ID.co, ep: setSlice(sl), eo: ID.eo };
    for (let m = 0; m < 18; m++) sliceMove[sl * 18 + m] = getSlice(multCubie(c, MOVES[m]).ep);
  }

  // Phase 2 Move 表
  const tmp8 = new Uint8Array(8);
  const tmp4 = new Uint8Array(4);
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

  // BFS 构建 4 张剪枝表
  buildBFSPrun(prunTS, twistMove, sliceMove, 2187, 495, 18);
  buildBFSPrun(prunFS, flipMove, sliceMove, 2048, 495, 18);
  buildBFSPrun(prunCP, cpMove, spMove, 40320, 24, 10);
  buildBFSPrun(prunEP, epMove, spMove, 40320, 24, 10);

  // 预生成 Sandwich 短尾段 Y (长度 1..MAX_SANDWICH_Y，首步不在 G1 内)
  const yPath: number[] = [];
  function genY(d: number, lim: number, lastF: number, cur: Cubie): void {
    if (d === lim) {
      SHORT_Y.push({ moves: Int8Array.from(yPath), cubie: cur });
      return;
    }
    for (let m = 0; m < 18; m++) {
      if (d === 0 && IS_G1[m]) continue;
      const face = (m / 3) | 0;
      if (face === lastF) continue;
      if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
      yPath.push(m);
      genY(d + 1, lim, face, multCubie(cur, MOVES[m]));
      yPath.pop();
    }
  }
  for (let l = 1; l <= MAX_SANDWICH_Y; l++) genY(0, l, -1, ID);
}

// ===================== 步数化简与合并 =====================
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

// ===================== Phase 2 IDA* (零 GC 热循环) =====================
const p2Path = new Int8Array(32);

function ida2(rem: number, lastF: number, cp: number, ep: number, sp: number, depth: number): boolean {
  const h1 = prunCP[cp * 24 + sp];
  const h2 = prunEP[ep * 24 + sp];
  const h = h1 > h2 ? h1 : h2;
  if (h > rem) return false;
  if (h === 0) return true;
  const cpOff = cp * 10, epOff = ep * 10, spOff = sp * 10;
  for (let mi = 0; mi < 10; mi++) {
    const face = G1_FACE[mi];
    if (face === lastF) continue;
    if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
    p2Path[depth] = G1_MOVES[mi];
    if (ida2(rem - 1, face, cpMove[cpOff + mi], epMove[epOff + mi], spMove[spOff + mi], depth + 1)) {
      return true;
    }
  }
  return false;
}

function solvePhase2(cp: number, ep: number, sp: number, maxD: number): number {
  const h1 = prunCP[cp * 24 + sp];
  const h2 = prunEP[ep * 24 + sp];
  const lb = h1 > h2 ? h1 : h2;
  if (lb > maxD) return -1;
  if (lb === 0) return 0;
  for (let lim = lb; lim <= maxD; lim++) {
    if (ida2(lim, -1, cp, ep, sp, 0)) return lim;
  }
  return -1;
}

// ===================== Phase 1 + Phase 2 联合搜索 =====================
const p1Path = new Int8Array(32);

function runTwoPhase(
  C: Cubie,
  maxTotalLen: number,
  nodeBudget: number,
  onSolution: (sol: number[]) => number
): void {
  const t0 = getTwist(C.co), f0 = getFlip(C.eo), sl0 = getSlice(C.ep);
  const lb1 = Math.max(prunTS[t0 * 495 + sl0], prunFS[f0 * 495 + sl0]);
  let nodes = 0;
  let curLimit = maxTotalLen;

  function ida1(d: number, rem: number, lastF: number, t: number, fl: number, sl: number): void {
    if (++nodes > nodeBudget) return;
    const h1 = prunTS[t * 495 + sl];
    const h2 = prunFS[fl * 495 + sl];
    const h = h1 > h2 ? h1 : h2;
    if (h > rem) return;
    if (rem === 0) {
      // 命中 G1，计算精确 Cubie 并调用 Phase 2
      let M = C;
      for (let i = 0; i < d; i++) M = multCubie(M, MOVES[p1Path[i]]);
      const cp = permToIdx(M.cp, 0, 8);
      const ep = permToIdx(M.ep, 0, 8);
      const sp = permToIdx(M.ep, 8, 4, 8);
      // 放宽 1 步以捕捉边界合并机会
      const rem2 = curLimit - d;
      if (rem2 < 0) return;
      const len2 = solvePhase2(cp, ep, sp, rem2);
      if (len2 >= 0) {
        const raw: number[] = [];
        for (let i = 0; i < d; i++) raw.push(p1Path[i]);
        for (let i = 0; i < len2; i++) raw.push(p2Path[i]);
        curLimit = onSolution(raw);
      }
      return;
    }
    const tOff = t * 18, fOff = fl * 18, sOff = sl * 18;
    for (let m = 0; m < 18; m++) {
      if (rem === 1 && IS_G1[m]) continue; // Phase 1 末步不落在 G1 内
      const face = (m / 3) | 0;
      if (face === lastF) continue;
      if (lastF !== -1 && face === OPP_FACE[lastF] && face < lastF) continue;
      p1Path[d] = m;
      ida1(d + 1, rem - 1, face, twistMove[tOff + m], flipMove[fOff + m], sliceMove[sOff + m]);
      if (nodes > nodeBudget || d + 1 >= curLimit) return;
    }
  }

  for (let lim = lb1; lim < curLimit; lim++) {
    if (nodes > nodeBudget) break;
    ida1(0, lim, -1, t0, f0, sl0);
  }
}

// ===================== 混合主求解器 (Engine A + Engine B) =====================
function solveCube(C_orig: Cubie): number[] {
  if (isSolved(C_orig)) return [];

  let bestLen = 26;
  let bestSol: number[] = [];

  const axesC: Cubie[] = [C_orig, conjURF3(C_orig), ID];
  axesC[2] = conjURF3(axesC[1]);
  const axesCInv: Cubie[] = [invCubie(axesC[0]), invCubie(axesC[1]), invCubie(axesC[2])];

  function recordCandidate(raw: number[], ax: number, isInv: boolean): number {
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
    return bestLen - 1;
  }

  // ---- Engine A: 6 轴深度 Two-Phase IDA* ----
  for (let ax = 0; ax < 3; ax++) {
    runTwoPhase(axesC[ax], bestLen - 1, ENGINE_A_NODES, (raw) => recordCandidate(raw, ax, false));
    runTwoPhase(axesCInv[ax], bestLen - 1, ENGINE_A_NODES, (raw) => recordCandidate(raw, ax, true));
  }

  // ---- Engine B: G1-Sandwich (Y * C * X * M = I <=> C * X * M * Y = I) ----
  interface Cand {
    score: number;
    lenY: number;
    ax: number;
    dir: number; // 0 = normal, 1 = inverse
    yi: number;
    yc: Cubie;
  }
  const cands: Cand[] = [];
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

  // 严格确定性排序
  cands.sort((a, b) =>
    a.score - b.score ||
    a.lenY - b.lenY ||
    a.ax - b.ax ||
    a.dir - b.dir ||
    a.yi - b.yi
  );

  const limitK = Math.min(SANDWICH_TOP_K, cands.length);
  for (let i = 0; i < limitK; i++) {
    const c = cands[i];
    if (c.score >= bestLen) break;
    const yMoves = SHORT_Y[c.yi].moves;
    runTwoPhase(c.yc, bestLen - c.lenY, SANDWICH_NODES, (rawXM) => {
      const full = rawXM.slice();
      for (let k = 0; k < yMoves.length; k++) full.push(yMoves[k]);
      return recordCandidate(full, c.ax, c.dir === 1) - c.lenY + 1;
    });
  }

  // 独立自检：确保解 100% 合法
  let check = C_orig;
  for (let i = 0; i < bestSol.length; i++) check = multCubie(check, MOVES[bestSol[i]]);
  if (!isSolved(check)) throw new Error("Self-verification failed!");

  return bestSol;
}

// ===================== CLI 入口 (make.fun harness 接口) =====================
// Input:  $INPUT/<id>/cube.txt — 54 字母面块串 (Kociemba 顺序)
// Output: $OUTPUT/<id>/solution.txt — 空格分隔的 move 串，半转 metric
// 本地测试: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
const I = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const O = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

function main(): void {
  initTables();
  for (const id of readdirSync(I).sort()) {
    const cube = parseFacelets(readFileSync(join(I, id, "cube.txt"), "utf8").trim());
    const sol = solveCube(cube);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, "solution.txt"), sol.map((m) => MOVE_NAMES[m]).join(" ") + "\n");
  }
}

main();
