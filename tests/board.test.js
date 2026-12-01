import { describe, it, expect } from 'vitest';
import {
  CELLS, ALL_DIGITS, PEERS, UNITS, rowOf, colOf, boxOf, bit, countBits, maskToDigits,
  parse, stringify, emptyGrid, candidates, isValidMove, findConflicts, isSolved,
} from '../src/board.js';

// A well-known puzzle and its solution
const PUZZLE = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

describe('cell geometry', () => {
  it('maps indexes to row, column and box', () => {
    expect([rowOf(0), colOf(0), boxOf(0)]).toEqual([0, 0, 0]);
    expect([rowOf(80), colOf(80), boxOf(80)]).toEqual([8, 8, 8]);
    expect([rowOf(40), colOf(40), boxOf(40)]).toEqual([4, 4, 4]); // centre
    expect([rowOf(8), colOf(8), boxOf(8)]).toEqual([0, 8, 2]); // top-right corner
  });

  it('gives every cell exactly 20 distinct peers, never itself', () => {
    for (let i = 0; i < CELLS; i++) {
      expect(PEERS[i]).toHaveLength(20);
      expect(new Set(PEERS[i]).size).toBe(20);
      expect(PEERS[i]).not.toContain(i);
    }
  });

  it('is symmetric: if A is a peer of B, B is a peer of A', () => {
    for (let i = 0; i < CELLS; i++) for (const p of PEERS[i]) expect(PEERS[p]).toContain(i);
  });

  it('has 27 units of 9 cells, with each cell in exactly 3 of them', () => {
    expect(UNITS).toHaveLength(27);
    for (const unit of UNITS) expect(new Set(unit).size).toBe(9);
    for (let i = 0; i < CELLS; i++) expect(UNITS.filter((u) => u.includes(i))).toHaveLength(3);
  });
});

describe('digit masks', () => {
  it('stores digit d as bit d-1', () => {
    expect(bit(1)).toBe(1);
    expect(bit(9)).toBe(256);
  });

  it('counts and lists the digits in a mask', () => {
    const mask = bit(1) | bit(4) | bit(9);
    expect(countBits(mask)).toBe(3);
    expect(maskToDigits(mask)).toEqual([1, 4, 9]);
    expect(countBits(ALL_DIGITS)).toBe(9);
    expect(maskToDigits(0)).toEqual([]);
  });
});

describe('parse / stringify', () => {
  it('round-trips a puzzle', () => {
    expect(stringify(parse(PUZZLE))).toBe(PUZZLE);
  });

  it('treats . as empty and ignores whitespace', () => {
    const grid = parse('5.3 ' + '.'.repeat(78));
    expect(grid[0]).toBe(5);
    expect(grid[1]).toBe(0);
    expect(grid[2]).toBe(3);
  });

  it('rejects the wrong length and bad characters', () => {
    expect(() => parse('123')).toThrow(/81/);
    expect(() => parse('x'.repeat(81))).toThrow(/Invalid/);
  });
});

describe('candidates and moves', () => {
  const puzzle = parse(PUZZLE);

  it('finds the legal digits for a cell (checked by hand for the top row, third cell)', () => {
    // row has 5,3,7; column has 8; box has 5,3,6,9,8  ->  1, 2 and 4 are left
    expect(maskToDigits(candidates(puzzle, 2))).toEqual([1, 2, 4]);
  });

  it('always keeps the true solution digit as a candidate', () => {
    const solution = parse(SOLUTION);
    puzzle.forEach((v, i) => {
      if (v === 0) expect(candidates(puzzle, i) & bit(solution[i])).not.toBe(0);
    });
  });

  it('isValidMove agrees with candidates for every digit', () => {
    for (let d = 1; d <= 9; d++) {
      expect(isValidMove(puzzle, 2, d)).toBe([1, 2, 4].includes(d));
    }
  });

  it('leaves only one candidate in every cell of a solved grid', () => {
    const solved = parse(SOLUTION);
    solved.forEach((v, i) => expect(candidates(solved, i)).toBe(bit(v)));
  });

  it('has all 9 candidates on an empty grid', () => {
    expect(candidates(emptyGrid(), 40)).toBe(ALL_DIGITS);
  });
});

describe('conflicts and solved', () => {
  it('finds no conflicts in a valid puzzle or its solution', () => {
    expect(findConflicts(parse(PUZZLE)).size).toBe(0);
    expect(findConflicts(parse(SOLUTION)).size).toBe(0);
  });

  it('flags both cells of a duplicate in a row, a column and a box', () => {
    const row = emptyGrid(); row[0] = 5; row[8] = 5;
    expect([...findConflicts(row)].sort((a, b) => a - b)).toEqual([0, 8]);

    const col = emptyGrid(); col[0] = 7; col[72] = 7;
    expect([...findConflicts(col)].sort((a, b) => a - b)).toEqual([0, 72]);

    const box = emptyGrid(); box[0] = 2; box[20] = 2; // same box, different row and column
    expect([...findConflicts(box)].sort((a, b) => a - b)).toEqual([0, 20]);
  });

  it('recognises a solved grid, and rejects unfinished or broken ones', () => {
    expect(isSolved(parse(SOLUTION))).toBe(true);
    expect(isSolved(parse(PUZZLE))).toBe(false);

    const broken = parse(SOLUTION);
    [broken[0], broken[1]] = [broken[1], broken[0]]; // swap two cells: still full, but wrong
    expect(isSolved(broken)).toBe(false);
  });
});
