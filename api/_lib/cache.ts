// Answers worth keeping: the same question asked again returns the saved answer instead of
// searching and paying for the model again. This copy lives in the server's memory, so it
// is shared only by requests that reach the same warm instance. Everything goes through
// AnswerCache, so a shared store (Redis) can replace it without touching the callers.
import { createHash } from 'node:crypto';
import type { AskResult } from './answer.js';

export interface AnswerCache {
  get(key: string): Promise<AskResult | undefined>;
  set(key: string, value: AskResult): Promise<void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class MemoryCache implements AnswerCache {
  private entries = new Map<string, { value: AskResult; expires: number }>();

  constructor(
    private max = 300,
    private ttlMs = 7 * DAY_MS,
    private now: () => number = Date.now,
  ) {}

  async get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Most recently used goes to the back
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  async set(key: string, value: AskResult) {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + this.ttlMs });
    while (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value as string);
  }
}

/**
 * The same question in different spacing, case or punctuation is the same question. Anything
 * that changes the answer (language, verse, app version, the prompts and model) is part of the key.
 */
export function cacheKey(input: {
  question: string;
  lang: string;
  verseKey?: string;
  tafsir: boolean;
  /** Changes whenever the prompts, search or model change, so old answers are never served */
  version: string;
}): string {
  const question = input.question
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s.,!?؟،؛:;"'“”‘’()[\]{}-]+/g, ' ')
    .trim();
  return createHash('sha256')
    .update(JSON.stringify([question, input.lang, input.verseKey ?? '', input.tafsir, input.version]))
    .digest('hex');
}

const inFlight = new Map<string, Promise<AskResult>>();

/**
 * The saved answer if there is one; otherwise `compute` runs once even when several people
 * ask at the same moment, and only a good answer is saved (an error or a refusal may not repeat).
 */
export async function cached(
  cache: AnswerCache,
  key: string | null,
  compute: () => Promise<AskResult>,
): Promise<{ result: AskResult; hit: boolean }> {
  if (!key) return { result: await compute(), hit: false };
  const saved = await cache.get(key);
  if (saved) return { result: saved, hit: true };
  const running = inFlight.get(key);
  if (running) return { result: await running, hit: true };

  const work = compute();
  inFlight.set(key, work);
  try {
    const result = await work;
    if (result.status === 'answered') await cache.set(key, result);
    return { result, hit: false };
  } finally {
    inFlight.delete(key);
  }
}

export const answerCache: AnswerCache = new MemoryCache();
