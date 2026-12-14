// The AI must never be the source of Quran text. These helpers replace (or
// reject) anything it returns with words taken from the app's own copy.
import { normalizeArabicForSearch } from './arabicSearch';
import type { BookmarkForQuiz, QuizQuestion } from '../services/aiService';

export const BLANK = '___';

/** Quran.com translations carry footnote markers as HTML. */
export const stripTranslationHtml = (text: string): string =>
  text.replace(/<sup[^>]*>.*?<\/sup>/g, '').replace(/<[^>]+>/g, '').trim();

const normalizeWord = (word: string) =>
  normalizeArabicForSearch(word.replace(/[^\p{Script=Arabic}\p{M}]/gu, ''));

/** Words that carry letters, with their position in the space-split original. */
const indexWords = (text: string) =>
  text
    .split(/\s+/)
    .map((raw, index) => ({ raw, index, norm: normalizeWord(raw) }))
    .filter((w) => w.norm.length > 0);

export interface VerseMatch {
  verse: BookmarkForQuiz;
  /** The matching words exactly as the app's own text has them */
  text: string;
}

/** Find `excerpt` as a run of whole words inside one of `verses`. */
export function findExcerpt(excerpt: string, verses: BookmarkForQuiz[]): VerseMatch | null {
  const wanted = indexWords(excerpt).map((w) => w.norm);
  if (wanted.length === 0) return null;

  for (const verse of verses) {
    const words = indexWords(verse.ayahText);
    for (let start = 0; start + wanted.length <= words.length; start++) {
      if (wanted.every((norm, i) => words[start + i].norm === norm)) {
        const from = words[start].index;
        const to = words[start + wanted.length - 1].index;
        return { verse, text: verse.ayahText.split(/\s+/).slice(from, to + 1).join(' ') };
      }
    }
  }
  return null;
}

const verseKeyOf = (v: BookmarkForQuiz) => `${v.surahId}:${v.ayahNum}`;

function finalize(question: QuizQuestion, correctAnswer: string, options: string[]): QuizQuestion | null {
  if (new Set(options).size !== options.length || !options.includes(correctAnswer)) return null;
  return { ...question, correctAnswer, options };
}

function sanitizeQuestion(q: QuizQuestion, verses: BookmarkForQuiz[]): QuizQuestion | null {
  const verse = verses.find((v) => verseKeyOf(v) === q.verseKey);
  if (!verse) return null;

  if (q.type === 'identify_surah') {
    if (q.surahId !== undefined && q.surahId !== verse.surahId) return null;
    const shown = findExcerpt(q.ayahText ?? '', [verse]);
    return finalize({ ...q, ayahText: shown?.text ?? verse.ayahText }, q.correctAnswer, q.options);
  }

  if (q.type === 'next_ayah') {
    const shown = findExcerpt(q.ayahText ?? '', verses);
    if (!shown) return null;
    const next = verses.find(
      (v) => v.surahId === shown.verse.surahId && v.ayahNum === shown.verse.ayahNum + 1,
    );
    if (!next) return null;

    const options: string[] = [];
    let correct: string | null = null;
    for (const option of q.options) {
      const match = findExcerpt(option, verses);
      if (!match) return null;
      options.push(match.text);
      if (option === q.correctAnswer && findExcerpt(option, [next])) correct = match.text;
    }
    return correct ? finalize({ ...q, ayahText: shown.text }, correct, options) : null;
  }

  if (q.type === 'fill_blank') {
    const parts = (q.ayahText ?? '').split(BLANK);
    const answerWords = indexWords(q.correctAnswer).length;
    if (parts.length !== 2 || answerWords === 0 || answerWords > 3) return null;

    const full = findExcerpt(`${parts[0]} ${q.correctAnswer} ${parts[1]}`, [verse]);
    if (!full) return null;

    const tokens = full.text.split(/\s+/);
    const words = indexWords(full.text);
    const before = indexWords(parts[0]).length;
    const from = words[before].index;
    const to = words[before + answerWords - 1].index;
    const answer = tokens.slice(from, to + 1).join(' ');
    const ayahText = [...tokens.slice(0, from), BLANK, ...tokens.slice(to + 1)].join(' ');

    const answerNorm = normalizeArabicForSearch(answer);
    const distractors = q.options.filter(
      (o) => o !== q.correctAnswer && normalizeArabicForSearch(o) !== answerNorm,
    );
    if (distractors.length !== q.options.length - 1) return null;
    const options = q.options.map((o) => (o === q.correctAnswer ? answer : o));
    return finalize({ ...q, ayahText }, answer, options);
  }

  // "correct_wording" asked the model to invent altered versions of verses
  return null;
}

/** Keep only questions whose Quran text can be matched to the verses we sent. */
export const sanitizeQuizQuestions = (
  questions: QuizQuestion[],
  verses: BookmarkForQuiz[],
): QuizQuestion[] =>
  questions
    .map((q) => sanitizeQuestion(q, verses))
    .filter((q): q is QuizQuestion => q !== null);
