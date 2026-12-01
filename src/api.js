import { supabase } from './supabase.js';
import { parse } from './board.js';

const TIMEOUT_MS = 4000;

// One random puzzle from the library, at a difficulty. Pass the current puzzle's id as
// exceptId so "New puzzle" never serves the same one again.
//
// Throws if the library is not configured, is slow, fails, is empty for this level, or returns
// malformed data. The caller falls back to generating a puzzle on the device.
export async function fetchPuzzle(level, exceptId = null) {
  if (!supabase) throw new Error('Supabase is not configured');

  // random_puzzle is a Postgres function (see data/puzzles-schema.sql), called through the REST API
  const { data, error } = await supabase
    .rpc('random_puzzle', { level, except_id: exceptId })
    .abortSignal(AbortSignal.timeout(TIMEOUT_MS));

  if (error) throw error;
  const row = data?.[0];
  if (!row) throw new Error(`No ${level} puzzle in the library`);

  // Never trust data off the network: these throw if the strings are malformed
  parse(row.puzzle);
  parse(row.solution);
  return row;
}
