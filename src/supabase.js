import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;

// If the settings are missing, export null instead of crashing the whole page at import time.
// The game then simply makes its own puzzles.
export const supabase = url && key ? createClient(url, key) : null;
