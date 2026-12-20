/// <reference types="node" />
// Free check of the search against the real books: no model is called, so it
// costs nothing. It runs only where api/_data exists (not in a fresh checkout).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { answerQuestion, type ModelCall } from './answer';
import { QUESTIONS } from './eval-questions';
import { loadLibrary } from './library';

const have = existsSync(join(process.cwd(), 'api/_data/library.json.gz'));
const suite = have ? describe : describe.skip;

/** Plays the model: gives the planned search words, then reads back the passages it was shown. */
async function passagesFor(plan: { terms: string[]; verses?: string[]; broad?: boolean }, question: string) {
  let listing = '';
  const call: ModelCall = async ({ content }) => {
    if (!listing && !content.includes('<passages>')) {
      return JSON.stringify({ terms: plan.terms, verses: plan.verses ?? [], broad: plan.broad ?? false });
    }
    listing = content;
    return JSON.stringify({ found: false, answer: '', citations: [] });
  };
  await answerQuestion(loadLibrary()!, call, { question, lang: 'en', tafsir: true });
  const blocks = listing.split(/\n\n(?=\[P\d+\])/).map((b) => b.replace(/^<passages>\n/, ''));
  return { listing, blocks };
}

suite('what the search puts in front of the model', () => {
  for (const q of QUESTIONS.filter((item) => item.plan)) {
    it(`${q.id}: ${q.question}`, async () => {
      const { listing, blocks } = await passagesFor(q.plan!, q.question);
      const quran = blocks.filter((b) => /^\[P\d+\] Quran \d+:\d+ \(Quran\)/.test(b));
      const hadith = blocks.filter((b) => /\(hadith\)/.test(b));
      const tafsir = blocks.filter((b) => /\(tafsir:/.test(b));

      for (const group of q.expect?.surahs ?? []) {
        expect(quran.some((b) => group.some((s) => b.startsWith(`[P${b.match(/P(\d+)/)![1]}] Quran ${s}:`)))).toBe(true);
      }
      const surahs = new Set(quran.map((b) => b.match(/Quran (\d+):/)![1]));
      expect(surahs.size).toBeGreaterThanOrEqual(q.expect?.minSurahs ?? 0);
      expect(tafsir.length).toBeGreaterThanOrEqual(q.expect?.tafsir ?? 0);
      expect(hadith.length).toBeGreaterThanOrEqual(q.expect?.hadith ?? 0);
      for (const word of q.expect?.contains ?? []) expect(listing).toContain(word);

      // Every passage says what kind of source it is, and the whole listing stays affordable
      for (const b of blocks) expect(b).toMatch(/^\[P\d+\] .+ \((Quran|hadith|tafsir: )/);
      expect(listing.length).toBeLessThan(110_000);
    });
  }
});
