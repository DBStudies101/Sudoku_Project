// Backtracking Sudoku solver.
//
// Idea: pick an empty cell, try each of its candidate digits, and recurse. If a branch hits a
// cell with no candidates, undo and try the next digit. The key speed-up is WHICH cell to pick:
// always the one with the fewest candidates (the "most constrained" cell). Cells with one
// candidate are forced moves, and cells with zero candidates reveal a dead end immediately.

import { CELLS, candidates, countBits, maskToDigits, findConflicts } from './board.js';
import { shuffle } from './rng.js';

// The empty cell with the fewest candidates, or null if the grid is full
function mostConstrained(grid) {
  let best = null;
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] !== 0) continue;
    const mask = candidates(grid, i);
    const n = countBits(mask);
    if (best === null || n < best.n) {
      best = { index: i, mask, n };
      if (n <= 1) break; // can't beat 0 (dead end) or 1 (forced move)
    }
  }
  return best;
}

// Depth-first search. Stops as soon as `limit` solutions are found.
// Returns true when the limit has been reached (so callers up the stack can stop too).
function search(grid, state) {
  state.nodes++;
  const cell = mostConstrained(grid);

  if (cell === null) {
    // No empty cells left: this grid is a solution
    state.count++;
    if (state.first === null) state.first = grid.slice();
    return state.count >= state.limit;
  }
  if (cell.n === 0) return false; // dead end

  let digits = maskToDigits(cell.mask);
  if (state.rng) digits = shuffle(digits, state.rng); // random order gives random solutions

  for (const d of digits) {
    grid[cell.index] = d;
    if (search(grid, state)) {
      grid[cell.index] = 0;
      return true;
    }
  }
  grid[cell.index] = 0; // undo before backtracking
  return false;
}

function run(grid, limit, rng) {
  const state = { limit, rng, count: 0, first: null, nodes: 0 };
  // A grid whose givens already clash has no solution (and the search would not notice)
  if (findConflicts(grid).size === 0) search(grid.slice(), state); // work on a copy
  return state;
}

// How many solutions exist, counting no further than `limit`.
// With limit = 2 this answers "is the puzzle unique?" without enumerating everything.
export const countSolutions = (grid, limit = 2) => run(grid, limit, null).count;

export const hasUniqueSolution = (grid) => countSolutions(grid, 2) === 1;

// First solution found, or null. Pass { rng } to get a random one (the generator uses this).
export const solve = (grid, { rng = null } = {}) => run(grid, 1, rng).first;

// Same as solve, but also reports how many search nodes (guesses) it took
export function solveWithStats(grid) {
  const state = run(grid, 1, null);
  return { solution: state.first, nodes: state.nodes };
}
