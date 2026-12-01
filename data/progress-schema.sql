-- Sudoku: saved games and results, one set per player.
-- Run AFTER puzzles-schema.sql (it reuses that file's helper functions).
-- Safe to re-run. Wordscape's player_progress table is not touched: these tables all start with sudoku_.
--
-- Players sign in anonymously (no account), so each browser gets its own user id.
-- Row Level Security then makes every row visible to its owner only.

-- ---------------------------------------------------------------------------
-- The game in progress: at most one row per player
-- ---------------------------------------------------------------------------

create table if not exists sudoku_progress (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  puzzle_id  bigint references puzzles(id) on delete set null,   -- null if the puzzle was made on the device
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  seed       int  not null check (seed >= 0),
  clues      int  not null check (clues between 17 and 81),
  hardest    text,
  puzzle     text not null check (puzzle ~ '^[0-9]{81}$'),
  solution   text not null check (is_valid_solution(solution)),
  grid       text not null check (grid ~ '^[0-9]{81}$'),         -- the board right now
  notes      smallint[] not null,                                 -- 81 pencil-mark masks, one per cell
  elapsed_ms int not null default 0 check (elapsed_ms >= 0),
  hints_used int not null default 0 check (hints_used >= 0),
  updated_at timestamptz not null default now(),

  check (cardinality(notes) = 81 and 0 <= all (notes) and 511 >= all (notes)),
  check (puzzle_fits_solution(puzzle, solution)),
  check (puzzle_fits_solution(puzzle, grid))                      -- the givens must still be in place
);

alter table sudoku_progress enable row level security;
grant select, insert, update, delete on sudoku_progress to authenticated;

drop policy if exists "read own game" on sudoku_progress;
drop policy if exists "start own game" on sudoku_progress;
drop policy if exists "update own game" on sudoku_progress;
drop policy if exists "delete own game" on sudoku_progress;

create policy "read own game" on sudoku_progress for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "start own game" on sudoku_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "update own game" on sudoku_progress for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own game" on sudoku_progress for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Finished games: a log with one row per solve
-- ---------------------------------------------------------------------------

create table if not exists sudoku_results (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  puzzle_id   bigint references puzzles(id) on delete set null,
  difficulty  text not null check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  seed        int  not null check (seed >= 0),
  elapsed_ms  int  not null check (elapsed_ms > 0),
  hints_used  int  not null default 0 check (hints_used >= 0),
  finished_at timestamptz not null default now()
);

create index if not exists sudoku_results_user_idx on sudoku_results (user_id, difficulty);

alter table sudoku_results enable row level security;
grant select, insert on sudoku_results to authenticated;   -- no update or delete: results are a record

drop policy if exists "read own results" on sudoku_results;
drop policy if exists "add own results" on sudoku_results;

create policy "read own results" on sudoku_results for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "add own results" on sudoku_results for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Best times per level, worked out from the log
-- ---------------------------------------------------------------------------

-- security_invoker makes the view run as the person asking, so Row Level Security on
-- sudoku_results still applies. Without it the view would run as its owner and show EVERYONE's times.
create or replace view sudoku_best_times with (security_invoker = true) as
select
  user_id,
  difficulty,
  count(*)                                       as solved,
  min(elapsed_ms)                                as best_ms,
  min(elapsed_ms) filter (where hints_used = 0)  as best_ms_no_hints
from sudoku_results
group by user_id, difficulty;

grant select on sudoku_best_times to authenticated;
