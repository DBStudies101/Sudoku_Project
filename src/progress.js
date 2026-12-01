import { supabase } from './supabase.js';

const LOAD_TIMEOUT_MS = 3000;

// ---- who is playing ----
// Players sign in anonymously: no account, but the browser gets a real user id, and the database
// uses it to keep each player's rows private. The promise is shared so that two calls made at the
// same moment (saved game and best times, at startup) create ONE user, not two.

let userPromise = null;

function currentUser() {
  userPromise ??= (async () => {
    if (!supabase) throw new Error('Supabase is not configured');
    const { data: { session } } = await supabase.auth.getSession();
    if (session) return session.user;
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    return data.session.user;
  })().catch((err) => {
    userPromise = null; // let a later call try again
    throw err;
  });
  return userPromise;
}

// ---- the game in progress (table: sudoku_progress, one row per player) ----

// Returns the saved game in the shape Game.fromSave expects, or null if there is none
export async function loadSave() {
  await currentUser();
  const { data, error } = await supabase
    .from('sudoku_progress')
    .select('puzzle_id, difficulty, seed, clues, hardest, puzzle, solution, grid, notes, elapsed_ms, hints_used')
    .abortSignal(AbortSignal.timeout(LOAD_TIMEOUT_MS)) // must come before maybeSingle()
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  return {
    puzzleId: data.puzzle_id,
    difficulty: data.difficulty,
    seed: data.seed,
    clues: data.clues,
    hardest: data.hardest,
    puzzle: data.puzzle,
    solution: data.solution,
    grid: data.grid,
    notes: data.notes,
    elapsedMs: data.elapsed_ms,
    hintsUsed: data.hints_used,
  };
}

// Takes Game.toSave() output. An upsert: creates the row the first time, updates it after that.
export async function writeSave(save) {
  const user = await currentUser();
  const { error } = await supabase.from('sudoku_progress').upsert({
    user_id: user.id,
    puzzle_id: save.puzzleId,
    difficulty: save.difficulty,
    seed: save.seed,
    clues: save.clues,
    hardest: save.hardest,
    puzzle: save.puzzle,
    solution: save.solution,
    grid: save.grid,
    notes: save.notes,
    elapsed_ms: save.elapsedMs,
    hints_used: save.hintsUsed,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function clearSave() {
  const user = await currentUser();
  const { error } = await supabase.from('sudoku_progress').delete().eq('user_id', user.id);
  if (error) throw error;
}

// ---- finished games (table: sudoku_results) and best times (view: sudoku_best_times) ----

export async function recordResult({ difficulty, elapsedMs, hintsUsed, puzzleId, seed }) {
  const user = await currentUser();
  const { error } = await supabase.from('sudoku_results').insert({
    user_id: user.id,
    puzzle_id: puzzleId,
    difficulty,
    seed,
    elapsed_ms: Math.max(1, Math.round(elapsedMs)), // the table refuses a zero-second solve
    hints_used: hintsUsed,
  });
  if (error) throw error;
}

// { easy: { solved, bestMs, bestMsNoHints }, ... } with only the levels the player has solved
export async function loadBestTimes() {
  await currentUser();
  const { data, error } = await supabase
    .from('sudoku_best_times')
    .select('difficulty, solved, best_ms, best_ms_no_hints')
    .abortSignal(AbortSignal.timeout(LOAD_TIMEOUT_MS));
  if (error) throw error;

  const times = {};
  for (const row of data ?? []) {
    times[row.difficulty] = { solved: row.solved, bestMs: row.best_ms, bestMsNoHints: row.best_ms_no_hints };
  }
  return times;
}
