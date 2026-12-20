import AsyncStorage from '@react-native-async-storage/async-storage';

import { clearConversations, getConversations, historyFor, saveConversation, type ChatTurn } from './askHistory';

const store = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => store.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => void store.set(key, value)),
  removeItem: jest.fn(async (key: string) => void store.delete(key)),
  multiRemove: jest.fn(async (keys: string[]) => keys.forEach((key) => store.delete(key))),
}));

const answered = (answer: string) => ({ status: 'answered' as const, answer, sources: [] });
const turn = (question: string, answer: string): ChatTurn => ({
  id: question, question, lang: 'en', askedAt: 1, result: answered(answer),
});

beforeEach(() => store.clear());

describe('saved ask chats', () => {
  it('turns questions saved by older versions into chats of one, once', async () => {
    store.set('@quran_pulse_ask_history', JSON.stringify([
      { question: 'What breaks the fast?', lang: 'en', askedAt: 5, result: answered('Eating.') },
    ]));
    const chats = await getConversations();
    expect(chats).toHaveLength(1);
    expect(chats[0].turns[0].question).toBe('What breaks the fast?');
    expect(store.has('@quran_pulse_ask_history')).toBe(false);
    expect(await getConversations()).toHaveLength(1);
  });

  it('replaces a chat with the same id and lists the newest first', async () => {
    await saveConversation({ id: 'a', startedAt: 1, updatedAt: 1, turns: [turn('one', 'x')] });
    await saveConversation({ id: 'b', startedAt: 2, updatedAt: 2, turns: [turn('two', 'y')] });
    const saved = await saveConversation({ id: 'a', startedAt: 1, updatedAt: 3, turns: [turn('one', 'x'), turn('more', 'z')] });
    expect(saved.map((c) => [c.id, c.turns.length])).toEqual([['a', 2], ['b', 1]]);
  });

  it('forgets everything when cleared', async () => {
    await saveConversation({ id: 'a', startedAt: 1, updatedAt: 1, turns: [turn('one', 'x')] });
    await clearConversations();
    expect(await getConversations()).toEqual([]);
    expect(AsyncStorage.multiRemove).toHaveBeenCalled();
  });
});

describe('what a follow-up sends', () => {
  it('sends the last three exchanges, leaving out unanswered questions', () => {
    const turns = [
      turn('q1', 'a1'), turn('q2', 'a2'), turn('q3', 'a3'), { ...turn('q4', ''), result: { status: 'declined' as const, answer: '', sources: [] } },
    ];
    expect(historyFor(turns).map((m) => m.content)).toEqual(['q2', 'a2', 'q3', 'a3']);
  });
});
