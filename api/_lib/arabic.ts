// The same folding and light stemming the library was indexed and tested with
// (quran-pulse-library/scripts/common.py).
const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭـ‌-‏﻿]/g;
const FOLD: Record<string, string> = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه', 'ؤ': 'و', 'ئ': 'ي', 'ک': 'ك', 'ی': 'ي' };

export const norm = (s: string): string =>
  s
    .replace(DIACRITICS, '')
    .replace(/[أإآٱىةؤئکی]/g, (c) => FOLD[c])
    .replace(/[^ء-ي0-9]+/g, ' ')
    .trim();

const PREFIXES = ['وبال', 'وكال', 'فبال', 'وال', 'بال', 'كال', 'فال', 'ولل', 'فلل', 'لل', 'ال', 'و'];
const SUFFIXES = ['هما', 'كما', 'هم', 'هن', 'كم', 'ها', 'نا', 'ون', 'ين', 'ات', 'ان', 'ه'];

export function stemWord(word: string): string {
  let w = word;
  for (const p of PREFIXES) {
    if (w.startsWith(p) && w.length - p.length >= (p === 'و' ? 3 : 2)) {
      w = w.slice(p.length);
      break;
    }
  }
  for (const s of SUFFIXES) {
    if (w.endsWith(s) && w.length - s.length >= 3) return w.slice(0, -s.length);
  }
  return w;
}
