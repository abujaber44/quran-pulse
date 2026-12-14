import { Alert } from 'react-native';

import {
  askAboutAyah,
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
