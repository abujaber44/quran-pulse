import { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../i18n';
import { fetchSurahs } from '../services/quranApi';

/**
 * Saved items keep the English surah name, so look the Arabic one up by number
 * when the app is in Arabic. Falls back to the saved name.
 */
export default function useSurahName() {
  const { lang } = useLanguage();
  const [arabic, setArabic] = useState<Record<number, string>>({});

  useEffect(() => {
    if (lang !== 'ar') return;
    let active = true;
    fetchSurahs()
      .then((list: { id: number; name_arabic: string }[]) => {
        if (active) setArabic(Object.fromEntries(list.map((s) => [s.id, s.name_arabic])));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lang]);

  return useCallback(
    (surahId: number, fallback: string) => (lang === 'ar' ? arabic[surahId] ?? fallback : fallback),
    [arabic, lang],
  );
}
