// Verse text for API replies comes from Quran.com, never from the model.
const BASE_URL = 'https://api.quran.com/api/v4/quran';

async function getJson(url: string): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Quran.com responded ${response.status}`);
  return response.json();
}

export async function arabicVerse(verseKey: string): Promise<string | null> {
  const data = await getJson(`${BASE_URL}/verses/uthmani?verse_key=${encodeURIComponent(verseKey)}`);
  return data.verses?.[0]?.text_uthmani?.trim() || null;
}

/** M.A.S. Abdel Haleem, footnote markers removed. */
export async function englishVerse(verseKey: string): Promise<string | null> {
  const data = await getJson(`${BASE_URL}/translations/85?verse_key=${encodeURIComponent(verseKey)}`);
  const raw: string = data.translations?.[0]?.text ?? '';
  return raw.replace(/<sup[^>]*>.*?<\/sup>/g, '').replace(/<[^>]+>/g, '').trim() || null;
}
