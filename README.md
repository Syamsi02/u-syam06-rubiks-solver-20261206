# Rubik's Cube Solver — make.fun bounty entry

A fast two-phase (Kociemba-style) 3x3x3 Rubik's Cube solver in TypeScript (Node stdlib only), built for the make.fun bounty "Build the best Rubik's Cube solver, 6 December 2026".

## Approach

- **Cubie model** with orientation/permutation coordinates (twist, flip, slice, corner/edge permutation).
- **Phase 1** searches for a state in the G1 subgroup (oriented corners/edges, E-slice edges in place) using iterative deepening over precomputed pruning tables (twist/flip/slice, BFS-verified).
- **Phase 2** solves within G1 using exact coordinate pruning (CP/EP/SP) and best-first move ordering.
- Phase-1 prefixes are enumerated lazily and tested against phase 2 as they are found, so the first good combination wins early; multiple depths (minimal, 11, 10) and a twist-ordered retry are tried within a fixed node budget.
- Deterministic; solves all 10 practice cubes in ~60s total.

## Run

```
node /bot/main.ts
```

Reads `MAKEFUN_INPUT_DIR` (per-instance `cube.txt` facelet strings) and writes `MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (space-separated move string, half-turn metric).

## Practice-set results (kit scorer)

| instance | moves | points |
|----------|-------|--------|
| i001 | 21 | 664 |
| i002 | 22 | 524 |
| i003 | 22 | 572 |
| i004 | 22 | 524 |
| i005 | 21 | 664 |
| i006 | 22 | 524 |
| i007 | 28 | 461 |
| i008 | 19 | 699 |
| i009 | 20 | 650 |
| i010 | 21 | 608 |

**Total: 589,060** (house baseline 585,405; all 10 answered, all pass).
