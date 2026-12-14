import type { DailyAyah, SearchResult } from './aiService';
import { fetchAyahs, fetchTranslations } from './quranApi';
import { stripTranslationHtml } from '../utils/aiVerseText';

/** The verse text the rest of the app shows, or null if the reference is not real. */
async function getAyahText(surahId: number, ayahNumber: number): Promise<string | null> {
  const ayahs = (await fetchAyahs(surahId)) as Array<{ verse_number: number; text_uthmani: string }>;
  return ayahs.find((a) => Number(a.verse_number) === ayahNumber)?.text_uthmani.trim() ?? null;
}

async function getTranslation(surahId: number, ayahNumber: number, translationId: number): Promise<string> {
  try {
    const all = (await fetchTranslations(surahId, translationId)) as Array<{ text: string }>;
    return stripTranslationHtml(all[ayahNumber - 1]?.text ?? '');
  } catch {
    return '';
  }
}

export async function hydrateDailyAyah(ayah: DailyAyah): Promise<DailyAyah | null> {
  const arabicText = await getAyahText(ayah.surahId, ayah.ayahNumber);
  if (!arabicText) return null;
  return { ...ayah, verseKey: `${ayah.surahId}:${ayah.ayahNumber}`, arabicText };
}

/** `translation` becomes the Arabic verse for Arabic users, a published translation otherwise. */
export async function hydrateSearchResults(
  results: SearchResult[],
  lang: string,
  translationId: number,
): Promise<SearchResult[]> {
  const hydrated = await Promise.all(
    results.map(async (result) => {
      const arabic = await getAyahText(result.surahId, result.ayahNumber);
      if (!arabic) return null;
      const translation =
        lang === 'ar'
          ? arabic
          : (await getTranslation(result.surahId, result.ayahNumber, translationId)) || arabic;
      return { ...result, verseKey: `${result.surahId}:${result.ayahNumber}`, translation };
    }),
  );
  return hydrated.filter((r): r is SearchResult => r !== null);
}
