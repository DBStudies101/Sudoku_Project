// Difficulty rating by logic.
//
// A human solves Sudoku with named techniques, not guessing. This module solves a puzzle the same
// way, always using the simplest technique that makes progress, and records the hardest one needed.
// If logic alone gets stuck, the puzzle needs trial and error, which we call "expert".
//
// Unlike board.js, which derives candidates from the digits on the grid, here candidates are tracked
// per cell and can be removed by techniques ("this cell cannot be a 4 because of an X-Wing").

import { PEERS, UNITS, bit, countBits, maskToDigits, rowOf, colOf, boxOf, candidates, SIZE } from './board.js';

const ROW_UNIT = (r) => r; // UNITS order: 9 rows, then 9 columns, then 9 boxes
const COL_UNIT = (c) => SIZE + c;
const BOX_UNIT = (b) => 2 * SIZE + b;

const LABELS = [null, 'easy', 'medium', 'hard', 'expert'];

// ---- state ----

export function startState(grid) {
  const g = [...grid];
  return { grid: g, cand: g.map((v, i) => (v === 0 ? candidates(g, i) : 0)) };
}

// Put a digit in a cell and remove it from every peer's candidates
function place(s, i, d) {
  s.grid[i] = d;
  s.cand[i] = 0;
  for (const p of PEERS[i]) s.cand[p] &= ~bit(d);
}

// Remove digit d from the candidates of these cells. True if anything actually changed.
function removeFrom(s, cells, d) {
  let changed = false;
  for (const i of cells) {
    if (s.cand[i] & bit(d)) {
      s.cand[i] &= ~bit(d);
      changed = true;
    }
  }
  return changed;
}

const cellsWith = (s, unit, d) => unit.filter((i) => s.cand[i] & bit(d));

// ---- techniques: each does ONE step of progress and returns true, or returns false ----

// A cell with only one candidate left
function nakedSingle(s) {
  for (let i = 0; i < s.grid.length; i++) {
    if (s.grid[i] === 0 && countBits(s.cand[i]) === 1) {
      place(s, i, maskToDigits(s.cand[i])[0]);
      return true;
    }
  }
  return false;
}

// A digit that fits in only one cell of a row, column or box
function hiddenSingle(s) {
  for (const unit of UNITS) {
    for (let d = 1; d <= SIZE; d++) {
      const spots = cellsWith(s, unit, d);
      if (spots.length === 1) {
        place(s, spots[0], d);
        return true;
      }
    }
  }
  return false;
}

// Pointing: in a box, a digit's cells all lie on one line, so it can't appear elsewhere on that line.
// Claiming: in a line, a digit's cells all lie in one box, so it can't appear elsewhere in that box.
function lockedCandidates(s) {
  for (let b = 0; b < SIZE; b++) {
    for (let d = 1; d <= SIZE; d++) {
      const spots = cellsWith(s, UNITS[BOX_UNIT(b)], d);
      if (spots.length < 2) continue;
      const rows = new Set(spots.map(rowOf));
      const cols = new Set(spots.map(colOf));
      if (rows.size === 1 && removeFrom(s, UNITS[ROW_UNIT([...rows][0])].filter((i) => !spots.includes(i)), d)) return true;
      if (cols.size === 1 && removeFrom(s, UNITS[COL_UNIT([...cols][0])].filter((i) => !spots.includes(i)), d)) return true;
    }
  }
  for (let u = 0; u < 2 * SIZE; u++) {
    for (let d = 1; d <= SIZE; d++) {
      const spots = cellsWith(s, UNITS[u], d);
      if (spots.length < 2) continue;
      const boxes = new Set(spots.map(boxOf));
      if (boxes.size === 1 && removeFrom(s, UNITS[BOX_UNIT([...boxes][0])].filter((i) => !spots.includes(i)), d)) return true;
    }
  }
  return false;
}

// Two cells in a unit share the same two candidates, so those digits can't go anywhere else in the unit
function nakedPair(s) {
  for (const unit of UNITS) {
    const pairs = unit.filter((i) => countBits(s.cand[i]) === 2);
    for (let a = 0; a < pairs.length; a++) {
      for (let b = a + 1; b < pairs.length; b++) {
        if (s.cand[pairs[a]] !== s.cand[pairs[b]]) continue;
        const others = unit.filter((i) => i !== pairs[a] && i !== pairs[b]);
        let changed = false;
        for (const d of maskToDigits(s.cand[pairs[a]])) if (removeFrom(s, others, d)) changed = true;
        if (changed) return true; // one application clears both digits
      }
    }
  }
  return false;
}

// Two digits fit in only the same two cells of a unit, so those cells can hold nothing else
function hiddenPair(s) {
  for (const unit of UNITS) {
    for (let d1 = 1; d1 < SIZE; d1++) {
      for (let d2 = d1 + 1; d2 <= SIZE; d2++) {
        const a = cellsWith(s, unit, d1);
        const b = cellsWith(s, unit, d2);
        if (a.length !== 2 || b.length !== 2 || a[0] !== b[0] || a[1] !== b[1]) continue;
        const keep = bit(d1) | bit(d2);
        let changed = false;
        for (const i of a) {
          if (s.cand[i] & ~keep) {
            s.cand[i] &= keep;
            changed = true;
          }
        }
        if (changed) return true;
      }
    }
  }
  return false;
}

// A digit sits in exactly the same two columns in two different rows (or the same two rows in two columns).
// It must take opposite corners of that rectangle, so it can't be anywhere else in those two columns (rows).
function xWing(s) {
  for (const byRows of [true, false]) {
    const at = (line, pos) => (byRows ? line * SIZE + pos : pos * SIZE + line);
    for (let d = 1; d <= SIZE; d++) {
      const twoSpot = [];
      for (let line = 0; line < SIZE; line++) {
        const pos = [];
        for (let p = 0; p < SIZE; p++) if (s.cand[at(line, p)] & bit(d)) pos.push(p);
        if (pos.length === 2) twoSpot.push({ line, pos });
      }
      for (let a = 0; a < twoSpot.length; a++) {
        for (let b = a + 1; b < twoSpot.length; b++) {
          const [p1, p2] = twoSpot[a].pos;
          if (twoSpot[b].pos[0] !== p1 || twoSpot[b].pos[1] !== p2) continue;
          const targets = [];
          for (let line = 0; line < SIZE; line++) {
            if (line === twoSpot[a].line || line === twoSpot[b].line) continue;
            targets.push(at(line, p1), at(line, p2));
          }
          if (removeFrom(s, targets, d)) return true;
        }
      }
    }
  }
  return false;
}

// Ordered from simplest to hardest.
//   level 1 (easy):   only naked singles, the cell has just one candidate left
//   level 2 (medium): needs hidden singles, scanning a row, column or box for the only spot
//   level 3 (hard):   needs an elimination technique
//   level 4 (expert): these techniques get stuck, so it needs a technique beyond them, or guessing
export const TECHNIQUES = [
  { name: 'naked single', level: 1, apply: nakedSingle },
  { name: 'hidden single', level: 2, apply: hiddenSingle },
  { name: 'locked candidates', level: 3, apply: lockedCandidates },
  { name: 'naked pair', level: 3, apply: nakedPair },
  { name: 'hidden pair', level: 3, apply: hiddenPair },
  { name: 'x-wing', level: 3, apply: xWing },
];

// Solve using logic only. Returns the final grid and candidates, whether it was fully solved,
// how many times each technique was used, and the hardest technique's level.
export function solveByLogic(grid) {
  const s = startState(grid);
  const counts = {};
  let hardestLevel = 0;
  let hardest = null; // name of the hardest technique used

  while (s.grid.includes(0)) {
    const step = TECHNIQUES.find((t) => t.apply(s)); // simplest technique that makes progress
    if (!step) break; // logic is stuck
    counts[step.name] = (counts[step.name] ?? 0) + 1;
    if (step.level >= hardestLevel) {
      hardestLevel = step.level;
      hardest = step.name;
    }
  }

  return { grid: s.grid, cand: s.cand, solved: !s.grid.includes(0), counts, hardestLevel, hardest };
}

// { solved, level (1-4), label, hardest, counts }. If logic gets stuck the level is 4 (expert).
export function rate(grid) {
  const r = solveByLogic(grid);
  const level = r.solved ? Math.max(1, r.hardestLevel) : 4;
  // When logic stalls, the "hardest technique used" would be misleading: the real answer is that
  // the puzzle needs something these techniques do not cover
  const hardest = r.solved ? r.hardest : 'advanced technique or guessing';
  return { solved: r.solved, level, label: LABELS[level], hardest, counts: r.counts };
}

// The next single a human would spot on this grid, without changing anything. Used for hints.
// Returns { cell, digit, technique, unit? } or null if there is no single to find.
// Candidates come from the grid itself, so the player's own notes (right or wrong) never matter.
export function findSingle(grid) {
  const cand = grid.map((v, i) => (v === 0 ? candidates(grid, i) : 0));

  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === 0 && countBits(cand[i]) === 1) {
      return { cell: i, digit: maskToDigits(cand[i])[0], technique: 'naked single' };
    }
  }
  for (let u = 0; u < UNITS.length; u++) {
    for (let d = 1; d <= SIZE; d++) {
      const spots = UNITS[u].filter((i) => cand[i] & bit(d));
      if (spots.length === 1) return { cell: spots[0], digit: d, technique: 'hidden single', unit: u };
    }
  }
  return null;
}
