import quranText from '../data/quranText.json';
import { fetchTranslations } from './quranApi';
import { stripTranslationHtml } from '../utils/aiVerseText';

export type DayVerse = { surahId: number; ayahNumber: number; arabicText: string };

// A short list of well-known verses of hope, patience and remembrance.
const VERSES: Array<[number, number]> = [
  [2, 152], [13, 28], [94, 5], [2, 186], [65, 3], [39, 53], [3, 139], [29, 69], [14, 7], [2, 153],
  [3, 159], [16, 97], [20, 114], [57, 4], [93, 5], [2, 286], [3, 173], [7, 156], [12, 87], [40, 60],
  [50, 16], [65, 2], [17, 82], [8, 46], [49, 13], [25, 63], [2, 45], [11, 88], [33, 41], [64, 11],
];

const DATA = quranText as unknown as Record<string, { ayahs: Array<{ number: number; text: string }> }>;

/** The same verse for everyone on a given day, read from the copy shipped with the app. */
export function getVerseOfDay(date: Date = new Date()): DayVerse {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  const [surahId, ayahNumber] = VERSES[day % VERSES.length];
  return { surahId, ayahNumber, arabicText: DATA[String(surahId)].ayahs[ayahNumber - 1].text };
}

/** Empty when the translation cannot be loaded (offline and never fetched). */
export async function getVerseTranslation(surahId: number, ayahNumber: number, translationId: number): Promise<string> {
  try {
    const all = (await fetchTranslations(surahId, translationId)) as Array<{ text: string }>;
    return stripTranslationHtml(all[ayahNumber - 1]?.text ?? '');
  } catch {
    return '';
  }
}
