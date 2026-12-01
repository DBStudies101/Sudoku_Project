import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import { CELLS, SIZE, UNITS, rowOf, colOf, bit } from './board.js';
import { Game } from './game.js';
import { fetchPuzzle } from './api.js';
import { loadSave, writeSave, clearSave, recordResult, loadBestTimes } from './progress.js';
import { Sound } from './sound.js';
import { initTheme } from './theme.js';

const $ = (sel) => document.querySelector(sel);
const appEl = $('#app');
const boardEl = $('#board');
const padEl = $('#pad');
const statusEl = $('#status');
const clockEl = $('#clock');
const levelButtons = [...document.querySelectorAll('#levels button')];
const tool = (name) => $(`#tools [data-action="${name}"]`);

let game = null;
let level = 'easy';
let busy = false;
let message = ''; // a one-off line for the status area, such as a hint; cleared by the next action

let bests = {}; // the player's best times per level, from the database
let finishNote = ''; // "New best time!" and so on, shown once a puzzle is solved
let recordedGame = null; // the finished game whose result has already been stored
let lastSavedKey = null; // what the database last received, so unchanged boards are not re-sent
let saveTimer = null;

const sound = new Sound();
let completeSet = new Set(); // rows, columns and boxes that were complete after the last draw

// Timing of the celebration, shared with the sound effects so light and music stay together
const WAVE_STAGGER_MS = 45; // a finished row, column or box lights up one cell at a time
const UNIT_GAP_MS = 260; // when one move finishes several, they play one after another
const SWEEP_STAGGER_MS = 38; // the solved sweep crosses the board diagonally

// ---- build the board and the number pad once; render() only updates them ----

const cells = Array.from({ length: CELLS }, (_, i) => {
  const el = document.createElement('div');
  el.className = 'cell';
  el.dataset.i = i;
  el.setAttribute('role', 'gridcell');
  if (colOf(i) % 3 === 2 && colOf(i) < SIZE - 1) el.classList.add('edge-r'); // line between boxes
  if (rowOf(i) % 3 === 2 && rowOf(i) < SIZE - 1) el.classList.add('edge-b');
  if ((Math.floor(rowOf(i) / 3) + Math.floor(colOf(i) / 3)) % 2 === 1) el.classList.add('tint'); // alternate boxes
  boardEl.append(el);
  return el;
});

const keys = Array.from({ length: SIZE }, (_, k) => {
  const digit = k + 1;
  const key = document.createElement('button');
  key.type = 'button';
  key.className = 'key';
  key.dataset.digit = digit;
  key.setAttribute('aria-label', `Enter ${digit}`);
  key.innerHTML = `<span class="num">${digit}</span><span class="left"></span>`;
  padEl.append(key);
  return key;
});

const eraseKey = document.createElement('button');
eraseKey.type = 'button';
eraseKey.className = 'key erase';
eraseKey.dataset.action = 'erase';
eraseKey.textContent = 'Erase';
padEl.append(eraseKey);

// ---- drawing ----

const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function cellLabel(i) {
  const v = game.grid[i];
  return `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}, ${v || 'empty'}${game.isGiven(i) ? ', given' : ''}`;
}

function statusText() {
  if (game.solved) {
    const hints = game.hintsUsed ? `, with ${game.hintsUsed} hint${game.hintsUsed === 1 ? '' : 's'}` : '';
    const note = finishNote ? ` ${finishNote}` : '';
    return `Solved in ${formatTime(game.elapsed)}${hints}.${note} Pick a level to play another.`;
  }
  if (message) return message;
  if (game.conflicts.size > 0) return 'A highlighted number repeats in its row, column or box.';
  const best = bests[game.difficulty]?.bestMs;
  const yourBest = best ? ` Your best: ${formatTime(best)}.` : '';
  return `${capitalize(game.difficulty)} puzzle with ${game.clues} clues.${yourBest}`;
}

// Pencil marks as a 3 by 3 mini-grid, so each digit always sits in the same spot
function notesHTML(mask) {
  let html = '';
  for (let d = 1; d <= SIZE; d++) html += `<i>${mask & bit(d) ? d : ''}</i>`;
  return html;
}

function render({ celebrate: celebrating = false } = {}) {
  // A finished board is shown plain, without selection highlights
  const { peers, same } = game.solved ? { peers: new Set(), same: new Set() } : game.highlights();
  const conflicts = game.conflicts;

  cells.forEach((el, i) => {
    const value = game.grid[i];
    const notes = game.notes[i];
    if (value) el.textContent = value;
    else if (notes) el.innerHTML = notesHTML(notes);
    else el.textContent = '';

    el.classList.toggle('has-notes', !value && notes !== 0);
    el.classList.toggle('given', game.isGiven(i));
    el.classList.toggle('selected', game.selected === i && !game.solved);
    el.classList.toggle('peer', peers.has(i));
    el.classList.toggle('same', same.has(i));
    el.classList.toggle('conflict', conflicts.has(i) && !game.isGiven(i));
    el.setAttribute('aria-selected', String(game.selected === i));
    el.setAttribute('aria-label', cellLabel(i));
  });

  keys.forEach((key, k) => {
    const left = game.remaining(k + 1);
    key.querySelector('.left').textContent = left;
    key.classList.toggle('done', left === 0);
  });

  tool('undo').disabled = !game.canUndo;
  tool('redo').disabled = !game.canRedo;
  tool('notes').setAttribute('aria-pressed', String(game.notesMode));
  tool('fill').disabled = game.solved;
  tool('hint').disabled = game.solved;
  tool('hint').textContent = game.pendingHint ? 'Reveal' : 'Hint'; // a second press fills the cell in
  appEl.classList.toggle('notes-mode', game.notesMode);

  boardEl.classList.toggle('solved', game.solved);
  levelButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.level === level)));
  statusEl.textContent = statusText();
  clockEl.textContent = formatTime(game.elapsed);

  const fresh = unitsJustCompleted(); // keeps the record up to date on every draw...
  if (celebrating) celebrate(fresh); // ...but only a player's own move gets the light show

  queueSave();
  if (game.solved) finish();
}

// ---- celebrations ----

// Rows, columns and boxes that have become complete since the last draw
function unitsJustCompleted() {
  const now = new Set(game.completedUnits);
  const fresh = [...now].filter((u) => !completeSet.has(u));
  completeSet = now;
  return fresh;
}

// Once an animation has finished, drop its class, so cells go back to being plain cells
boardEl.addEventListener('animationend', (e) => {
  e.target.classList.remove('pop', 'flash', 'wave', 'sweep');
});

// Restart a one-shot CSS animation on an element, after a delay (in ms)
function play(el, className, delayMs = 0) {
  el.classList.remove(className);
  void el.offsetWidth; // forces the browser to notice the class was removed
  el.style.setProperty('--delay', `${delayMs}ms`);
  el.classList.add(className);
}

function celebrate(fresh) {
  if (game.solved) {
    // The finale replaces the smaller waves: the whole board lights up, corner to corner
    cells.forEach((el, i) => play(el, 'sweep', (rowOf(i) + colOf(i)) * SWEEP_STAGGER_MS));
    sound.solved();
    return;
  }
  fresh.slice(0, 3).forEach((unit, k) => {
    const start = k * UNIT_GAP_MS;
    UNITS[unit].forEach((cell, n) => play(cells[cell], 'wave', start + n * WAVE_STAGGER_MS));
    sound.unitComplete(WAVE_STAGGER_MS / 1000, start / 1000);
  });
}

// ---- saving ----
// The game is saved shortly after every change, and when the tab is hidden or closed.
// If saving fails (offline, or no Supabase settings) the game carries on without it.

const progressKey = () => [game.id ?? 'local', game.seed, game.grid.join(''), game.notes.join(','), game.hintsUsed].join('|');

function queueSave() {
  if (!game || busy || game.solved || progressKey() === lastSavedKey) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(), 1000); // a burst of moves becomes one request
}

async function saveNow({ force = false } = {}) {
  clearTimeout(saveTimer);
  if (!game || busy || game.solved) return;
  const key = progressKey();
  if (!force && key === lastSavedKey) return;
  try {
    await writeSave(game.toSave());
    lastSavedKey = key;
  } catch (err) {
    console.warn('Could not save progress:', err.message);
  }
}

// A finished puzzle: store the result, remove the saved game, and work out how it compared
async function finish() {
  if (recordedGame === game) return;
  const done = game;
  recordedGame = done;
  clearTimeout(saveTimer);

  const before = bests[done.difficulty]?.bestMs ?? null;
  const elapsedMs = Math.max(1, Math.round(done.elapsed));
  try {
    await recordResult({ difficulty: done.difficulty, elapsedMs, hintsUsed: done.hintsUsed, puzzleId: done.id, seed: done.seed });
    await clearSave();
    bests = await loadBestTimes();
    if (game === done) {
      if (before === null) finishNote = 'First solve at this level.';
      else if (elapsedMs < before) finishNote = 'New best time!';
      else finishNote = `Your best: ${formatTime(before)}.`;
    }
  } catch (err) {
    console.warn('Could not record the result:', err.message);
  }
  if (game === done) render();
}

// Restart a one-shot CSS animation on an element
function pulse(el, className) {
  el.classList.remove(className);
  void el.offsetWidth; // forces the browser to notice the class was removed
  el.classList.add(className);
}

// ---- actions ----

function ready() {
  return game && !busy;
}

function place(digit) {
  if (!ready()) return;
  const i = game.selected;
  message = '';
  if (!game.enter(digit)) return;

  render({ celebrate: true });
  if (game.notesMode) {
    sound.note();
    return;
  }
  pulse(cells[i], 'pop');
  if (game.conflicts.has(i)) sound.conflict();
  else sound.place(digit);
}

function clear() {
  if (!ready()) return;
  message = '';
  if (game.erase()) {
    render();
    sound.erase();
  }
}

function undo() {
  if (ready() && game.undo()) {
    message = '';
    render();
    sound.undo();
  }
}

function redo() {
  if (ready() && game.redo()) {
    message = '';
    render();
    sound.redo();
  }
}

function toggleNotes() {
  if (!ready()) return;
  game.toggleNotesMode();
  render();
  sound.note();
}

function fillNotes() {
  if (!ready()) return;
  message = '';
  if (game.fillNotes()) {
    render();
    sound.note();
  }
}

function hint() {
  if (!ready()) return;
  const given = game.hint();
  if (!given) return;
  message = given.text;
  const placed = given.kind === 'placed';
  render({ celebrate: placed }); // a revealed number can finish a row too
  pulse(cells[given.cell], 'flash');
  if (placed) sound.place(given.digit);
  else sound.hint();
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

async function startPuzzle(newLevel, { quiet = false } = {}) {
  if (busy) return;
  if (game?.hasProgress && !confirm('Start a new puzzle? Your progress on this one will be lost.')) return;

  busy = true;
  appEl.setAttribute('aria-busy', 'true');
  statusEl.textContent = 'Getting a puzzle…';
  await nextFrame(); // let the message appear before any work that could block the page

  // Prefer the puzzle library: instant, and every puzzle in it was verified ahead of time.
  // If it can't be reached, make one on this device so the game always works.
  let row = null;
  try {
    row = await fetchPuzzle(newLevel, game?.id ?? null);
  } catch (err) {
    console.warn('Puzzle library unavailable, generating on this device:', err.message);
  }

  level = newLevel;
  message = '';
  finishNote = '';
  lastSavedKey = null;
  game = row ? new Game(row) : Game.create({ difficulty: level });
  busy = false;
  appEl.removeAttribute('aria-busy');
  render();
  if (!quiet) sound.shuffle(); // not for the puzzle that is simply there when the page opens
  saveNow(); // store the new puzzle straight away, replacing any earlier saved game
}

// ---- input ----

boardEl.addEventListener('pointerdown', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell || !ready()) return;
  message = '';
  game.select(Number(cell.dataset.i));
  render();
});

padEl.addEventListener('click', (e) => {
  const key = e.target.closest('.key');
  if (!key) return;
  if (key.dataset.action === 'erase') clear();
  else place(Number(key.dataset.digit));
});

const TOOLS = { undo, redo, notes: toggleNotes, fill: fillNotes, hint };

$('#tools').addEventListener('click', (e) => {
  const button = e.target.closest('.tool');
  if (button) TOOLS[button.dataset.action]();
});

$('#levels').addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button) startPuzzle(button.dataset.level);
});

$('#new').addEventListener('click', () => startPuzzle(level));

// Sound on/off, remembered between visits
const soundButton = $('#sound');
function showSound() {
  soundButton.setAttribute('aria-pressed', String(sound.muted)); // pressed = muted
  soundButton.setAttribute('aria-label', sound.muted ? 'Turn sound on' : 'Turn sound off');
}
soundButton.addEventListener('click', () => {
  sound.setMuted(!sound.muted);
  showSound();
});
showSound();

// Browsers only start audio after a gesture, so get ready on the first tap or key press
window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
window.addEventListener('keydown', () => sound.unlock(), { once: true });

initTheme($('#theme'));

const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

document.addEventListener('keydown', (e) => {
  if (!ready()) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (mod && key === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && key === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (mod || e.altKey) return;

  if (/^[1-9]$/.test(e.key)) {
    place(Number(e.key));
  } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
    clear();
  } else if (e.key in ARROWS) {
    e.preventDefault(); // keep the page from scrolling
    game.move(...ARROWS[e.key]);
    render();
  } else if (e.key === 'Escape') {
    game.select(null);
    render();
  } else if (key === 'n') {
    toggleNotes();
  } else if (key === 'h') {
    hint();
  }
});

// ---- the clock: counts only while the puzzle is on screen and unsolved ----

let lastTick = performance.now();
setInterval(() => {
  const now = performance.now();
  if (ready() && !document.hidden && !game.solved) {
    game.addTime(now - lastTick);
    clockEl.textContent = formatTime(game.elapsed);
  }
  lastTick = now;
}, 250);

// Leaving the page: save the board and the clock. (Closing a tab is best effort; the browser can cut it short.)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveNow({ force: true });
});
window.addEventListener('pagehide', () => saveNow({ force: true }));

// ---- start: pick up a saved game if there is one, otherwise begin a new puzzle ----

async function init() {
  appEl.setAttribute('aria-busy', 'true');
  statusEl.textContent = 'Loading…';

  try {
    const save = await loadSave();
    if (save) {
      game = Game.fromSave(save); // throws on a damaged save, which is then ignored
      level = game.difficulty;
      lastSavedKey = progressKey();
      message = 'Welcome back. Your game was saved.';
    }
  } catch (err) {
    console.warn('Could not resume a saved game:', err.message);
    game = null;
  }
  appEl.removeAttribute('aria-busy');

  loadBestTimes()
    .then((times) => {
      bests = times;
      if (game) render();
    })
    .catch((err) => console.warn('Could not load best times:', err.message));

  if (game) render();
  else await startPuzzle(level, { quiet: true });
}

init();
