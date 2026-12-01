import { describe, it, expect } from 'vitest';
import { mulberry32, shuffle } from '../src/rng.js';

describe('mulberry32', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('stays between 0 and 1', () => {
    const r = mulberry32(3);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('shuffle', () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  it('keeps every item exactly once and leaves the original alone', () => {
    const out = shuffle(items, mulberry32(1));
    expect([...out].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('is repeatable for a seed', () => {
    expect(shuffle(items, mulberry32(5))).toEqual(shuffle(items, mulberry32(5)));
  });
});
