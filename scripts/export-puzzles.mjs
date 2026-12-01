// Builds the puzzle library as SQL.
//
//   node scripts/export-puzzles.mjs [puzzlesPerLevel]
//
// Writes data/puzzles-seed.sql itself (as UTF-8) rather than printing, because redirecting
// with > in Windows PowerShell would save it as UTF-16 and corrupt the SQL.
//
// Puzzles come from the same seeded generator the game uses, so the output is repeatable.
// Each one is already verified: unique solution, and rated by the logic it needs.

import { writeFileSync } from 'node:fs';
import { generate, DIFFICULTY } from '../src/generator.js';

const perLevel = Number(process.argv[2] ?? 40);
const quote = (text) => `'${String(text).replaceAll("'", "''")}'`;

const seen = new Set(); // never export the same puzzle twice
const rows = [];

for (const difficulty of Object.keys(DIFFICULTY)) {
  let made = 0;
  for (let start = 1; made < perLevel; start++) {
    const p = generate({ seed: start * 1000, difficulty }); // well-spread starting seeds
    if (seen.has(p.puzzle)) continue;
    seen.add(p.puzzle);
    rows.push(p);
    made++;
  }
}

const values = rows
  .map((p) => `  (${p.seed}, ${quote(p.difficulty)}, ${p.clues}, ${quote(p.hardest)}, ${quote(p.puzzle)}, ${quote(p.solution)})`)
  .join(',\n');

const sql = `-- Sudoku puzzle library: ${rows.length} puzzles (${perLevel} per level).
-- Run data/puzzles-schema.sql first. Safe to re-run: puzzles already in the table are skipped.
-- Regenerate with: node scripts/export-puzzles.mjs ${perLevel}

insert into puzzles (seed, difficulty, clues, hardest, puzzle, solution) values
${values}
on conflict do nothing;
`;

const out = new URL('../data/puzzles-seed.sql', import.meta.url);
writeFileSync(out, sql, 'utf8');
console.log(`Wrote ${rows.length} puzzles to data/puzzles-seed.sql`);
