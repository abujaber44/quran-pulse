import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AskResult } from './aiService';

const STORAGE_KEY = '@quran_pulse_ask_history';
const MAX_ITEMS = 20;

export interface PastQuestion {
  question: string;
  verseKey?: string;
  lang: string;
  askedAt: number;
  result: AskResult;
}

export async function getPastQuestions(): Promise<PastQuestion[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PastQuestion[]) : [];
  } catch {
    return [];
  }
}

export async function addPastQuestion(item: PastQuestion): Promise<PastQuestion[]> {
  const others = (await getPastQuestions()).filter(
    (p) => !(p.question === item.question && p.verseKey === item.verseKey && p.lang === item.lang),
  );
  const next = [item, ...others].slice(0, MAX_ITEMS);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function clearPastQuestions(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}
