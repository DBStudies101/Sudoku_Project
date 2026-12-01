import { describe, it, expect, vi, beforeEach } from 'vitest';

const PUZZLE = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const ROW = { id: 7, seed: 1, difficulty: 'easy', clues: 30, hardest: 'naked single', puzzle: PUZZLE, solution: SOLUTION };

// A stand-in for the Supabase client: rpc() returns something with abortSignal(), like the real one
const fake = { rpc: vi.fn() };
const answer = (result) => fake.rpc.mockReturnValue({ abortSignal: () => Promise.resolve(result) });

vi.mock('../src/supabase.js', () => ({ supabase: fake }));

const { fetchPuzzle } = await import('../src/api.js');

beforeEach(() => fake.rpc.mockReset());

describe('fetchPuzzle', () => {
  it('returns the puzzle row the library sends back', async () => {
    answer({ data: [ROW], error: null });
    expect(await fetchPuzzle('easy')).toEqual(ROW);
  });

  it('asks the random_puzzle function for the right level, and can exclude the current puzzle', async () => {
    answer({ data: [ROW], error: null });
    await fetchPuzzle('hard', 42);
    expect(fake.rpc).toHaveBeenCalledWith('random_puzzle', { level: 'hard', except_id: 42 });
  });

  it('sends no exclusion when there is no current library puzzle', async () => {
    answer({ data: [ROW], error: null });
    await fetchPuzzle('easy');
    expect(fake.rpc).toHaveBeenCalledWith('random_puzzle', { level: 'easy', except_id: null });
  });

  it('throws when the request fails', async () => {
    answer({ data: null, error: new Error('network down') });
    await expect(fetchPuzzle('easy')).rejects.toThrow('network down');
  });

  it('throws when the library has nothing at that level', async () => {
    answer({ data: [], error: null });
    await expect(fetchPuzzle('expert')).rejects.toThrow(/No expert puzzle/);
  });

  it('throws on malformed puzzle data instead of passing it on', async () => {
    answer({ data: [{ ...ROW, puzzle: 'not a puzzle' }], error: null });
    await expect(fetchPuzzle('easy')).rejects.toThrow();
    answer({ data: [{ ...ROW, solution: '123' }], error: null });
    await expect(fetchPuzzle('easy')).rejects.toThrow();
  });
});

describe('without Supabase settings', () => {
  it('throws a clear error so the game can generate its own puzzle', async () => {
    vi.resetModules();
    vi.doMock('../src/supabase.js', () => ({ supabase: null }));
    const { fetchPuzzle: unconfigured } = await import('../src/api.js');
    await expect(unconfigured('easy')).rejects.toThrow(/not configured/);
  });
});
