import { describe, it, expect, beforeEach } from 'vitest';
import { Game } from '../src/game.js';
import { bit, candidates, parse, stringify } from '../src/board.js';
import { solve } from '../src/solver.js';

const PUZZLE = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

const make = () => new Game({ puzzle: PUZZLE, solution: SOLUTION, difficulty: 'easy', seed: 1, clues: 30 });

describe('starting a game', () => {
  it('begins with the givens on the board and nothing selected', () => {
    const g = make();
    expect(g.grid).toEqual(g.puzzle);
    expect(g.selected).toBeNull();
    expect(g.solved).toBe(false);
    expect(g.hasProgress).toBe(false);
  });

  it('knows which cells are givens', () => {
    const g = make();
    expect(g.isGiven(0)).toBe(true); // 5
    expect(g.isGiven(2)).toBe(false); // empty
  });

  it('remembers which library puzzle it came from, and has no id when generated', () => {
    const fromLibrary = new Game({ id: 12, puzzle: PUZZLE, solution: SOLUTION, difficulty: 'easy', seed: 1, clues: 30 });
    expect(fromLibrary.id).toBe(12);
    expect(make().id).toBeNull();
  });

  it('Game.create builds a real puzzle at the requested level', () => {
    const g = Game.create({ seed: 3, difficulty: 'easy' });
    expect(g.difficulty).toBe('easy');
    expect(g.puzzle.filter((v) => v !== 0)).toHaveLength(g.clues);
  });
});

describe('selection and movement', () => {
  it('selects a cell', () => {
    const g = make();
    g.select(12);
    expect(g.selected).toBe(12);
  });

  it('the first arrow press selects the centre', () => {
    const g = make();
    g.move(0, 1);
    expect(g.selected).toBe(40);
  });

  it('moves one cell at a time in each direction', () => {
    const g = make();
    g.select(40);
    g.move(0, 1);
    expect(g.selected).toBe(41);
    g.move(1, 0);
    expect(g.selected).toBe(50);
    g.move(0, -1);
    expect(g.selected).toBe(49);
    g.move(-1, 0);
    expect(g.selected).toBe(40);
  });

  it('stops at the edges instead of wrapping', () => {
    const g = make();
    g.select(0);
    g.move(-1, 0);
    g.move(0, -1);
    expect(g.selected).toBe(0);
    g.select(80);
    g.move(1, 0);
    g.move(0, 1);
    expect(g.selected).toBe(80);
  });
});

describe('entering numbers', () => {
  let g;
  beforeEach(() => {
    g = make();
  });

  it('puts a number in an empty cell', () => {
    g.select(2);
    expect(g.enter(4)).toBe(true);
    expect(g.grid[2]).toBe(4);
    expect(g.hasProgress).toBe(true);
  });

  it('never changes a given', () => {
    g.select(0);
    expect(g.enter(9)).toBe(false);
    expect(g.erase()).toBe(false);
    expect(g.grid[0]).toBe(5);
  });

  it('does nothing without a selection, or for a number outside 1-9', () => {
    expect(g.enter(4)).toBe(false);
    g.select(2);
    expect(g.enter(0)).toBe(false);
    expect(g.enter(10)).toBe(false);
    expect(g.enter('4')).toBe(false);
  });

  it('reports no change when the same number is entered again', () => {
    g.select(2);
    g.enter(4);
    expect(g.enter(4)).toBe(false);
  });

  it('erases an entry and reports no change on an empty cell', () => {
    g.select(2);
    g.enter(4);
    expect(g.erase()).toBe(true);
    expect(g.grid[2]).toBe(0);
    expect(g.erase()).toBe(false);
  });
});

describe('conflicts', () => {
  it('flags a number that repeats in its row, and clears it once corrected', () => {
    const g = make();
    g.select(2);
    g.enter(5); // row 0 already has a 5 at cell 0
    expect(g.conflicts.has(2)).toBe(true);
    expect(g.conflicts.has(0)).toBe(true); // the given it clashes with
    g.enter(4);
    expect(g.conflicts.size).toBe(0);
  });
});

describe('highlights', () => {
  it('lists the 20 peers of the selected cell', () => {
    const g = make();
    g.select(40);
    expect(g.highlights().peers.size).toBe(20);
  });

  it('marks other cells holding the same number, not the selected one', () => {
    const g = make();
    g.select(0); // a 5
    const { same } = g.highlights();
    expect(same.has(0)).toBe(false);
    expect(same.size).toBeGreaterThan(0);
    for (const i of same) expect(g.grid[i]).toBe(5);
  });

  it('marks nothing when nothing is selected, or the selected cell is empty', () => {
    const g = make();
    expect(g.highlights().peers.size).toBe(0);
    g.select(2);
    expect(g.highlights().same.size).toBe(0);
  });
});

describe('remaining numbers', () => {
  it('counts how many of each digit are left to place', () => {
    const g = make();
    expect(g.remaining(5)).toBe(9 - [...PUZZLE].filter((c) => c === '5').length);
    g.select(2);
    g.enter(4);
    expect(g.remaining(4)).toBe(9 - [...PUZZLE].filter((c) => c === '4').length - 1);
  });

  it('never goes below zero, even with too many of a digit on the board', () => {
    const g = make();
    for (let i = 0; i < 81; i++) {
      g.select(i);
      g.enter(1);
    }
    expect(g.remaining(1)).toBe(0);
  });
});

describe('finishing', () => {
  it('is solved once every cell holds the solution, and then locks the board', () => {
    const g = make();
    [...SOLUTION].forEach((c, i) => {
      g.select(i);
      g.enter(Number(c));
    });
    expect(g.solved).toBe(true);
    expect(g.hasProgress).toBe(false); // finished, so nothing to lose
    g.select(2);
    expect(g.enter(1)).toBe(false);
    expect(g.erase()).toBe(false);
  });
});

describe('pencil notes', () => {
  let g;
  beforeEach(() => {
    g = make();
    g.notesMode = true;
  });

  it('toggles a note on and off in an empty cell', () => {
    g.select(2);
    expect(g.enter(4)).toBe(true);
    expect(g.notes[2]).toBe(bit(4));
    g.enter(7);
    expect(g.notes[2]).toBe(bit(4) | bit(7));
    g.enter(4);
    expect(g.notes[2]).toBe(bit(7));
  });

  it('leaves the number alone: notes mode never writes a value', () => {
    g.select(2);
    g.enter(4);
    expect(g.grid[2]).toBe(0);
  });

  it('ignores givens and cells that already hold a number', () => {
    g.select(0); // a given
    expect(g.enter(4)).toBe(false);
    g.notesMode = false;
    g.select(2);
    g.enter(4);
    g.notesMode = true;
    expect(g.enter(1)).toBe(false);
    expect(g.notes[2]).toBe(0);
  });

  it('writing a number clears that cell\'s notes and removes the digit from its peers\' notes only', () => {
    g.select(2);
    g.enter(4);
    g.enter(1);
    g.select(3); // same row as cell 2
    g.enter(4);
    g.select(72); // empty, and not a peer of cell 2 (different row, column and box)
    g.enter(4);

    g.notesMode = false;
    g.select(2);
    g.enter(4);

    expect(g.notes[2]).toBe(0); // its own notes are gone
    expect(g.notes[3] & bit(4)).toBe(0); // peer lost the 4
    expect(g.notes[72] & bit(4)).not.toBe(0); // non-peer keeps it
  });

  it('erase clears a number first, then notes', () => {
    g.select(2);
    g.enter(4);
    g.erase();
    expect(g.notes[2]).toBe(0);
    expect(g.erase()).toBe(false);
  });

  it('toggleNotesMode flips the mode', () => {
    g.notesMode = false;
    g.toggleNotesMode();
    expect(g.notesMode).toBe(true);
    g.toggleNotesMode();
    expect(g.notesMode).toBe(false);
  });

  it('counts notes as progress', () => {
    g.select(2);
    g.enter(4);
    expect(g.hasProgress).toBe(true);
  });
});

describe('fill notes', () => {
  it('writes every empty cell\'s legal digits, and leaves filled cells empty', () => {
    const g = make();
    expect(g.fillNotes()).toBe(true);
    g.grid.forEach((v, i) => {
      expect(g.notes[i]).toBe(v === 0 ? candidates(g.grid, i) : 0);
    });
  });

  it('does nothing (and records nothing) when the notes are already full', () => {
    const g = make();
    g.fillNotes();
    const depth = g.undoStack.length;
    expect(g.fillNotes()).toBe(false);
    expect(g.undoStack).toHaveLength(depth);
  });
});

describe('undo and redo', () => {
  let g;
  beforeEach(() => {
    g = make();
    g.select(2);
  });

  it('starts with nothing to undo or redo', () => {
    expect(g.canUndo).toBe(false);
    expect(g.canRedo).toBe(false);
    expect(g.undo()).toBe(false);
    expect(g.redo()).toBe(false);
  });

  it('undoes and redoes a number', () => {
    g.enter(4);
    expect(g.undo()).toBe(true);
    expect(g.grid[2]).toBe(0);
    expect(g.canRedo).toBe(true);
    expect(g.redo()).toBe(true);
    expect(g.grid[2]).toBe(4);
  });

  it('undoing a number also brings back the peer notes it removed', () => {
    g.fillNotes();
    const before = [...g.notes];
    g.enter(4);
    expect(g.notes).not.toEqual(before);
    g.undo();
    expect(g.notes).toEqual(before);
  });

  it('steps back through several changes in order', () => {
    g.enter(4);
    g.select(3);
    g.enter(2);
    g.undo();
    expect(g.grid[3]).toBe(0);
    expect(g.grid[2]).toBe(4);
    g.undo();
    expect(g.grid[2]).toBe(0);
  });

  it('a new change ends the redo trail', () => {
    g.enter(4);
    g.undo();
    g.enter(1);
    expect(g.canRedo).toBe(false);
  });

  it('records nothing for changes that did nothing', () => {
    g.enter(4);
    g.enter(4); // same number again
    g.select(0);
    g.enter(9); // a given
    g.select(5);
    g.erase(); // already empty
    expect(g.undoStack).toHaveLength(1);
  });

  it('is locked once the puzzle is solved', () => {
    g.enter(4);
    [...SOLUTION].forEach((c, i) => {
      g.select(i);
      g.enter(Number(c));
    });
    expect(g.solved).toBe(true);
    expect(g.canUndo).toBe(false);
    expect(g.undo()).toBe(false);
  });
});

describe('hints', () => {
  let g;
  beforeEach(() => {
    g = make();
  });

  it('first points at a cell and explains, without changing the board', () => {
    const before = [...g.grid];
    const hint = g.hint();
    expect(hint.kind).toBe('point');
    expect(hint.text).toMatch(/row \d, column \d/);
    expect(g.selected).toBe(hint.cell);
    expect(g.grid).toEqual(before);
  });

  it('asking again fills in the right number', () => {
    const point = g.hint();
    const placed = g.hint();
    expect(placed.kind).toBe('placed');
    expect(placed.cell).toBe(point.cell);
    expect(g.grid[point.cell]).toBe(g.solution[point.cell]);
  });

  it('counts a two-step hint once', () => {
    g.hint();
    g.hint();
    expect(g.hintsUsed).toBe(1);
  });

  it('can be undone like any other change', () => {
    g.hint();
    const { cell } = g.hint();
    expect(g.undo()).toBe(true);
    expect(g.grid[cell]).toBe(0);
  });

  it('forgets a pointed-at cell if the player changes something else first', () => {
    const first = g.hint();
    const other = g.grid.findIndex((v, i) => v === 0 && i !== first.cell);
    g.select(other);
    g.enter(g.solution[other]);
    const next = g.hint(); // a fresh hint, not the old one being placed
    expect(next.kind).toBe('point');
    expect(g.hintsUsed).toBe(2);
  });

  it('puts a wrong number first, and names the cell without placing anything', () => {
    const cell = g.grid.findIndex((v) => v === 0);
    g.select(cell);
    g.enter((g.solution[cell] % 9) + 1); // any digit that is not the answer
    const hint = g.hint();
    expect(hint.kind).toBe('mistake');
    expect(hint.cell).toBe(cell);
    expect(g.selected).toBe(cell);
    expect(g.grid[cell]).not.toBe(g.solution[cell]);
  });

  it('counts asking about the same mistake only once', () => {
    const cell = g.grid.findIndex((v) => v === 0);
    g.select(cell);
    g.enter((g.solution[cell] % 9) + 1);
    g.hint();
    g.hint();
    expect(g.hintsUsed).toBe(1);
  });

  it('does not depend on the player\'s notes', () => {
    g.notesMode = true;
    g.select(2);
    g.enter(9); // a wrong note
    expect(g.hint().kind).toBe('point');
  });

  it('still finds a move on a puzzle where no simple single exists', () => {
    const ARTO = '800000000003600000070090200050007000000045700000100030001000068008500010090000400';
    const game = new Game({ puzzle: ARTO, solution: stringify(solve(parse(ARTO))), difficulty: 'expert', seed: 0, clues: 21 });
    const point = game.hint();
    expect(point.kind).toBe('point');
    const placed = game.hint();
    expect(game.grid[placed.cell]).toBe(game.solution[placed.cell]);
  });

  it('gives nothing once the puzzle is solved', () => {
    [...SOLUTION].forEach((c, i) => {
      g.select(i);
      g.enter(Number(c));
    });
    expect(g.hint()).toBeNull();
  });

  it('explains a hidden single by the row, column or box it lives in', () => {
    // From a fresh puzzle, play every naked-single hint until a hidden single is the next move
    const game = Game.create({ seed: 3, difficulty: 'medium' });
    let text = '';
    for (let step = 0; step < 100 && !text.startsWith('In '); step++) {
      const point = game.hint();
      if (point.text.startsWith('In ')) text = point.text;
      else game.hint(); // place it and carry on
    }
    expect(text).toMatch(/^In (row \d|column \d|the .* box), one number fits in only one cell: row \d, column \d\.$/);
  });
});

describe('the clock', () => {
  it('adds up the time played', () => {
    const g = make();
    g.addTime(1500);
    g.addTime(500);
    expect(g.elapsed).toBe(2000);
  });

  it('stops once the puzzle is solved', () => {
    const g = make();
    [...SOLUTION].forEach((c, i) => {
      g.select(i);
      g.enter(Number(c));
    });
    g.addTime(5000);
    expect(g.elapsed).toBe(0);
  });
});

describe('saving and resuming', () => {
  // A game with a bit of everything on the board
  const played = () => {
    const g = new Game({ id: 9, puzzle: PUZZLE, solution: SOLUTION, difficulty: 'easy', seed: 5, clues: 30, hardest: 'naked single' });
    g.select(2);
    g.enter(4);
    g.select(3);
    g.toggleNotesMode();
    g.enter(1);
    g.enter(2);
    g.toggleNotesMode();
    g.addTime(12345);
    g.hint();
    return g;
  };

  it('round-trips everything that matters', () => {
    const g = played();
    const back = Game.fromSave(g.toSave());
    expect(back.grid).toEqual(g.grid);
    expect(back.notes).toEqual(g.notes);
    expect(back.puzzle).toEqual(g.puzzle);
    expect(back.solution).toEqual(g.solution);
    expect([back.id, back.seed, back.difficulty, back.clues, back.hardest]).toEqual([9, 5, 'easy', 30, 'naked single']);
    expect(back.elapsed).toBe(12345);
    expect(back.hintsUsed).toBe(g.hintsUsed);
  });

  it('survives being sent as JSON, as it will be over the network', () => {
    const g = played();
    const back = Game.fromSave(JSON.parse(JSON.stringify(g.toSave())));
    expect(back.grid).toEqual(g.grid);
  });

  it('keeps a library puzzle id, and a generated puzzle has none', () => {
    expect(played().toSave().puzzleId).toBe(9);
    expect(make().toSave().puzzleId).toBeNull();
    expect(Game.fromSave(make().toSave()).id).toBeNull();
  });

  it('starts a resumed game with an empty undo history and no pending hint', () => {
    const back = Game.fromSave(played().toSave());
    expect(back.canUndo).toBe(false);
    expect(back.pendingHint).toBeNull();
  });

  it('drops any notes that sit in a cell that already has a number', () => {
    const save = make().toSave();
    save.notes[0] = 7; // cell 0 is a given
    expect(Game.fromSave(save).notes[0]).toBe(0);
  });

  describe('refuses damaged saves, so they are ignored instead of loaded', () => {
    const damaged = (change) => {
      const save = make().toSave();
      change(save);
      return () => Game.fromSave(save);
    };

    it('a board of the wrong length', () => {
      expect(damaged((s) => (s.grid = '123'))).toThrow();
    });

    it('a board that has overwritten one of the puzzle\'s givens', () => {
      expect(damaged((s) => (s.grid = '9' + s.grid.slice(1)))).toThrow(/givens/);
    });

    it('notes of the wrong length, or out of range', () => {
      expect(damaged((s) => (s.notes = s.notes.slice(1)))).toThrow(/notes/);
      expect(damaged((s) => (s.notes[3] = 512))).toThrow(/notes/);
      expect(damaged((s) => (s.notes[3] = -1))).toThrow(/notes/);
      expect(damaged((s) => (s.notes = null))).toThrow(/notes/);
    });

    it('a solution that is not a valid Sudoku', () => {
      expect(damaged((s) => (s.solution = s.solution[1] + s.solution[0] + s.solution.slice(2)))).toThrow();
    });

    it('a puzzle that does not match its solution', () => {
      expect(damaged((s) => (s.puzzle = '9' + s.puzzle.slice(1)))).toThrow();
    });

    it('an unknown difficulty', () => {
      expect(damaged((s) => (s.difficulty = 'impossible'))).toThrow(/difficulty/);
    });

    it('a game that is already finished', () => {
      expect(damaged((s) => (s.grid = SOLUTION))).toThrow(/finished/);
    });
  });

  it('copes with a missing or nonsense clock and hint count', () => {
    const save = make().toSave();
    save.elapsedMs = 'abc';
    save.hintsUsed = -4;
    const back = Game.fromSave(save);
    expect(back.elapsed).toBe(0);
    expect(back.hintsUsed).toBe(0);
  });
});


describe('completed rows, columns and boxes', () => {
  const fill = (g, cells) => cells.forEach((i) => { g.select(i); g.enter(Number(SOLUTION[i])); });
  const rowCells = (r) => Array.from({ length: 9 }, (_, c) => r * 9 + c);
  const colCells = (c) => Array.from({ length: 9 }, (_, r) => r * 9 + c);
  const boxCells = (b) => Array.from({ length: 81 }, (_, i) => i).filter((i) => Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3) === b);

  it('has none on a fresh puzzle that has nothing finished', () => {
    expect(make().completedUnits).toEqual([]);
  });

  it('numbers units like board.js: rows 0-8, columns 9-17, boxes 18-26', () => {
    const g = make();
    fill(g, rowCells(0));
    expect(g.completedUnits).toContain(0);
    const h = make();
    fill(h, colCells(4));
    expect(h.completedUnits).toContain(9 + 4);
    const k = make();
    fill(k, boxCells(4));
    expect(k.completedUnits).toContain(18 + 4);
  });

  it('counts a unit only when every cell is filled', () => {
    const g = make();
    fill(g, rowCells(0).slice(0, -1).filter((i) => !g.isGiven(i)));
    // the last empty cell of the row is still missing, so the row is not complete yet
    const emptyLeft = rowCells(0).some((i) => g.grid[i] === 0);
    expect(g.completedUnits.includes(0)).toBe(!emptyLeft);
  });

  it('does not count a full row that repeats a digit', () => {
    const g = make();
    g.select(2);
    g.enter(1); // wrong, but it fills the row's empty cells with digits that cannot all be right
    fill(g, rowCells(0).filter((i) => i !== 2));
    expect(g.grid.slice(0, 9).every((v) => v !== 0)).toBe(true);
    expect(g.completedUnits).not.toContain(0);
  });

  it('reports a finished puzzle as all 27 units complete', () => {
    const g = make();
    fill(g, Array.from({ length: 81 }, (_, i) => i));
    expect(g.completedUnits).toHaveLength(27);
  });

  it('drops a unit again when a number is erased', () => {
    const g = make();
    fill(g, rowCells(0));
    expect(g.completedUnits).toContain(0);
    const cell = rowCells(0).find((i) => !g.isGiven(i));
    g.select(cell);
    g.erase();
    expect(g.completedUnits).not.toContain(0);
  });
});
