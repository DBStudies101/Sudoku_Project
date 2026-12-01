import { describe, it, expect, vi, beforeEach } from 'vitest';

const USER = { id: 'user-1' };

// A stand-in for the Supabase client. Each from(table) call returns a chainable builder that
// records what was asked, and can be awaited to give the answer prepared for that table.
const calls = [];
const answers = {};
const fake = {
  auth: { getSession: vi.fn(), signInAnonymously: vi.fn() },
  from: (table) => {
    const record = { table, steps: [] };
    calls.push(record);
    const builder = new Proxy({}, {
      get: (_, method) => {
        if (method === 'then') return (resolve, reject) => Promise.resolve(answers[table] ?? { data: null, error: null }).then(resolve, reject);
        return (...args) => (record.steps.push([method, ...args]), builder);
      },
    });
    return builder;
  },
};

vi.mock('../src/supabase.js', () => ({ supabase: fake }));

let progress;
beforeEach(async () => {
  calls.length = 0;
  for (const key of Object.keys(answers)) delete answers[key];
  fake.auth.getSession.mockReset().mockResolvedValue({ data: { session: null } });
  fake.auth.signInAnonymously.mockReset().mockResolvedValue({ data: { session: { user: USER } }, error: null });
  vi.resetModules(); // a fresh module, so the remembered player starts empty
  vi.doMock('../src/supabase.js', () => ({ supabase: fake }));
  progress = await import('../src/progress.js');
});

const step = (record, name) => record.steps.find(([method]) => method === name);

describe('signing in', () => {
  it('signs in anonymously once, even when two requests start at the same moment', async () => {
    answers.sudoku_progress = { data: null, error: null };
    answers.sudoku_best_times = { data: [], error: null };
    await Promise.all([progress.loadSave(), progress.loadBestTimes()]);
    expect(fake.auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('reuses a session the browser already has', async () => {
    fake.auth.getSession.mockResolvedValue({ data: { session: { user: USER } } });
    answers.sudoku_progress = { data: null, error: null };
    await progress.loadSave();
    expect(fake.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it('tries again later if signing in failed', async () => {
    fake.auth.signInAnonymously.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    answers.sudoku_progress = { data: null, error: null };
    await expect(progress.loadSave()).rejects.toThrow('offline');
    await expect(progress.loadSave()).resolves.toBeNull();
  });
});

describe('loadSave', () => {
  it('returns null for a player with no saved game', async () => {
    answers.sudoku_progress = { data: null, error: null };
    expect(await progress.loadSave()).toBeNull();
  });

  it('turns database columns into the shape Game.fromSave expects', async () => {
    answers.sudoku_progress = {
      data: { puzzle_id: 3, difficulty: 'hard', seed: 8, clues: 27, hardest: 'x-wing', puzzle: 'p', solution: 's', grid: 'g', notes: [1, 2], elapsed_ms: 4000, hints_used: 2 },
      error: null,
    };
    expect(await progress.loadSave()).toEqual({
      puzzleId: 3, difficulty: 'hard', seed: 8, clues: 27, hardest: 'x-wing', puzzle: 'p', solution: 's', grid: 'g', notes: [1, 2], elapsedMs: 4000, hintsUsed: 2,
    });
  });

  it('sets a timeout before maybeSingle (the order the client requires)', async () => {
    answers.sudoku_progress = { data: null, error: null };
    await progress.loadSave();
    const names = calls.at(-1).steps.map(([method]) => method);
    expect(names.indexOf('abortSignal')).toBeGreaterThanOrEqual(0);
    expect(names.indexOf('abortSignal')).toBeLessThan(names.indexOf('maybeSingle'));
  });

  it('throws when the request fails', async () => {
    answers.sudoku_progress = { data: null, error: new Error('boom') };
    await expect(progress.loadSave()).rejects.toThrow('boom');
  });
});

describe('writeSave', () => {
  const save = { puzzleId: 3, difficulty: 'easy', seed: 1, clues: 30, hardest: 'naked single', puzzle: 'p', solution: 's', grid: 'g', notes: [0, 1], elapsedMs: 900, hintsUsed: 1 };

  it('upserts the game as database columns, tagged with the player', async () => {
    answers.sudoku_progress = { error: null };
    await progress.writeSave(save);
    const call = calls.at(-1);
    expect(call.table).toBe('sudoku_progress');
    const [, row] = step(call, 'upsert');
    expect(row).toMatchObject({ user_id: 'user-1', puzzle_id: 3, difficulty: 'easy', seed: 1, grid: 'g', notes: [0, 1], elapsed_ms: 900, hints_used: 1 });
    expect(typeof row.updated_at).toBe('string');
  });

  it('throws when the database refuses', async () => {
    answers.sudoku_progress = { error: new Error('rejected') };
    await expect(progress.writeSave(save)).rejects.toThrow('rejected');
  });
});

describe('clearSave', () => {
  it('deletes the player\'s own row', async () => {
    answers.sudoku_progress = { error: null };
    await progress.clearSave();
    const call = calls.at(-1);
    expect(step(call, 'delete')).toBeTruthy();
    expect(step(call, 'eq')).toEqual(['eq', 'user_id', 'user-1']);
  });
});

describe('recordResult', () => {
  it('adds a row to the results table', async () => {
    answers.sudoku_results = { error: null };
    await progress.recordResult({ difficulty: 'medium', elapsedMs: 61234.6, hintsUsed: 0, puzzleId: 4, seed: 77 });
    const call = calls.at(-1);
    expect(call.table).toBe('sudoku_results');
    expect(step(call, 'insert')[1]).toEqual({ user_id: 'user-1', puzzle_id: 4, difficulty: 'medium', seed: 77, elapsed_ms: 61235, hints_used: 0 });
  });

  it('never sends a zero-second time, which the table would refuse', async () => {
    answers.sudoku_results = { error: null };
    await progress.recordResult({ difficulty: 'easy', elapsedMs: 0, hintsUsed: 0, puzzleId: null, seed: 1 });
    expect(step(calls.at(-1), 'insert')[1].elapsed_ms).toBe(1);
  });
});

describe('loadBestTimes', () => {
  it('turns the view\'s rows into an object keyed by level', async () => {
    answers.sudoku_best_times = {
      data: [
        { difficulty: 'easy', solved: 3, best_ms: 90000, best_ms_no_hints: 120000 },
        { difficulty: 'hard', solved: 1, best_ms: 400000, best_ms_no_hints: null },
      ],
      error: null,
    };
    expect(await progress.loadBestTimes()).toEqual({
      easy: { solved: 3, bestMs: 90000, bestMsNoHints: 120000 },
      hard: { solved: 1, bestMs: 400000, bestMsNoHints: null },
    });
  });

  it('returns an empty object for a player with no results', async () => {
    answers.sudoku_best_times = { data: [], error: null };
    expect(await progress.loadBestTimes()).toEqual({});
  });
});

describe('without Supabase settings', () => {
  it('throws a clear error instead of crashing', async () => {
    vi.resetModules();
    vi.doMock('../src/supabase.js', () => ({ supabase: null }));
    const unconfigured = await import('../src/progress.js');
    await expect(unconfigured.loadSave()).rejects.toThrow(/not configured/);
  });
});
