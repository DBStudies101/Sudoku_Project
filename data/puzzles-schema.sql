-- Sudoku: the puzzle library.
-- Run this once in the Supabase SQL Editor, then run data/puzzles-seed.sql.
-- Safe to re-run: it uses IF NOT EXISTS / CREATE OR REPLACE.

-- ---------------------------------------------------------------------------
-- Two helper functions the table uses to protect its own data
-- ---------------------------------------------------------------------------

-- True if an 81-character string is a complete, valid Sudoku solution:
-- every row, column and 3x3 box holds the digits 1-9 exactly once.
create or replace function is_valid_solution(s text)
returns boolean
language sql immutable
as $$
  with cells as (
    select
      case when substr(s, i, 1) ~ '^[1-9]$' then substr(s, i, 1)::int end as digit,
      (i - 1) / 9 as r,
      (i - 1) % 9 as c
    from generate_series(1, 81) as i
  )
  select length(s) = 81 and coalesce((
    select bool_and(n = 9)
    from (
      select count(distinct digit) as n from cells group by r
      union all
      select count(distinct digit) from cells group by c
      union all
      select count(distinct digit) from cells group by (r / 3) * 3 + (c / 3)
    ) as unit_counts
  ), false)
$$;

-- True if every given in the puzzle ('0' = empty) matches the solution
create or replace function puzzle_fits_solution(p text, s text)
returns boolean
language sql immutable
as $$
  select coalesce(bool_and(substr(p, i, 1) = '0' or substr(p, i, 1) = substr(s, i, 1)), false)
  from generate_series(1, 81) as i
$$;

-- ---------------------------------------------------------------------------
-- The table
-- ---------------------------------------------------------------------------

create table if not exists puzzles (
  id         bigint generated always as identity primary key,
  seed       int  not null check (seed >= 0),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  clues      int  not null check (clues between 17 and 81),
  hardest    text,                                         -- hardest logic technique the puzzle needs
  puzzle     text not null check (puzzle ~ '^[0-9]{81}$'),  -- 81 characters, 0 = empty
  solution   text not null check (is_valid_solution(solution)),
  created_at timestamptz not null default now(),

  unique (difficulty, seed),                               -- a seed rebuilds one puzzle per level
  unique (puzzle),                                         -- no duplicates in the library
  check (length(replace(puzzle, '0', '')) = clues),        -- the clue count must be true
  check (puzzle_fits_solution(puzzle, solution))           -- the givens must match the solution
);

create index if not exists puzzles_difficulty_idx on puzzles (difficulty);

-- ---------------------------------------------------------------------------
-- Security: anyone may read puzzles, nobody may change them through the API
-- ---------------------------------------------------------------------------

alter table puzzles enable row level security;

grant select on puzzles to anon, authenticated;

drop policy if exists "puzzles are publicly readable" on puzzles;
create policy "puzzles are publicly readable"
  on puzzles for select to anon, authenticated using (true);
-- There is deliberately no insert, update or delete policy: with RLS on, that means denied.

-- ---------------------------------------------------------------------------
-- A function the app calls to get one random puzzle at a level
-- ---------------------------------------------------------------------------

create or replace function random_puzzle(level text, except_id bigint default null)
returns setof puzzles
language sql
as $$
  select *
  from puzzles
  where difficulty = level
    and id is distinct from except_id   -- so "New puzzle" never repeats the current one
  order by random()
  limit 1
$$;

revoke execute on function random_puzzle(text, bigint) from public;
grant execute on function random_puzzle(text, bigint) to anon, authenticated;
