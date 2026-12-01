import { describe, it, expect } from 'vitest';
import { parse, bit, ALL_DIGITS, emptyGrid, CELLS } from '../src/board.js';
import { rate, solveByLogic, startState, findSingle, TECHNIQUES } from '../src/rater.js';
import { generate, DIFFICULTY } from '../src/generator.js';

const CLASSIC = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
// Widely quoted as one of the hardest puzzles for humans: none of our techniques can even start on it
const ARTO = '800000000003600000070090200050007000000045700000100030001000068008500010090000400';

const technique = (name) => TECHNIQUES.find((t) => t.name === name).apply;

// A blank position where every cell could still be anything, to hand-craft a situation for one technique
const blank = () => ({ grid: emptyGrid(), cand: Array(CELLS).fill(ALL_DIGITS) });
const has = (s, i, d) => (s.cand[i] & bit(d)) !== 0;

describe('each technique, on a hand-built position', () => {
  it('do nothing when there is nothing to find', () => {
    for (const t of TECHNIQUES) {
      const s = blank();
      expect(t.apply(s)).toBe(false);
      expect(s.cand).toEqual(blank().cand);
    }
  });

  it('naked single: a cell with one candidate gets that digit, and its peers lose it', () => {
    const s = blank();
    s.cand[0] = bit(7);
    expect(technique('naked single')(s)).toBe(true);
    expect(s.grid[0]).toBe(7);
    expect(has(s, 1, 7)).toBe(false); // same row
    expect(has(s, 9, 7)).toBe(false); // same column
    expect(has(s, 10, 7)).toBe(false); // same box
    expect(has(s, 40, 7)).toBe(true); // unrelated cell keeps it
  });

  it('hidden single: a digit with only one spot in a row goes there', () => {
    const s = blank();
    for (let c = 0; c < 9; c++) if (c !== 3) s.cand[c] &= ~bit(5); // 5 can only go in cell 3 of row 0
    expect(technique('hidden single')(s)).toBe(true);
    expect(s.grid[3]).toBe(5);
  });

  it('locked candidates (pointing): a digit confined to one row of a box leaves the rest of that row', () => {
    const s = blank();
    for (const i of [9, 10, 11, 18, 19, 20]) s.cand[i] &= ~bit(7); // in box 0, 7 only in cells 0,1,2
    expect(technique('locked candidates')(s)).toBe(true);
    for (const i of [3, 4, 5, 6, 7, 8]) expect(has(s, i, 7)).toBe(false);
    for (const i of [0, 1, 2]) expect(has(s, i, 7)).toBe(true);
  });

  it('naked pair: two cells sharing the same two candidates clear them from the rest of the unit', () => {
    const s = blank();
    s.cand[0] = s.cand[1] = bit(1) | bit(2);
    expect(technique('naked pair')(s)).toBe(true);
    for (let i = 2; i < 9; i++) expect([has(s, i, 1), has(s, i, 2)]).toEqual([false, false]);
    expect(s.cand[0]).toBe(bit(1) | bit(2));
  });

  it('hidden pair: two digits that fit only in the same two cells strip everything else from them', () => {
    const s = blank();
    for (let c = 2; c < 9; c++) s.cand[c] &= ~(bit(1) | bit(2)); // 1 and 2 only fit cells 0 and 1 of row 0
    expect(technique('hidden pair')(s)).toBe(true);
    expect(s.cand[0]).toBe(bit(1) | bit(2));
    expect(s.cand[1]).toBe(bit(1) | bit(2));
  });

  it('x-wing: a digit confined to the same two columns in two rows clears those columns elsewhere', () => {
    const s = blank();
    for (const r of [0, 5]) for (let c = 0; c < 9; c++) if (c !== 2 && c !== 6) s.cand[r * 9 + c] &= ~bit(4);
    expect(technique('x-wing')(s)).toBe(true);
    for (let r = 0; r < 9; r++) {
      if (r === 0 || r === 5) continue;
      expect([has(s, r * 9 + 2, 4), has(s, r * 9 + 6, 4)]).toEqual([false, false]);
    }
    expect(has(s, 0 * 9 + 2, 4)).toBe(true); // the wing's own corners stay
  });
});

describe('solveByLogic and rate', () => {
  it('solves an easy puzzle with naked singles alone', () => {
    const r = rate(parse(CLASSIC));
    expect(r.solved).toBe(true);
    expect(r.label).toBe('easy');
    expect(Object.keys(r.counts)).toEqual(['naked single']);
  });

  it('gives up, and rates expert, when no technique applies', () => {
    const r = rate(parse(ARTO));
    expect(r.solved).toBe(false);
    expect(r.label).toBe('expert');
    expect(r.hardest).toBe('advanced technique or guessing');
  });

  it('rates a finished grid as easy with no steps', () => {
    const r = rate(parse(SOLUTION));
    expect(r.solved).toBe(true);
    expect(r.label).toBe('easy');
    expect(r.counts).toEqual({});
  });

  it('does not change the grid it is given', () => {
    const grid = parse(CLASSIC);
    const before = [...grid];
    solveByLogic(grid);
    expect(grid).toEqual(before);
  });

  it('starts a state with each empty cell holding its legal digits', () => {
    const s = startState(parse(CLASSIC));
    expect(s.cand[2]).toBe(bit(1) | bit(2) | bit(4));
    expect(s.cand[0]).toBe(0); // a given has no candidates
  });
});

describe('soundness: logic must never contradict the true solution', () => {
  // The most important property. A technique that removes a correct candidate would
  // silently produce wrong ratings, so check it against known solutions.
  for (const difficulty of Object.keys(DIFFICULTY)) {
    it(`${difficulty}: 5 puzzles`, () => {
      for (let seed = 1; seed <= 5; seed++) {
        const { puzzle, solution } = generate({ seed, difficulty });
        const truth = parse(solution);
        const r = solveByLogic(parse(puzzle));
        r.grid.forEach((v, i) => {
          if (v !== 0) expect(v).toBe(truth[i]); // never places a wrong digit
          else expect(r.cand[i] & bit(truth[i])).not.toBe(0); // never removes the right one
        });
        if (r.solved) expect(r.grid).toEqual(truth);
      }
    });
  }
});

describe('findSingle (used for hints)', () => {
  it('finds a naked single on the classic puzzle, and its digit is the true one', () => {
    const grid = parse(CLASSIC);
    const found = findSingle(grid);
    expect(found.technique).toBe('naked single');
    expect(found.digit).toBe(parse(SOLUTION)[found.cell]);
  });

  it('finds nothing on a puzzle where no single exists', () => {
    expect(findSingle(parse(ARTO))).toBeNull();
  });

  it('finds nothing on a finished grid', () => {
    expect(findSingle(parse(SOLUTION))).toBeNull();
  });

  it('does not change the grid it is given', () => {
    const grid = parse(CLASSIC);
    const before = [...grid];
    findSingle(grid);
    expect(grid).toEqual(before);
  });

  it('is always right: every single it finds matches the true solution', () => {
    for (const difficulty of ['easy', 'medium', 'hard']) {
      for (let seed = 1; seed <= 4; seed++) {
        const { puzzle, solution } = generate({ seed, difficulty });
        const truth = parse(solution);
        const grid = parse(puzzle);
        // keep taking singles until none are left, checking each one
        for (let step = 0; step < 81; step++) {
          const found = findSingle(grid);
          if (!found) break;
          expect(found.digit).toBe(truth[found.cell]);
          grid[found.cell] = found.digit;
        }
      }
    }
  });

  it('labels a hidden single with the unit it was found in', () => {
    // Medium puzzles need hidden singles; replay singles until one shows up
    const { puzzle } = generate({ seed: 1, difficulty: 'medium' });
    const grid = parse(puzzle);
    let hidden = null;
    for (let step = 0; step < 81 && !hidden; step++) {
      const found = findSingle(grid);
      if (!found) break;
      if (found.technique === 'hidden single') hidden = found;
      else grid[found.cell] = found.digit;
    }
    expect(hidden).not.toBeNull();
    expect(hidden.unit).toBeGreaterThanOrEqual(0);
    expect(hidden.unit).toBeLessThan(27);
  });
});

