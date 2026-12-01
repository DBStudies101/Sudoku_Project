import { describe, it, expect } from 'vitest';
import { parse, isSolved, CELLS } from '../src/board.js';
import { countSolutions, hasUniqueSolution } from '../src/solver.js';
import { generate, DIFFICULTY } from '../src/generator.js';
import { rate } from '../src/rater.js';

const countClues = (text) => [...text].filter((c) => c !== '0').length;

describe('generate', () => {
  it('rebuilds the identical puzzle from the same seed', () => {
    expect(generate({ seed: 123, difficulty: 'hard' })).toEqual(generate({ seed: 123, difficulty: 'hard' }));
  });

  it('gives different puzzles for different seeds', () => {
    const puzzles = new Set();
    for (let seed = 1; seed <= 8; seed++) puzzles.add(generate({ seed }).puzzle);
    expect(puzzles.size).toBe(8);
  });

  it('returns a valid, fully solved grid as the solution', () => {
    const { solution } = generate({ seed: 5 });
    expect(solution).toHaveLength(CELLS);
    expect(isSolved(parse(solution))).toBe(true);
  });

  it('keeps every clue consistent with the solution', () => {
    const { puzzle, solution } = generate({ seed: 6, difficulty: 'hard' });
    [...puzzle].forEach((c, i) => {
      if (c !== '0') expect(c).toBe(solution[i]);
    });
  });

  it('reports the true number of clues', () => {
    const result = generate({ seed: 9, difficulty: 'medium' });
    expect(result.clues).toBe(countClues(result.puzzle));
  });

  it('rejects an unknown difficulty', () => {
    expect(() => generate({ seed: 1, difficulty: 'impossible' })).toThrow(/Unknown difficulty/);
  });
});

describe('every generated puzzle has exactly one solution', () => {
  for (const difficulty of Object.keys(DIFFICULTY)) {
    it(`${difficulty}: 4 different seeds`, () => {
      for (let seed = 1; seed <= 4; seed++) {
        const { puzzle, solution } = generate({ seed, difficulty });
        expect(hasUniqueSolution(parse(puzzle))).toBe(true);
        // ...and that one solution is the grid the puzzle was made from
        expect(countSolutions(parse(puzzle), 2)).toBe(1);
        expect(parse(puzzle).every((v, i) => v === 0 || v === parse(solution)[i])).toBe(true);
      }
    });
  }
});

describe('difficulty levels', () => {
  it('every puzzle rates as the difficulty that was asked for', () => {
    for (const difficulty of Object.keys(DIFFICULTY)) {
      for (let seed = 1; seed <= 3; seed++) {
        const result = generate({ seed, difficulty });
        expect(rate(parse(result.puzzle)).label).toBe(difficulty);
      }
    }
  });

  it('reports the hardest technique a puzzle needs', () => {
    expect(generate({ seed: 1, difficulty: 'easy' }).hardest).toBe('naked single');
    expect(generate({ seed: 1, difficulty: 'medium' }).hardest).toBe('hidden single');
  });

  it('returns the seed that worked, and that seed rebuilds the same puzzle first try', () => {
    for (const difficulty of ['medium', 'hard']) {
      const first = generate({ seed: 100, difficulty });
      const again = generate({ seed: first.seed, difficulty });
      expect(again).toEqual(first);
    }
  });

  it('gives up with a clear error when no puzzle matches in the attempts allowed', () => {
    expect(() => generate({ seed: 1, difficulty: 'hard', maxAttempts: 1 })).toThrow(/No hard puzzle found/);
  });

  it('keeps seeds small enough to store as a Postgres int', () => {
    const { seed } = generate({ seed: 2 ** 31 - 3, difficulty: 'medium' });
    expect(seed).toBeLessThan(2 ** 31);
  });

  it('gives easy puzzles many more clues than hard ones', () => {
    const avg = (difficulty) => {
      let total = 0;
      for (let seed = 1; seed <= 3; seed++) total += generate({ seed, difficulty }).clues;
      return total / 3;
    };
    expect(avg('easy')).toBeGreaterThan(avg('medium'));
    expect(avg('medium')).toBeGreaterThan(avg('hard'));
    expect(avg('medium')).toBeGreaterThan(avg('expert'));
  });
});

describe('symmetry', () => {
  it('mirrors the clue pattern through the centre by default', () => {
    const { puzzle } = generate({ seed: 11, difficulty: 'hard' });
    for (let i = 0; i < CELLS; i++) {
      expect(puzzle[i] !== '0').toBe(puzzle[CELLS - 1 - i] !== '0');
    }
  });
});

describe('minimal puzzles', () => {
  it('without symmetry, expert puzzles cannot lose a single clue and stay unique', () => {
    const { puzzle } = generate({ seed: 21, difficulty: 'expert', symmetric: false });
    const grid = parse(puzzle);
    grid.forEach((v, i) => {
      if (v === 0) return;
      const copy = [...grid];
      copy[i] = 0;
      expect(hasUniqueSolution(copy)).toBe(false);
    });
  });
});
