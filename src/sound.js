// Synthesized sound effects (Web Audio API): no audio files to download or license.
// Notes come from one pentatonic scale, so any mix of them sounds gentle.

const STORE_KEY = 'sudoku:muted';
const ROOT = 261.63; // C4
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21]; // C major pentatonic over two octaves, in semitones

// Frequency of the nth note of the scale (clamped to its range)
export function noteFrequency(step) {
  const i = Math.min(Math.max(step, 0), SCALE.length - 1);
  return ROOT * 2 ** (SCALE[i] / 12);
}

// Browsers only allow audio after the player has interacted with the page. Anything scheduled
// before that would be held back and then burst out on their first tap, so skip it entirely.
// (Browsers without this API are treated as allowed.)
function playerHasInteracted() {
  if (typeof navigator === 'undefined' || !navigator.userActivation) return true;
  return navigator.userActivation.hasBeenActive;
}

function readMuted() {
  try {
    return localStorage.getItem(STORE_KEY) === '1';
  } catch {
    return false; // storage unavailable (private mode, tests): start with sound on
  }
}

export class Sound {
  // `ctx` can be injected (the tests do); otherwise one is created on first use
  constructor({ ctx = null } = {}) {
    this.ctx = ctx;
    this.master = null;
    this.muted = readMuted();
  }

  // Browsers only allow audio after a user gesture, so call this from a click, tap or key press
  unlock() {
    if (!this.muted && playerHasInteracted()) this.#context();
  }

  setMuted(muted) {
    this.muted = muted;
    try {
      localStorage.setItem(STORE_KEY, muted ? '1' : '0');
    } catch {
      /* not saved; fine */
    }
    if (!muted) this.unlock();
    return this.muted;
  }

  // ---- the effects ----

  // Writing a number: a soft click, pitched by the digit (1 is low, 9 is high)
  place(digit) {
    this.#tone({ freq: noteFrequency(digit - 1), dur: 0.18, type: 'triangle', gain: 0.1 });
  }

  // A pencil mark: a very light tick
  note() {
    this.#tone({ freq: 1250, dur: 0.05, gain: 0.04 });
  }

  // Clearing a cell: a low sigh
  erase() {
    this.#tone({ freq: 230, glideTo: 165, dur: 0.12, gain: 0.07 });
  }

  // A number that clashes with another: one low note that sags
  conflict() {
    this.#tone({ freq: 196, glideTo: 138, dur: 0.24, gain: 0.16 });
  }

  // A hint points at a cell: two gentle notes
  hint() {
    this.#tone({ freq: noteFrequency(5), dur: 0.35, type: 'triangle', gain: 0.09 });
    this.#tone({ freq: noteFrequency(7), at: 0.1, dur: 0.45, type: 'triangle', gain: 0.09 });
  }

  undo() {
    this.#tone({ freq: 520, glideTo: 410, dur: 0.08, gain: 0.06 });
  }

  redo() {
    this.#tone({ freq: 410, glideTo: 520, dur: 0.08, gain: 0.06 });
  }

  // A row, column or box finished: nine notes climbing the scale, one per cell, timed to the wave
  // of light running through those cells (`stagger` seconds apart, starting `after` seconds from now)
  unitComplete(stagger = 0.045, after = 0) {
    for (let i = 0; i < 9; i++) {
      this.#tone({ freq: noteFrequency(i), at: after + 0.04 + i * stagger, dur: 0.45, gain: 0.08 });
    }
  }

  // The puzzle is solved: a rising phrase over a low note, timed to the sweep of light across the board
  solved(after = 0) {
    [3, 5, 7, 9].forEach((step, i) => {
      this.#tone({ freq: noteFrequency(step), at: after + 0.1 + i * 0.15, dur: 1.0, gain: 0.12 });
    });
    this.#tone({ freq: ROOT / 2, at: after + 0.1, dur: 1.6, gain: 0.1 });
  }

  // A new puzzle: a soft whoosh
  shuffle() {
    this.#noise({ dur: 0.3, from: 450, to: 2200, gain: 0.09 });
  }

  // ---- internals ----

  #context() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (!this.master) this.#wire();
    // Contexts start 'suspended' until a gesture; offline test contexts have startRendering
    if (this.ctx.state === 'suspended' && !this.ctx.startRendering) {
      Promise.resolve(this.ctx.resume()).catch(() => {});
    }
    return this.ctx;
  }

  // master -> speakers, plus a quiet echo so the notes feel like they are in a room
  #wire() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;

    const echo = ctx.createDelay();
    echo.delayTime.value = 0.2;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.25;

    this.master.connect(ctx.destination);
    this.master.connect(echo);
    echo.connect(feedback);
    feedback.connect(echo);
    echo.connect(wet);
    wet.connect(ctx.destination);
  }

  // One note: quick fade in, long fade out, so it never clicks
  #tone({ freq, at = 0, dur = 0.3, type = 'sine', gain = 0.15, glideTo = null }) {
    if (this.muted || !playerHasInteracted()) return;
    const ctx = this.#context();
    if (!ctx) return;

    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(gain, t + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  // Filtered noise that sweeps upward: the whoosh
  #noise({ dur, from, to, gain }) {
    if (this.muted || !playerHasInteracted()) return;
    const ctx = this.#context();
    if (!ctx) return;

    const t = ctx.currentTime;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(gain, t + dur * 0.35);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(filter).connect(amp).connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }
}
