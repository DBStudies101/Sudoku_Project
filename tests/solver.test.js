import { describe, it, expect } from 'vitest';
import { parse, stringify, emptyGrid, isSolved } from '../src/board.js';
import { solve, countSolutions, hasUniqueSolution, solveWithStats } from '../src/solver.js';
import { mulberry32 } from '../src/rng.js';

const PUZZLE = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
// Widely quoted as one of the hardest puzzles for humans; a computer still solves it quickly
const HARD = '800000000003600000070090200050007000000045700000100030001000068008500010090000400';

// Every given must survive into the solution
const keepsGivens = (puzzle, solution) => puzzle.every((v, i) => v === 0 || v === solution[i]);

describe('solve', () => {
  it('solves a classic puzzle correctly', () => {
    expect(stringify(solve(parse(PUZZLE)))).toBe(SOLUTION);
  });

  it('solves a very hard puzzle', () => {
    const puzzle = parse(HARD);
    const solution = solve(puzzle);
    expect(isSolved(solution)).toBe(true);
    expect(keepsGivens(puzzle, solution)).toBe(true);
  });

  it('does not change the grid it is given', () => {
    const puzzle = parse(PUZZLE);
    const before = [...puzzle];
    solve(puzzle);
    expect(puzzle).toEqual(before);
  });

  it('returns an already-solved grid unchanged', () => {
    expect(stringify(solve(parse(SOLUTION)))).toBe(SOLUTION);
  });

  it('returns null when the givens clash', () => {
    const grid = emptyGrid();
    grid[0] = 5;
    grid[1] = 5;
    expect(solve(grid)).toBeNull();
  });

  it('returns null for a puzzle with no clash but no solution', () => {
    // Row 0 holds 1-8, so its last cell needs a 9, but a 9 already sits in that column
    const grid = emptyGrid();
    for (let c = 0; c < 8; c++) grid[c] = c + 1;
    grid[17] = 9;
    expect(solve(grid)).toBeNull();
    expect(countSolutions(grid)).toBe(0);
  });
});

describe('countSolutions', () => {
  it('finds exactly one solution for a proper puzzle', () => {
    expect(countSolutions(parse(PUZZLE), 5)).toBe(1);
    expect(countSolutions(parse(HARD), 5)).toBe(1);
    expect(hasUniqueSolution(parse(PUZZLE))).toBe(true);
  });

  it('stops counting at the limit instead of enumerating everything', () => {
    // An empty grid has billions of solutions; the limit is what makes this finish at all
    expect(countSolutions(emptyGrid(), 2)).toBe(2);
    expect(countSolutions(emptyGrid(), 5)).toBe(5);
  });

  it('detects a puzzle with more than one solution', () => {
    const grid = parse(SOLUTION);
    for (let i = 0; i < 27; i++) grid[i] = 0; // blank the top three rows
    expect(countSolutions(grid, 2)).toBe(2);
    expect(hasUniqueSolution(grid)).toBe(false);
  });

  it('counts a solved grid as one solution', () => {
    expect(countSolutions(parse(SOLUTION), 2)).toBe(1);
  });
});

describe('random solving (used to build new puzzles)', () => {
  it('fills an empty grid with a valid full solution', () => {
    const grid = solve(emptyGrid(), { rng: mulberry32(1) });
    expect(isSolved(grid)).toBe(true);
  });

  it('gives the same grid for the same seed', () => {
    expect(solve(emptyGrid(), { rng: mulberry32(42) })).toEqual(solve(emptyGrid(), { rng: mulberry32(42) }));
  });

  it('gives different grids for different seeds', () => {
    const grids = new Set();
    for (let seed = 1; seed <= 10; seed++) grids.add(stringify(solve(emptyGrid(), { rng: mulberry32(seed) })));
    expect(grids.size).toBeGreaterThan(1);
  });
});

describe('solveWithStats', () => {
  it('reports how much searching a puzzle took, and the hard one takes more than the easy one', () => {
    const easy = solveWithStats(parse(PUZZLE));
    const hard = solveWithStats(parse(HARD));
    expect(isSolved(easy.solution)).toBe(true);
    expect(hard.nodes).toBeGreaterThan(easy.nodes);
  });
});
