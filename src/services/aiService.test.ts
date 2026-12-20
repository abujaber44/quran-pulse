import { Alert } from 'react-native';

import {
  askAboutAyah,
  askWithSources,
  fetchDailyPersonalizedAyah,
  fetchShareNote,
  getAiInsight,
  getMemorizationQuiz,
  searchVerses,
} from './aiService';
import { setAiConsent } from './aiConsent';

jest.mock('react-native', () => ({ Alert: { alert: jest.fn() } }), { virtual: true });
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

// What the reply stream hands back, set per test
let streamChunks: string[] = [];
jest.mock('expo/fetch', () => ({
  fetch: jest.fn(async () => {
    const queue = [...streamChunks];
    return {
      ok: true,
      headers: { get: () => 'application/x-ndjson; charset=utf-8' },
      body: {
        getReader: () => ({
          read: async () =>
            queue.length === 0
              ? { done: true, value: undefined }
              : { done: false, value: Uint8Array.from(Array.from(queue.shift()!, (c) => c.charCodeAt(0))) },
        }),
      },
    };
  }),
}));

const alert = Alert.alert as jest.Mock;
const fetchMock = jest.fn();
globalThis.fetch = fetchMock as unknown as typeof fetch;

/** Press the dialog button at `index` (0 = Not now, 1 = Allow). */
const answer = (index: number) =>
  alert.mockImplementation((_title, _message, buttons) => buttons[index].onPress());

const everyRequest: Array<() => Promise<unknown>> = [
  () => askAboutAyah({ surahName: 'a', ayahNumber: 1, verseKey: '1:1', arabicText: 'a', translation: 't', question: 'q', conversationHistory: [] }),
  () => searchVerses('patience'),
  () => getMemorizationQuiz([], []),
  () => getAiInsight('athkar', {}),
  () => fetchShareNote({ surahName: 'a', verseKey: '1:1', arabicText: 'a', translation: 't', intention: null }),
  () => fetchDailyPersonalizedAyah([], []),
];

beforeEach(async () => {
  alert.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ answer: 'ok', results: [] }) });
  await setAiConsent(true); // forgets any earlier "Not now"
  await setAiConsent(false);
});

describe('AI consent gate', () => {
  it('sends nothing from any AI request when the user says no', async () => {
    answer(0);
    for (const request of everyRequest) {
      await expect(request()).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never shows a dialog for the automatic daily ayah', async () => {
    await expect(fetchDailyPersonalizedAyah([], [])).rejects.toThrow();
    expect(alert).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks once, then sends after the user allows', async () => {
    answer(1);
    await searchVerses('patience');
    await searchVerses('mercy');
    expect(alert).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not re-prompt typed searches after a "Not now"', async () => {
    answer(0);
    await expect(searchVerses('patience')).rejects.toThrow();
    await expect(searchVerses('mercy')).rejects.toThrow();
    expect(alert).toHaveBeenCalledTimes(1);
  });
});

describe('asking with progress', () => {
  it('reports each step and returns the answer, even when a line is split between chunks', async () => {
    answer(1);
    const result = { status: 'answered', answer: '\u0627', sources: [] };
    const lines = [
      { type: 'progress', step: 'understanding' },
      { type: 'progress', step: 'found', quran: 3, bukhari: 1, muslim: 0, tafsir: 2 },
      { type: 'progress', step: 'writing' },
      { type: 'result', result },
    ].map((event) =>
      // The server escapes anything outside ASCII, so each byte is one character
      `${JSON.stringify(event).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`);
    const whole = lines.join('');
    streamChunks = [whole.slice(0, 40), whole.slice(40, 130), whole.slice(130)];

    const steps: unknown[] = [];
    const reply = await askWithSources('q', 'en', undefined, undefined, (step) => steps.push(step));

    expect(steps.map((s) => (s as { step: string }).step)).toEqual(['understanding', 'found', 'writing']);
    expect(steps[1]).toMatchObject({ quran: 3, tafsir: 2 });
    expect(reply).toEqual(result);
  });

  it('turns an error line into an error', async () => {
    answer(1);
    streamChunks = [`${JSON.stringify({ type: 'error', error: 'Failed to get an answer.' })}\n`];
    await expect(askWithSources('q', 'en', undefined, undefined, () => undefined)).rejects.toThrow('Failed to get an answer.');
  });
});
