// Game state for one Sudoku puzzle. No DOM code in here, so it can be tested on its own
// and the interface just draws whatever this says.

import { CELLS, SIZE, PEERS, UNITS, ALL_DIGITS, rowOf, colOf, bit, countBits, candidates, parse, stringify, findConflicts, isSolved } from './board.js';
import { generate, DIFFICULTY } from './generator.js';
import { findSingle } from './rater.js';

const CENTRE = 40;
const clamp = (n) => Math.min(Math.max(n, 0), SIZE - 1);

const cellName = (i) => `row ${rowOf(i) + 1}, column ${colOf(i) + 1}`;

// UNITS order in board.js: 9 rows, then 9 columns, then 9 boxes
function unitName(u) {
  if (u < SIZE) return `row ${u + 1}`;
  if (u < 2 * SIZE) return `column ${u - SIZE + 1}`;
  const box = u - 2 * SIZE;
  const row = Math.floor(box / 3);
  const col = box % 3;
  if (row === 1 && col === 1) return 'the centre box';
  return `the ${['top', 'middle', 'bottom'][row]}-${['left', 'middle', 'right'][col]} box`;
}

export class Game {
  // puzzle and solution are 81-character strings. This takes either what generate() returns,
  // or a row from the puzzles table (which also has an id).
  constructor({ id = null, puzzle, solution, difficulty, seed, clues, hardest = null }) {
    this.id = id; // the library row this came from, or null if it was generated on this device
    this.puzzle = parse(puzzle); // the givens (0 = empty)
    this.solution = parse(solution);
    this.grid = [...this.puzzle]; // what is on the board right now
    this.notes = Array(CELLS).fill(0); // pencil marks: one digit mask per cell, as in board.js
    this.difficulty = difficulty;
    this.seed = seed;
    this.clues = clues;
    this.hardest = hardest;

    this.selected = null;
    this.notesMode = false;
    this.elapsed = 0; // milliseconds played
    this.hintsUsed = 0;

    this.undoStack = []; // each entry is the board as it was before a change
    this.redoStack = [];
    this.pendingHint = null; // a hint that has pointed at a cell but not yet filled it
    this.lastHintKey = null;
  }

  static create(options = {}) {
    return new Game(generate(options));
  }

  // Everything needed to pick this game up again later (this is what is stored in the database).
  // Undo history is left out, so it starts empty after a resume.
  toSave() {
    return {
      puzzleId: this.id,
      difficulty: this.difficulty,
      seed: this.seed,
      clues: this.clues,
      hardest: this.hardest,
      puzzle: stringify(this.puzzle),
      solution: stringify(this.solution),
      grid: stringify(this.grid),
      notes: [...this.notes],
      elapsedMs: Math.round(this.elapsed),
      hintsUsed: this.hintsUsed,
    };
  }

  // Rebuild a game from toSave() output. Throws if anything is damaged, so a bad save is ignored
  // rather than loaded into the game.
  static fromSave(save) {
    if (!(save.difficulty in DIFFICULTY)) throw new Error('Saved game has an unknown difficulty');

    const game = new Game({
      id: save.puzzleId ?? null,
      puzzle: save.puzzle,
      solution: save.solution,
      difficulty: save.difficulty,
      seed: save.seed,
      clues: save.clues,
      hardest: save.hardest ?? null,
    });
    const grid = parse(save.grid);

    if (!isSolved(game.solution)) throw new Error('Saved solution is not a valid Sudoku');
    if (game.puzzle.some((v, i) => v !== 0 && v !== game.solution[i])) throw new Error('Saved puzzle does not match its solution');
    if (game.puzzle.some((v, i) => v !== 0 && grid[i] !== v)) throw new Error("Saved board does not keep the puzzle's givens");

    const { notes } = save;
    const badNote = (n) => !Number.isInteger(n) || n < 0 || n > ALL_DIGITS;
    if (!Array.isArray(notes) || notes.length !== CELLS || notes.some(badNote)) throw new Error('Saved notes are damaged');

    game.grid = grid;
    game.notes = notes.map((n, i) => (grid[i] ? 0 : n)); // notes only live in empty cells
    game.elapsed = Math.max(0, Number(save.elapsedMs) || 0);
    game.hintsUsed = Math.max(0, Math.floor(Number(save.hintsUsed) || 0));
    if (game.solved) throw new Error('Saved game is already finished');
    return game;
  }

  isGiven(i) {
    return this.puzzle[i] !== 0;
  }

  get solved() {
    return isSolved(this.grid);
  }

  // Cells whose number repeats in their row, column or box
  get conflicts() {
    return findConflicts(this.grid);
  }

  // Which of the 27 rows, columns and boxes (numbered as UNITS in board.js) are finished:
  // all nine cells filled, holding 1 to 9 exactly once each
  get completedUnits() {
    const done = [];
    UNITS.forEach((unit, u) => {
      let seen = 0;
      for (const i of unit) {
        if (this.grid[i] === 0) return;
        seen |= bit(this.grid[i]);
      }
      if (seen === ALL_DIGITS) done.push(u);
    });
    return done;
  }

  // True once the player has put anything on the board, numbers or notes (and has not finished)
  get hasProgress() {
    return !this.solved && (this.grid.some((v, i) => v !== this.puzzle[i]) || this.notes.some((n) => n !== 0));
  }

  get canUndo() {
    return !this.solved && this.undoStack.length > 0;
  }

  get canRedo() {
    return !this.solved && this.redoStack.length > 0;
  }

  // How many of a digit are still to place (0 once all nine are down)
  remaining(digit) {
    const placed = this.grid.filter((v) => v === digit).length;
    return Math.max(0, SIZE - placed);
  }

  // ---- time ----

  // The clock stops once the puzzle is solved
  addTime(ms) {
    if (!this.solved) this.elapsed += ms;
  }

  // ---- selection ----

  select(i) {
    this.selected = i;
  }

  // Arrow keys: the first press selects the centre, later presses move and stop at the edges
  move(dRow, dCol) {
    if (this.selected === null) {
      this.selected = CENTRE;
      return;
    }
    this.selected = clamp(rowOf(this.selected) + dRow) * SIZE + clamp(colOf(this.selected) + dCol);
  }

  // The selected cell's row, column and box mates, and other cells holding the same number
  highlights() {
    const peers = new Set();
    const same = new Set();
    const i = this.selected;
    if (i === null) return { peers, same };

    PEERS[i].forEach((p) => peers.add(p));
    const digit = this.grid[i];
    if (digit) this.grid.forEach((v, j) => v === digit && j !== i && same.add(j));
    return { peers, same };
  }

  // ---- history ----
  // Every change goes through #commit. It takes a copy of the board first, and keeps that copy
  // only if something actually changed. Undo and redo then just swap copies back in.

  #snapshot() {
    return { grid: [...this.grid], notes: [...this.notes] };
  }

  #restore(snapshot) {
    this.grid = [...snapshot.grid];
    this.notes = [...snapshot.notes];
    this.pendingHint = null;
  }

  #commit(mutate) {
    const before = this.#snapshot();
    if (!mutate()) return false;
    this.undoStack.push(before);
    this.redoStack = []; // a new change ends the redo trail
    this.pendingHint = null;
    this.lastHintKey = null;
    return true;
  }

  undo() {
    if (!this.canUndo) return false;
    this.redoStack.push(this.#snapshot());
    this.#restore(this.undoStack.pop());
    return true;
  }

  redo() {
    if (!this.canRedo) return false;
    this.undoStack.push(this.#snapshot());
    this.#restore(this.redoStack.pop());
    return true;
  }

  // ---- input: each returns true if the board changed ----

  toggleNotesMode() {
    this.notesMode = !this.notesMode;
  }

  // Put a number in a cell. The cell's own notes go, and that digit leaves its peers' notes,
  // since it can no longer be a candidate there.
  #place(i, digit) {
    if (this.grid[i] === digit) return false;
    this.grid[i] = digit;
    this.notes[i] = 0;
    for (const p of PEERS[i]) this.notes[p] &= ~bit(digit);
    return true;
  }

  // In notes mode a digit toggles a pencil mark; otherwise it is written in the cell
  enter(digit) {
    const i = this.selected;
    if (i === null || this.isGiven(i) || this.solved) return false;
    if (!Number.isInteger(digit) || digit < 1 || digit > SIZE) return false;

    if (this.notesMode) {
      if (this.grid[i] !== 0) return false; // notes only live in empty cells
      return this.#commit(() => {
        this.notes[i] ^= bit(digit);
        return true;
      });
    }
    return this.#commit(() => this.#place(i, digit));
  }

  // Clears the number in the cell, or its notes if it has no number
  erase() {
    const i = this.selected;
    if (i === null || this.isGiven(i) || this.solved) return false;

    if (this.grid[i] !== 0) {
      return this.#commit(() => {
        this.grid[i] = 0;
        return true;
      });
    }
    if (this.notes[i] !== 0) {
      return this.#commit(() => {
        this.notes[i] = 0;
        return true;
      });
    }
    return false;
  }

  // Write every empty cell's legal digits as notes
  fillNotes() {
    if (this.solved) return false;
    return this.#commit(() => {
      let changed = false;
      for (let i = 0; i < CELLS; i++) {
        if (this.grid[i] !== 0) continue;
        const legal = candidates(this.grid, i);
        if (this.notes[i] !== legal) {
          this.notes[i] = legal;
          changed = true;
        }
      }
      return changed;
    });
  }

  // ---- hints ----
  // Asking once points at a cell (selecting it) and says why. Asking again fills it in.
  // A wrong number on the board always comes first. Returns { kind, cell, text, digit? } or null.

  hint() {
    if (this.solved) return null;

    // 1. A number the player entered that is wrong
    const wrong = this.grid.findIndex((v, i) => v !== 0 && !this.isGiven(i) && v !== this.solution[i]);
    if (wrong !== -1) {
      this.selected = wrong;
      this.pendingHint = null;
      this.#countHint(`mistake:${wrong}`);
      return { kind: 'mistake', cell: wrong, text: `The number in ${cellName(wrong)} is wrong.` };
    }

    // 2. The player has already been shown a cell: fill it in
    if (this.pendingHint) {
      const { cell, digit } = this.pendingHint;
      this.selected = cell;
      this.#commit(() => this.#place(cell, digit));
      return { kind: 'placed', cell, digit, text: `Placed ${digit} in ${cellName(cell)}.` };
    }

    // 3. Find the next move a person could make with logic
    const single = findSingle(this.grid);
    let cell;
    let text;
    if (single) {
      cell = single.cell;
      text =
        single.technique === 'naked single'
          ? `Look at ${cellName(cell)}: only one number fits there.`
          : `In ${unitName(single.unit)}, one number fits in only one cell: ${cellName(cell)}.`;
    } else {
      // No single exists, so show the most constrained empty cell and fill it from the solution
      cell = this.#mostConstrainedCell();
      text = `No simple move is left. Look at ${cellName(cell)}.`;
    }

    this.selected = cell;
    this.pendingHint = { cell, digit: this.solution[cell] };
    this.#countHint(`point:${cell}`);
    return { kind: 'point', cell, text };
  }

  #mostConstrainedCell() {
    let best = -1;
    let fewest = Infinity;
    for (let i = 0; i < CELLS; i++) {
      if (this.grid[i] !== 0) continue;
      const n = countBits(candidates(this.grid, i));
      if (n < fewest) {
        fewest = n;
        best = i;
      }
    }
    return best;
  }

  // Asking about the same thing twice only counts once
  #countHint(key) {
    if (this.lastHintKey === key) return;
    this.lastHintKey = key;
    this.hintsUsed++;
  }
}
