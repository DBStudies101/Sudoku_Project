// Puzzle generator.
//
//   1. Build a random complete grid (the solver, trying digits in a seeded random order).
//   2. Remove numbers one at a time. After each removal, check the puzzle still has EXACTLY
//      ONE solution; if the removal made it ambiguous, put the number back.
//   3. Stop at the clue count for the chosen difficulty.
//   4. Rate the puzzle by the logic it needs (rater.js). If that doesn't match the difficulty
//      requested, try the next seed, until one does.
//
// Everything random comes from one seeded generator, so a seed always rebuilds the same puzzle.

import { CELLS, emptyGrid, parse, stringify } from './board.js';
import { solve, countSolutions } from './solver.js';
import { mulberry32, shuffle } from './rng.js';
import { rate } from './rater.js';

// Where each level starts: how many clues to leave (0 = remove as many as possible).
// Clue count only steers the search. The level itself is decided by the logic rating, because
// puzzles with the same number of clues can be very easy or very hard. Measured over 300 seeds:
//   42 clues -> ~98% rate easy      32 clues -> ~50% rate medium      minimal -> 11% hard, 25% expert
export const DIFFICULTY = { easy: 42, medium: 32, hard: 0, expert: 0 };

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

// A well-spread seed for each retry. (Simply adding 1 would send nearby starting seeds down the same
// path, so they would end up on the same puzzle.) Always below 2^31, so it fits a Postgres int.
const retrySeed = (seed, attempt) => Math.floor(mulberry32(seed ^ Math.imul(attempt, 0x9e3779b1))() * 2 ** 31);

// One puzzle from one seed, with no rating check. symmetric: true removes cells in opposite pairs
// (cell i and cell 80 - i), like newspaper puzzles, so the clue count can land one under the target.
function build(seed, difficulty, symmetric) {
  const rng = mulberry32(seed);
  const solution = solve(emptyGrid(), { rng });
  const puzzle = solution.slice();
  const target = DIFFICULTY[difficulty];
  let clues = CELLS;

  // Visit every cell once, in random order
  for (const i of shuffle([...Array(CELLS).keys()], rng)) {
    if (clues <= target) break;
    if (puzzle[i] === 0) continue; // already removed as the partner of an earlier cell

    const mirror = CELLS - 1 - i;
    const cells = symmetric && mirror !== i ? [i, mirror] : [i];
    const saved = cells.map((c) => puzzle[c]);

    cells.forEach((c) => (puzzle[c] = 0));
    if (countSolutions(puzzle, 2) === 1) {
      clues -= cells.length; // still unique: keep the removal
    } else {
      cells.forEach((c, k) => (puzzle[c] = saved[k])); // ambiguous: put the numbers back
    }
  }

  return { seed, difficulty, clues, puzzle: stringify(puzzle), solution: stringify(solution) };
}

// Returns { seed, difficulty, clues, hardest, puzzle, solution }. Puzzle and solution are
// 81-character strings (0 = empty), ready for the database; parse() from board.js makes a grid.
//
// It tries `seed` first, then a series of derived seeds, until a puzzle rates as the requested
// difficulty. The returned seed is the one that worked, so generate({ seed: result.seed, difficulty })
// rebuilds exactly the same puzzle on the first try.
export function generate({ seed = randomSeed(), difficulty = 'medium', symmetric = true, maxAttempts = 500 } = {}) {
  if (!(difficulty in DIFFICULTY)) throw new Error(`Unknown difficulty "${difficulty}"`);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const trySeed = attempt === 0 ? seed : retrySeed(seed, attempt);
    const candidate = build(trySeed, difficulty, symmetric);
    const rating = rate(parse(candidate.puzzle));
    if (rating.label === difficulty) return { ...candidate, hardest: rating.hardest };
  }
  throw new Error(`No ${difficulty} puzzle found in ${maxAttempts} attempts from seed ${seed}`);
}
