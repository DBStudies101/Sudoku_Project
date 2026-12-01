// Board model and rules for a 9x9 Sudoku.
//
// A grid is a flat array of 81 numbers (0 = empty): index = row * 9 + col.
// A set of digits is a 9-bit mask: digit d is bit (d - 1), so {1, 3} is 0b000000101.

export const SIZE = 9;
export const BOX = 3;
export const CELLS = SIZE * SIZE;
export const ALL_DIGITS = 0b111111111; // digits 1-9 all allowed

export const rowOf = (i) => Math.floor(i / SIZE);
export const colOf = (i) => i % SIZE;
export const boxOf = (i) => Math.floor(rowOf(i) / BOX) * BOX + Math.floor(colOf(i) / BOX);

export const bit = (digit) => 1 << (digit - 1);

// How many digits are in a mask. Counted once for all 512 possible masks, then just looked up.
const BIT_COUNT = Array.from({ length: 512 }, (_, mask) => {
  let n = 0;
  for (let x = mask; x; x &= x - 1) n++; // each pass clears the lowest set bit
  return n;
});
export const countBits = (mask) => BIT_COUNT[mask];

// {mask} -> [digits], e.g. 0b101 -> [1, 3]
export function maskToDigits(mask) {
  const digits = [];
  for (let d = 1; d <= SIZE; d++) if (mask & bit(d)) digits.push(d);
  return digits;
}

// For every cell, the 20 other cells that share its row, column or 3x3 box.
// Built once, so rule checks never recompute the geometry.
export const PEERS = Array.from({ length: CELLS }, (_, i) => {
  const peers = [];
  for (let j = 0; j < CELLS; j++) {
    const shares = rowOf(j) === rowOf(i) || colOf(j) === colOf(i) || boxOf(j) === boxOf(i);
    if (j !== i && shares) peers.push(j);
  }
  return peers;
});

// The 27 groups that must each contain 1-9 exactly once: 9 rows, 9 columns, 9 boxes
export const UNITS = [
  ...Array.from({ length: SIZE }, (_, r) => Array.from({ length: SIZE }, (_, c) => r * SIZE + c)),
  ...Array.from({ length: SIZE }, (_, c) => Array.from({ length: SIZE }, (_, r) => r * SIZE + c)),
  ...Array.from({ length: SIZE }, (_, b) =>
    Array.from({ length: CELLS }, (_, i) => i).filter((i) => boxOf(i) === b)
  ),
];

export const emptyGrid = () => Array(CELLS).fill(0);

// "53..7...." style text (0 or . for empty, whitespace ignored) -> grid
export function parse(text) {
  const chars = [...text.replace(/\s/g, '')];
  if (chars.length !== CELLS) throw new Error(`Expected ${CELLS} cells, got ${chars.length}`);
  return chars.map((c) => {
    if (c === '.' || c === '0') return 0;
    if (c >= '1' && c <= '9') return Number(c);
    throw new Error(`Invalid character "${c}"`);
  });
}

// grid -> 81-character string (this is also how puzzles will be stored in the database)
export const stringify = (grid) => grid.join('');

// The digits that can legally go in cell i: everything not already used by a peer.
// Returned as a mask, so combining and counting candidates is just bit arithmetic.
export function candidates(grid, i) {
  let used = 0;
  for (const p of PEERS[i]) if (grid[p]) used |= bit(grid[p]);
  return ALL_DIGITS & ~used;
}

export const isValidMove = (grid, i, digit) => (candidates(grid, i) & bit(digit)) !== 0;

// Indices of filled cells that clash with a peer holding the same digit (for red highlighting)
export function findConflicts(grid) {
  const conflicts = new Set();
  for (let i = 0; i < CELLS; i++) {
    if (!grid[i]) continue;
    if (PEERS[i].some((p) => grid[p] === grid[i])) conflicts.add(i);
  }
  return conflicts;
}

// Every cell filled and no rule broken
export const isSolved = (grid) => grid.every((v) => v !== 0) && findConflicts(grid).size === 0;
