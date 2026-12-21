import AsyncStorage from '@react-native-async-storage/async-storage';

import { requireAiConsent } from './aiConsent';
import { sanitizeQuizQuestions } from '../utils/aiVerseText';
import { toLocalDateKey } from './prayerTimesService';

const AI_API_BASE = process.env.EXPO_PUBLIC_AI_API_URL ?? 'http://localhost:3000';

const CACHE_PREFIX = '@qp_ai_cache:';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function cacheKey(parts: unknown[]): string {
  return CACHE_PREFIX + parts.map(p => typeof p === 'string' ? p : JSON.stringify(p)).join('|');
}

async function getCached<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw) as { ts: number; data: T };
    if (Date.now() - ts > CACHE_TTL_MS) {
      void AsyncStorage.removeItem(key);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

const CACHE_MAX_ENTRIES = 60;
let prunedThisSession = false;

/**
 * Keeps the on-device cache small: drops expired entries (which would otherwise
 * linger forever if never read again) and trims to the newest few dozen.
 */
async function pruneCache(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX));
    if (keys.length === 0) return;
    const pairs = await AsyncStorage.multiGet(keys);
    const live: Array<{ key: string; ts: number }> = [];
    const drop: string[] = [];
    for (const [key, raw] of pairs) {
      let ts = 0;
      try { ts = (JSON.parse(raw ?? '{}') as { ts?: number }).ts ?? 0; } catch { /* corrupt entry */ }
      if (!ts || Date.now() - ts > CACHE_TTL_MS) drop.push(key);
      else live.push({ key, ts });
    }
    live.sort((a, b) => b.ts - a.ts);
    drop.push(...live.slice(CACHE_MAX_ENTRIES).map((e) => e.key));
    if (drop.length > 0) await AsyncStorage.multiRemove(drop);
  } catch {
    // Best effort
  }
}

function setCache(key: string, data: unknown): void {
  void AsyncStorage.setItem(key, JSON.stringify({ ts: Date.now(), data })).catch(() => {});
  if (!prunedThisSession) {
    prunedThisSession = true;
    void pruneCache();
  }
}

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export interface SearchResult {
  surahId: number;
  surahName: string;
  ayahNumber: number;
  verseKey: string;
  translation: string;
  relevance: string;
}

export interface QuizScopeInfo {
  type: 'bookmarks' | 'surah' | 'juz';
  /** Distinct surahs in the verse pool — 1 means identify_surah is pointless */
  surahCount: number;
}

export interface QuizQuestion {
  type: 'identify_surah' | 'next_ayah' | 'fill_blank' | 'correct_wording';
  prompt: string;
  /** Arabic verse text/excerpt, rendered on its own line under the prompt */
  ayahText?: string;
  options: string[];
  correctAnswer: string;
  verseKey: string;
  surahId: number;
  ayahNumber: number;
}

export interface BookmarkForQuiz {
  surahId: number;
  surahName: string;
  ayahNum: number;
  ayahText: string;
  translation: string;
}

export interface QuizHistoryEntry {
  verseKey: string;
  correct: boolean;
  timestamp: number;
}

export async function askAboutAyah(params: {
  surahName: string;
  ayahNumber: number;
  verseKey: string;
  arabicText: string;
  translation: string;
  question: string;
  conversationHistory: ChatMessage[];
  signal?: AbortSignal;
  lang?: string;
}): Promise<string> {
  const { signal, ...body } = params;
  await requireAiConsent(params.lang);

  const response = await fetch(`${AI_API_BASE}/api/ask-ayah`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error ?? 'Failed to get AI response');
  }

  const data = (await response.json()) as { answer: string };
  return data.answer;
}

export interface AskSource {
  n: number;
  id: string;
  /** 'quran', 'Bukhari.Sahih', 'Muslim.Sahih' or the id of a tafsir */
  source: string;
  sura: number;
  aya: number;
  volume: number;
  page: number;
  text: string;
  quote: string;
}

export interface AskResult {
  status: 'answered' | 'not_found' | 'declined' | 'unverified';
  answer: string;
  sources: AskSource[];
  /** Questions the reader may want to ask next */
  followUps?: string[];
}

/** One earlier message of the conversation, sent so a follow-up is understood */
export interface AskMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** A step the server reports while it works on a question */
export type AskProgress =
  | { step: 'understanding' }
  | { step: 'outline'; parts: string[] }
  | { step: 'found'; quran: number; bukhari: number; muslim: number; tafsir: number }
  | { step: 'writing' };

type AskLine =
  | ({ type: 'progress' } & AskProgress)
  | { type: 'result'; result: AskResult }
  | { type: 'error'; error?: string };

export async function askWithSources(
  question: string,
  lang: string,
  verseKey?: string,
  signal?: AbortSignal,
  onProgress?: (progress: AskProgress) => void,
  history?: AskMessage[],
): Promise<AskResult> {
  await requireAiConsent(lang);

  // Reading a reply as it arrives needs the Expo fetch; the plain one waits for all of it
  const send = onProgress ? (await import('expo/fetch')).fetch : fetch;
  const response = await (send as typeof fetch)(`${AI_API_BASE}/api/ask`, {
    method: 'POST',
    // Asked for uncompressed: Android's decoders hold back small chunks, so steps would arrive all at the end
    headers: onProgress ? { 'Content-Type': 'application/json', 'Accept-Encoding': 'identity' } : { 'Content-Type': 'application/json' },
    // 2: this version can name every tafsir the server may quote
    body: JSON.stringify({
      question, lang, verseKey, sourcesVersion: 2, progress: onProgress ? true : undefined,
      history: history?.length ? history : undefined,
    }),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error ?? `Ask failed (${response.status})`);
  }

  // A server that does not report steps answers with plain JSON
  const streamed = (response.headers.get('content-type') ?? '').includes('ndjson');
  if (!onProgress || !streamed || !response.body) return (await response.json()) as AskResult;

  // The server escapes anything outside ASCII, so each byte is one character
  const reader = response.body.getReader();
  let buffered = '';
  let result: AskResult | null = null;
  const handle = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as AskLine;
    if (event.type === 'progress') {
      const { type: _type, ...progress } = event;
      onProgress(progress);
    } else if (event.type === 'result') {
      result = event.result;
    } else if (event.type === 'error') {
      throw new Error(event.error ?? 'Ask failed');
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let text = '';
    for (let i = 0; i < value.length; i++) text += String.fromCharCode(value[i]);
    buffered += text;
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    lines.forEach(handle);
  }
  handle(buffered);
  if (!result) throw new Error('Ask failed');
  return result;
}

export async function searchVerses(
  query: string,
  signal?: AbortSignal,
  lang?: string,
): Promise<SearchResult[]> {
  const normalizedQuery = query.trim().toLowerCase();
  const key = cacheKey(['search', normalizedQuery, lang ?? 'en']);
  const cached = await getCached<SearchResult[]>(key);
  // An empty cached array is treated as a miss: a transient backend failure
  // (e.g. truncated AI output) must not pin a query to "no results" for the
  // whole cache TTL on this device.
  if (cached && cached.length > 0) return cached;

  // Search fires while typing, so a "Not now" is remembered for the session
  await requireAiConsent(lang, 'once');

  const response = await fetch(`${AI_API_BASE}/api/search-verses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, lang: lang ?? 'en' }),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error ?? 'Search failed');
  }

  const data = (await response.json()) as { results: SearchResult[] };
  if (data.results.length > 0) {
    setCache(key, data.results);
  }
  return data.results;
}

export async function getMemorizationQuiz(
  bookmarks: BookmarkForQuiz[],
  history: QuizHistoryEntry[],
  signal?: AbortSignal,
  lang?: string,
  scope?: QuizScopeInfo,
): Promise<QuizQuestion[]> {
  await requireAiConsent(lang);

  const response = await fetch(`${AI_API_BASE}/api/memorization-coach`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookmarks, history, lang: lang ?? 'en', scope }),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error ?? 'Failed to generate quiz');
  }

  const data = (await response.json()) as { questions: QuizQuestion[] };
  return sanitizeQuizQuestions(data.questions, bookmarks);
}

export async function getAiInsight(
  type: 'miracle' | 'hadith' | 'athkar',
  context: Record<string, unknown>,
  signal?: AbortSignal,
  lang?: string,
): Promise<string> {
  const key = cacheKey(['insight', type, context, lang ?? 'en']);
  const cached = await getCached<string>(key);
  if (cached) return cached;

  await requireAiConsent(lang);

  const response = await fetch(`${AI_API_BASE}/api/ai-insight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, context, lang: lang ?? 'en' }),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error ?? 'Failed to get AI insight');
  }

  const data = (await response.json()) as { insight: string };
  setCache(key, data.insight);
  return data.insight;
}

export type ShareIntention =
  | 'comfort'
  | 'congratulate'
  | 'condolence'
  | 'encouragement'
  | 'gratitude';

/**
 * A short AI note to accompany a shared ayah: a personal dedication when an
 * intention is given, or a single reflection sentence otherwise.
 * Deliberately uncached so "Regenerate" returns fresh text.
 */
export async function fetchShareNote(params: {
  surahName: string;
  verseKey: string;
  arabicText: string;
  translation: string;
  intention: ShareIntention | null;
  lang?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { signal, lang, intention, ...context } = params;
  await requireAiConsent(lang);

  const response = await fetch(`${AI_API_BASE}/api/ai-insight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'share',
      context: { ...context, intention: intention ?? '' },
      lang: lang ?? 'en',
    }),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error((errorData as { error?: string }).error ?? 'Failed to generate note');
  }

  const data = (await response.json()) as { insight: string };
  return data.insight.trim();
}

export interface DailyAyah {
  surahId: number;
  surahName: string;
  ayahNumber: number;
  verseKey: string;
  arabicText: string;
  translation: string;
  reason: string;
}

export async function fetchDailyPersonalizedAyah(
  recentSurahs: string[],
  bookmarkTags: string[],
  lang?: string,
  signal?: AbortSignal,
): Promise<DailyAyah | null> {
  // Runs on its own when Home opens, so it never interrupts with a dialog
  await requireAiConsent(lang, 'silent');
  const today = toLocalDateKey(new Date());

  const response = await fetch(`${AI_API_BASE}/api/daily-ayah`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recentSurahs, bookmarkTags, today, lang: lang ?? 'en' }),
    signal,
  });

  if (!response.ok) return null;

  const data = (await response.json()) as { ayah: DailyAyah };
  return data.ayah ?? null;
}
