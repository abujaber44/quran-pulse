export type OnThisDateReflection = {
  title: string;
  text: string;
  source: string;
  arabicText?: string;
  /** Set for fetched verses, so the surah name can follow the app language. */
  surahId?: number;
  ayah?: number;
};

export const ON_THIS_DATE_REFLECTIONS: OnThisDateReflection[] = [
  {
    title: 'Ayah Insight',
    text: 'Consistent remembrance brings calm to the heart, even on busy days.',
    source: 'Quran reflection',
  },
  {
    title: 'Hadith Insight',
    text: 'Small acts done regularly are beloved, so keep your worship steady.',
    source: 'Hadith reflection',
  },
  {
    title: 'Ayah Insight',
    text: 'Patience with prayer and gratitude strengthens your daily rhythm.',
    source: 'Quran reflection',
  },
  {
    title: 'Hadith Insight',
    text: 'Mercy toward others opens doors of mercy for you.',
    source: 'Hadith reflection',
  },
  {
    title: 'Ayah Insight',
    text: 'When intentions are sincere, even simple deeds carry lasting value.',
    source: 'Quran reflection',
  },
  {
    title: 'Hadith Insight',
    text: 'A believer benefits others through good speech, service, and character.',
    source: 'Hadith reflection',
  },
];
