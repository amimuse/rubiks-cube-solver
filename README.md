# Rubik's Cube Solver

A solver for make.fun's **Build the best Rubik's Cube solver** bounty
(`rubiks-cube-solver-01-run-20261129`).

It beats make.fun's own two-phase 1.0.0 house baseline by searching longer:
the baseline stops at its **first** solution of at most 22 moves; this entry
runs the same proven two-phase search (Herbert Kociemba's algorithm, as
cubejs 1.3.2 implements it) but keeps searching for **shorter** solutions
within a fixed, deterministic node budget.

## Results (practice set, 10 cubes)

| | mean solution | score |
|---|---|---|
| House baseline (first ≤ 22) | 21.8 moves | 565,000 |
| **This solver (30M nodes/cube)** | **19.5 moves** | **662,198** |

All 10 cubes solved, verified by the kit's checker. Two runs write the
same bytes (the search counts nodes, never the clock). Total wall time
~15 s, inside the 60 s budget for the whole set.

## Layout

- `main.ts` — the entry. Reads `$MAKEFUN_INPUT_DIR/<id>/cube.txt`
  (54-letter facelet string, Kociemba order) and writes
  `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (moves separated by spaces,
  half-turn metric). `NODES_PER_CUBE = 30_000_000`, `MAX_LENGTH = 22`.
- `cube.mjs` — the cubie model (from cubejs 1.3.2, MIT; see NOTICE).
- `twophase.mjs` — Kociemba's two-phase search (from cubejs 1.3.2, MIT;
  move/pruning tables built once at startup).

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, no dependencies, no install step. Repository is ~25 KB, inside the
1 MiB limit.

## Licence

MIT for the solver code in this repository. `cube.mjs` / `twophase.mjs`
are derived from cubejs 1.3.2 (MIT); see `NOTICE` for its copyright lines.
