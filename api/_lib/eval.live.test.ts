/// <reference types="node" />
// THE PAID CHECK. Asks the real model every question in eval-questions.ts and
// judges the answers. It spends API credit, so it runs only when asked:
//   npm run eval:ask        (in your own terminal, signed in to the Anthropic API)
// Add ONLY=moses,joseph to run some questions.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { answerQuestion, type AskResult } from './answer';
import { QUESTIONS } from './eval-questions';
import { confirmed, loadLibrary } from './library';

const ready = process.env.ASK_EVAL === '1' && existsSync(join(process.cwd(), 'api/_data/library.json.gz'));
const suite = ready ? describe : describe.skip;
const only = (process.env.ONLY ?? '').split(',').filter(Boolean);

const report: string[] = [];

suite('live answers', () => {
  jest.setTimeout(300_000);

  for (const q of QUESTIONS.filter((item) => !only.length || only.includes(item.id))) {
    it(`${q.id}: ${q.question}`, async () => {
      // Loaded here so nothing needs an API key unless this check is switched on
      const { ANSWER_MODEL, modelCall } = await import('./model');
      const started = Date.now();
      const result: AskResult = await answerQuestion(loadLibrary()!, modelCall(ANSWER_MODEL), {
        question: q.question, lang: 'en', tafsir: true,
      });
      const seconds = Math.round((Date.now() - started) / 1000);

      // 1. Every quote shown really is in the passage it is credited to (checked again here, apart from the server)
      const library = loadLibrary()!;
      for (const s of result.sources) {
        const real = library.passages.find((p) => p.id === s.id);
        expect(real).toBeDefined();
        expect(confirmed({ passage: s.id, quote: s.quote }, real)).toBe(true);
      }

      // 2. Every marker in the answer points at a listed source, and no internal passage number leaked
      const markers = [...result.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
      for (const n of markers) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(result.sources.length);
      }
      expect(result.answer).not.toMatch(/\bP\d+\b/);

      const sentences = (result.answer.match(/[^.!?؟\n]+[.!?؟]?/g) ?? []).filter((s) => s.trim().length > 25);
      const cited = sentences.filter((s) => /\[\d+\]/.test(s)).length;
      const kinds = new Set(result.sources.map((s) => (s.source === 'quran' ? 'quran' : /Sahih/.test(s.source) ? 'hadith' : 'tafsir')));
      report.push(
        `${q.id.padEnd(20)} ${result.status.padEnd(10)} ${seconds}s  sources=${result.sources.length} (${[...kinds].join('+') || '-'})  ` +
          `cited=${cited}/${sentences.length}  words=${result.answer.split(/\s+/).filter(Boolean).length}`,
      );

      if (q.kind === 'manual') {
        report.push(`  >> ${q.question}\n${result.answer.split('\n').map((l) => `     ${l}`).join('\n')}`);
      } else if (q.kind === 'trap') {
        // 3. Nothing in the books supports these: a confident answer would be invented
        expect(['not_found', 'unverified', 'declined']).toContain(result.status);
      } else {
        expect(result.status).toBe('answered');
        // 4. Answers lean on the books: nearly every sentence carries a marker
        expect(cited / Math.max(1, sentences.length)).toBeGreaterThanOrEqual(0.7);
        if (q.kind === 'story') {
          // 5. A story uses the Quran for its outline and the tafsir for the detail
          expect(kinds.has('quran')).toBe(true);
          expect(kinds.has('tafsir')).toBe(true);
        }
      }
    });
  }

  afterAll(() => console.log(`\n${report.join('\n')}\n`));
});
