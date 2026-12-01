import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Sound, noteFrequency } from '../src/sound.js';

// A stand-in for AudioContext that counts what gets created
function fakeContext() {
  const made = { oscillators: [], noise: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ connect: (next) => next });
  return {
    made,
    currentTime: 0,
    sampleRate: 44100,
    state: 'running',
    destination: node(),
    createGain: () => ({ ...node(), gain: param() }),
    createDelay: () => ({ ...node(), delayTime: param() }),
    createOscillator: () => {
      const osc = { ...node(), frequency: param(), type: '', start() {}, stop() {} };
      made.oscillators.push(osc);
      return osc;
    },
    createBiquadFilter: () => ({ ...node(), Q: param(), frequency: param() }),
    createBuffer: (_channels, length) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      made.noise++;
      return { ...node(), start() {}, stop() {} };
    },
  };
}

describe('noteFrequency', () => {
  it('starts at middle C and rises with every step', () => {
    expect(noteFrequency(0)).toBeCloseTo(261.63, 1);
    for (let i = 1; i < 10; i++) expect(noteFrequency(i)).toBeGreaterThan(noteFrequency(i - 1));
  });

  it('reaches exactly one octave up at step 5, and clamps outside the scale', () => {
    expect(noteFrequency(5)).toBeCloseTo(noteFrequency(0) * 2, 5);
    expect(noteFrequency(-3)).toBe(noteFrequency(0));
    expect(noteFrequency(99)).toBe(noteFrequency(9));
  });
});

describe('Sound effects', () => {
  let ctx;
  let sound;
  const notes = () => ctx.made.oscillators.length;
  beforeEach(() => {
    ctx = fakeContext();
    sound = new Sound({ ctx });
    sound.muted = false;
  });

  it('writing a number is one note, and a higher digit is a higher note', () => {
    sound.place(1);
    sound.place(9);
    expect(notes()).toBe(2);
    expect(noteFrequency(8)).toBeGreaterThan(noteFrequency(0));
  });

  it('notes, erasing, undo, redo and a conflict are one sound each', () => {
    for (const effect of ['note', 'erase', 'undo', 'redo', 'conflict']) {
      const before = notes();
      sound[effect]();
      expect(notes() - before).toBe(1);
    }
  });

  it('a hint is two notes', () => {
    sound.hint();
    expect(notes()).toBe(2);
  });

  it('a finished row, column or box plays one note for each of its nine cells', () => {
    sound.unitComplete();
    expect(notes()).toBe(9);
  });

  it('solving the puzzle is a four-note phrase over a low note', () => {
    sound.solved();
    expect(notes()).toBe(5);
  });

  it('a new puzzle is a whoosh of noise, not a note', () => {
    sound.shuffle();
    expect(ctx.made.noise).toBe(1);
    expect(notes()).toBe(0);
  });

  it('makes no sound at all while muted', () => {
    sound.muted = true;
    for (const effect of ['note', 'erase', 'undo', 'redo', 'conflict', 'hint', 'unitComplete', 'solved', 'shuffle']) sound[effect]();
    sound.place(5);
    expect(notes()).toBe(0);
    expect(ctx.made.noise).toBe(0);
  });

  it('setMuted turns sound off and back on', () => {
    expect(sound.setMuted(true)).toBe(true);
    sound.place(3);
    expect(notes()).toBe(0);
    sound.setMuted(false);
    sound.place(3);
    expect(notes()).toBe(1);
  });
});

describe('before the player has interacted with the page', () => {
  let ctx;
  let sound;
  beforeEach(() => {
    ctx = fakeContext();
    sound = new Sound({ ctx });
    sound.muted = false;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('plays nothing, and does not even start the audio system', () => {
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
    sound.place(5);
    sound.unitComplete();
    sound.shuffle();
    sound.unlock();
    expect(ctx.made.oscillators).toHaveLength(0);
    expect(ctx.made.noise).toBe(0);
    expect(sound.master).toBeNull();
  });

  it('plays as soon as they have', () => {
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
    sound.place(5);
    expect(ctx.made.oscillators).toHaveLength(1);
  });

  it('treats a browser without the API as allowed', () => {
    vi.stubGlobal('navigator', {});
    sound.place(5);
    expect(ctx.made.oscillators).toHaveLength(1);
  });
});

