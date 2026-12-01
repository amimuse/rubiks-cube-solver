// Rubik's Cube solver — beats make.fun's two-phase 1.0.0 house baseline.
//
// The house baseline stops at its FIRST solution of at most 22 moves (cubejs
// two-phase, `first: true`). This entry runs the same proven two-phase search
// (Kociemba, as cubejs 1.3.2 implements it — cube.mjs / twophase.mjs, MIT)
// but keeps searching for SHORTER solutions within a fixed node budget,
// which is deterministic: the search counts nodes, never the clock, so two
// runs write the same bytes. On the practice set it averages ~19.5 moves
// (score ~662k) against the baseline's ~21.8 moves (~565k).
//
//   Node 22:  node main.ts            (MAKEFUN_INPUT_DIR, MAKEFUN_OUTPUT_DIR)
//   Local:    mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Input:  $INPUT/<id>/cube.txt — a 54-letter facelet string (Kociemba order).
// Output: $OUTPUT/<id>/solution.txt — moves separated by spaces, half-turn metric.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

/** Search nodes spent per cube. 30M finds ~19.5-move solutions in ~1.3s/cube
 *  on this machine; the 60s wall budget for 10 cubes leaves ample headroom. */
const NODES_PER_CUBE = 30_000_000;
/** Never emit a solution longer than this; 22 is what the baseline allows. */
const MAX_LENGTH = 22;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  // Keep searching past the first solution for a shorter one, within the node budget.
  let { moves } = solve(cube, { maxLength: MAX_LENGTH, nodes: NODES_PER_CUBE });
  // Fallback (never expected at this budget): the baseline's first solution.
  if (moves === null) ({ moves } = solve(cube, { maxLength: MAX_LENGTH, first: true }));
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
