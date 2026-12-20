import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AskMessage, AskResult } from './aiService';

const CHATS_KEY = '@quran_pulse_ask_chats';
// Before conversations, each question was saved on its own
const OLD_KEY = '@quran_pulse_ask_history';
const MAX_CHATS = 20;
const MAX_TURNS = 30;
// How many earlier question and answer pairs are sent along with a new question
const HISTORY_TURNS = 3;

export interface ChatTurn {
  id: string;
  question: string;
  lang: string;
  askedAt: number;
  result: AskResult;
}

export interface Conversation {
  id: string;
  startedAt: number;
  updatedAt: number;
  /** The verse the conversation is about, if it was opened from one */
  verseKey?: string;
  turns: ChatTurn[];
}

interface OldQuestion {
  question: string;
  verseKey?: string;
  lang: string;
  askedAt: number;
  result: AskResult;
}

export const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export async function getConversations(): Promise<Conversation[]> {
  try {
    const raw = await AsyncStorage.getItem(CHATS_KEY);
    if (raw) return JSON.parse(raw) as Conversation[];

    // First visit since conversations arrived: each old question becomes a chat of one
    const old = await AsyncStorage.getItem(OLD_KEY);
    if (!old) return [];
    const converted = (JSON.parse(old) as OldQuestion[]).map((q) => ({
      id: newId(),
      startedAt: q.askedAt,
      updatedAt: q.askedAt,
      verseKey: q.verseKey,
      turns: [{ id: newId(), question: q.question, lang: q.lang, askedAt: q.askedAt, result: q.result }],
    }));
    await AsyncStorage.setItem(CHATS_KEY, JSON.stringify(converted));
    await AsyncStorage.removeItem(OLD_KEY);
    return converted;
  } catch {
    return [];
  }
}

/** Adds the conversation, or replaces the saved one with the same id, newest first. */
export async function saveConversation(chat: Conversation): Promise<Conversation[]> {
  const others = (await getConversations()).filter((c) => c.id !== chat.id);
  const trimmed = { ...chat, turns: chat.turns.slice(-MAX_TURNS) };
  const next = [trimmed, ...others].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
  await AsyncStorage.setItem(CHATS_KEY, JSON.stringify(next));
  return next;
}

export async function clearConversations(): Promise<void> {
  await AsyncStorage.multiRemove([CHATS_KEY, OLD_KEY]);
}

/** The last few exchanges, as the server wants them. Unanswered questions are left out. */
export function historyFor(turns: ChatTurn[]): AskMessage[] {
  return turns
    .slice(-HISTORY_TURNS)
    .filter((turn) => turn.result.answer.trim().length > 0)
    .flatMap((turn): AskMessage[] => [
      { role: 'user', content: turn.question },
      { role: 'assistant', content: turn.result.answer },
    ]);
}
