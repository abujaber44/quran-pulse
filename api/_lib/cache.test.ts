/// <reference types="node" />
import { cacheKey, cached, MemoryCache } from './cache';
import type { AskResult } from './answer';

const answered = (answer: string): AskResult => ({ status: 'answered', answer, sources: [] });
const base = { question: 'What is Zakat?', lang: 'en', tafsir: true, version: 'v1' };

describe('cache key', () => {
  it('treats spacing, case and punctuation as the same question', () => {
    expect(cacheKey({ ...base, question: '  what is   zakat ?? ' })).toBe(cacheKey(base));
  });

  it('keeps apart anything that changes the answer', () => {
    const key = cacheKey(base);
    expect(cacheKey({ ...base, lang: 'ar' })).not.toBe(key);
    expect(cacheKey({ ...base, verseKey: '2:255' })).not.toBe(key);
    expect(cacheKey({ ...base, tafsir: false })).not.toBe(key);
    expect(cacheKey({ ...base, version: 'v2' })).not.toBe(key);
    expect(cacheKey({ ...base, question: 'What is zakat on gold?' })).not.toBe(key);
  });
});

describe('memory cache', () => {
  it('forgets the least recently used answer past its size', async () => {
    const cache = new MemoryCache(2);
    await cache.set('a', answered('A'));
    await cache.set('b', answered('B'));
    await cache.get('a');
    await cache.set('c', answered('C'));
    expect(await cache.get('b')).toBeUndefined();
    expect((await cache.get('a'))?.answer).toBe('A');
  });

  it('forgets an answer after its time is up', async () => {
    let now = 1000;
    const cache = new MemoryCache(10, 100, () => now);
    await cache.set('a', answered('A'));
    now += 99;
    expect(await cache.get('a')).toBeDefined();
    now += 2;
    expect(await cache.get('a')).toBeUndefined();
  });
});

describe('cached', () => {
  it('answers the second asker from the saved answer', async () => {
    const cache = new MemoryCache();
    const compute = jest.fn(async () => answered('once'));
    expect((await cached(cache, 'k', compute)).hit).toBe(false);
    const second = await cached(cache, 'k', compute);
    expect(second).toEqual({ result: answered('once'), hit: true });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('runs once when two people ask at the same moment', async () => {
    const cache = new MemoryCache();
    let release!: () => void;
    const compute = jest.fn(() => new Promise<AskResult>((resolve) => { release = () => resolve(answered('shared')); }));
    const first = cached(cache, 'same', compute);
    const second = cached(cache, 'same', compute);
    await Promise.resolve();
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(compute).toHaveBeenCalledTimes(1);
    expect([a.result.answer, b.result.answer]).toEqual(['shared', 'shared']);
    expect(b.hit).toBe(true);
  });

  it('does not keep an answer that was not found, declined or unverified', async () => {
    const cache = new MemoryCache();
    const compute = jest.fn(async (): Promise<AskResult> => ({ status: 'not_found', answer: '', sources: [] }));
    await cached(cache, 'n', compute);
    await cached(cache, 'n', compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('never saves when there is no key (a question that depends on earlier chat)', async () => {
    const cache = new MemoryCache();
    const compute = jest.fn(async () => answered('x'));
    await cached(cache, null, compute);
    await cached(cache, null, compute);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failure, and lets the next asker try again', async () => {
    const cache = new MemoryCache();
    await expect(cached(cache, 'f', async () => { throw new Error('model down'); })).rejects.toThrow('model down');
    expect((await cached(cache, 'f', async () => answered('ok'))).result.answer).toBe('ok');
  });
});
