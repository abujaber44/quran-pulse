import { findExcerpt, sanitizeQuizQuestions, stripTranslationHtml } from './aiVerseText';
import type { QuizQuestion } from '../services/aiService';

const verses = [
  { surahId: 112, surahName: 'Al-Ikhlas', ayahNum: 1, ayahText: 'قُلْ هُوَ ٱللَّهُ أَحَدٌ', translation: '' },
  { surahId: 112, surahName: 'Al-Ikhlas', ayahNum: 2, ayahText: 'ٱللَّهُ ٱلصَّمَدُ', translation: '' },
  { surahId: 112, surahName: 'Al-Ikhlas', ayahNum: 3, ayahText: 'لَمْ يَلِدْ وَلَمْ يُولَدْ', translation: '' },
];

const base = { prompt: 'p', verseKey: '112:1', surahId: 112, ayahNumber: 1 };

describe('Quran text returned by the AI', () => {
  it('is replaced by the app’s own words', () => {
    expect(findExcerpt('هو الله احد', verses)?.text).toBe('هُوَ ٱللَّهُ أَحَدٌ');
  });

  it('is rejected when it is not in the verses', () => {
    expect(findExcerpt('قل هو الرحمن', verses)).toBeNull();
  });

  it('rebuilds a fill-in-the-blank from real text', () => {
    const [q] = sanitizeQuizQuestions(
      [{ ...base, type: 'fill_blank', ayahText: 'قل هو الله ___', correctAnswer: 'احد', options: ['احد', 'الصمد', 'الكريم', 'العظيم'] }],
      verses,
    );
    expect(q.ayahText).toBe('قُلْ هُوَ ٱللَّهُ ___');
    expect(q.correctAnswer).toBe('أَحَدٌ');
    expect(q.options).toContain('أَحَدٌ');
  });

  it('drops invented wording, unknown verses and wrong "next ayah" answers', () => {
    const bad: QuizQuestion[] = [
      { ...base, type: 'correct_wording', ayahText: '', correctAnswer: verses[0].ayahText, options: [verses[0].ayahText, 'قل هو الرحمن احد'] },
      { ...base, verseKey: '2:255', type: 'identify_surah', ayahText: 'x', correctAnswer: 'a', options: ['a', 'b'] },
      { ...base, type: 'next_ayah', ayahText: verses[0].ayahText, correctAnswer: verses[2].ayahText, options: [verses[1].ayahText, verses[2].ayahText] },
    ];
    expect(sanitizeQuizQuestions(bad, verses)).toEqual([]);
  });

  it('keeps a correct "next ayah" question', () => {
    const [q] = sanitizeQuizQuestions(
      [{ ...base, type: 'next_ayah', ayahText: 'قل هو الله احد', correctAnswer: 'الله الصمد', options: ['الله الصمد', 'لم يلد ولم يولد'] }],
      verses,
    );
    expect(q.correctAnswer).toBe(verses[1].ayahText);
  });

  it('removes footnote markup from translations', () => {
    expect(stripTranslationHtml('God<sup foot_note=1>1</sup>: there is')).toBe('God: there is');
  });
});
