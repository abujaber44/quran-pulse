/// <reference types="node" />
// The passages here are made up: book texts stay out of the public repository.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { answerQuestion, asText, keepSupported, type ModelCall } from './answer';
import { findVerses } from './find';
import { bukhariPassage, dhikrTerms, explainDhikr, explainMiracle } from './insight';
import { buildLibrary, expandWithTafsir, tafsirPassages, TAFSIR, type Passage } from './library';

const passage = (id: string, source: string, text: string, sura = 0, aya = 0): Passage => ({
  id, source, sura, aya, ayaTo: aya, number: 0, volume: 1, page: 2, text, extra: source === 'quran' ? text : '',
});
const library = buildLibrary([
  passage('quran:2:1', 'quran', 'نص تجريبي عن الصبر', 2, 1),
  passage('quran:2:2', 'quran', 'نص تجريبي عن الشكر', 2, 2),
  passage('b:1', 'Bukhari.Sahih', 'حديث تجريبي عن الصبر'),
]);

const dir = mkdtempSync(join(tmpdir(), 'tafsir-'));
writeFileSync(
  join(dir, '2.json.gz'),
  gzipSync(JSON.stringify({
    sources: ['IbnKathir.TafsirQuran', 'IbnAhmadWahidiNaysaburi.AsbabNuzul'],
    passages: [
      ['k1', 0, 1, 1, 1, 5, 'شرح اول'],
      ['k2', 0, 1, 1, 1, 6, 'شرح ثان'],
      ['k3', 0, 1, 1, 1, 7, 'شرح الصبر'],
      ['a1', 1, 1, 1, 1, 8, 'سبب تجريبي'],
    ],
  })),
);

/** Answers the search-word step with `terms`, the next with `reply`. */
const stub = (reply: unknown, seen: string[] = []): ModelCall => async ({ content }) => {
  seen.push(content);
  return JSON.stringify(seen.length === 1 ? { terms: ['الصبر'] } : reply);
};

describe('tafsir lookup', () => {
  it('keeps the passages closest to the question, in book order', () => {
    expect(tafsirPassages('2:1', ['الصبر'], dir).map((p) => p.id)).toEqual(['k1', 'k3', 'a1']);
  });

  it('falls back to the earlier passage only in running commentaries', () => {
    const found = tafsirPassages('2:2', [], dir);
    expect(found.map((p) => [p.id, p.extra])).toEqual([['k3', 'nearby']]);
  });
});

describe('answers', () => {
  const reply = {
    found: true,
    answer: 'Patience matters [P1]. Unsupported claim [P2].',
    citations: [{ passage: 'P1', quote: 'عن الصبر' }, { passage: 'P2', quote: 'words that are not there' }],
  };

  it('adds the long tafsirs only when asked to', async () => {
    const without: string[] = [];
    const withThem: string[] = [];
    const input = { question: 'q', lang: 'en' as const, verseKey: '2:1', tafsirDir: dir };
    await answerQuestion(library, stub(reply, without), input);
    await answerQuestion(library, stub(reply, withThem), { ...input, tafsir: true });
    expect(without[1]).not.toContain('Tafsir Ibn Kathir');
    expect(withThem[1]).toContain('Tafsir Ibn Kathir 2:1');
  });

  it('reports each step, with how many passages came from each book', async () => {
    const steps: unknown[] = [];
    await answerQuestion(library, stub(reply), {
      question: 'q', lang: 'en', onProgress: (progress) => steps.push(progress),
    });
    expect(steps).toEqual([
      { step: 'understanding' },
      { step: 'found', quran: 1, bukhari: 1, muslim: 0, tafsir: 0 },
      { step: 'writing' },
    ]);
  });

  it('offers a few follow-up questions with a plain answer, and no more than three', async () => {
    const follow_ups = ['  What about hadith?  ', 'x', 'Explain 39:10', 'and more?', 'one too many'];
    const result = await answerQuestion(library, stub({ ...reply, follow_ups }), { question: 'q', lang: 'en' });
    expect(result.followUps).toEqual(['What about hadith?', 'Explain 39:10', 'and more?']);
  });

  it('gives no follow-ups when nothing was found', async () => {
    const result = await answerQuestion(
      library,
      stub({ found: false, answer: 'Not in these books.', citations: [], follow_ups: ['Try this?'] }),
      { question: 'q', lang: 'en' },
    );
    expect(result.followUps).toBeUndefined();
  });

  it('passes earlier turns on without their numbers or source list', async () => {
    const seen: string[] = [];
    await answerQuestion(library, stub(reply, seen), {
      question: 'and then?', lang: 'en',
      history: [{ role: 'assistant', content: 'Before [1].\n\nSources:\n[1] Quran, 2:1' }],
    });
    expect(seen[0]).toContain('Answered: Before .');
    expect(seen[0]).not.toContain('Sources:');
  });

  it('writes one block of text that lists only confirmed sources', async () => {
    const result = await answerQuestion(library, stub(reply), { question: 'q', lang: 'en', verseKey: '2:1' });
    const text = asText(result, 'en');
    expect(text).toContain('Patience matters [1].');
    expect(text).toContain('Sources:\n[1] Quran, 2:1\n«عن الصبر»');
    expect(text).not.toContain('Unsupported claim');
  });

  it('drops notes that mention a passage number', () => {
    expect(keepSupported('A verse [P1] [P2 continues it; see P1].', new Map([['P1', 1]]))).toBe('A verse [1].');
  });

  it('leaves out page numbers an edition does not have', () => {
    const source = { n: 1, id: 'm', source: 'Muslim.Sahih', sura: 0, aya: 0, volume: 0, page: 0, text: 't', quote: 'q' };
    expect(asText({ status: 'answered', answer: 'a', sources: [source] }, 'en')).toContain('[1] Sahih Muslim\n«q»');
  });

  it('shows Quran brackets for braces and credits the books', () => {
    const source = { n: 1, id: 'j', source: 'Jalalayn', sura: 2, aya: 1, volume: 0, page: 0, text: 't', quote: '{ الصبر } معناه' };
    const text = asText({ status: 'answered', answer: 'a', sources: [source] }, 'en');
    expect(text).toContain('«﴿الصبر﴾ معناه»');
    expect(text).toContain('CC BY-NC-SA 4.0');
  });

  it('never returns an empty block', () => {
    expect(asText({ status: 'unverified', answer: '', sources: [] }, 'ar')).toContain('لم أتمكن');
  });
});

describe('finding verses', () => {
  it('drops verses the search did not turn up', async () => {
    const results = [
      { verseKey: '9:9', surahName: 'x', relevance: 'invented' },
      { verseKey: '2:1', surahName: 'y', relevance: 'found' },
    ];
    expect(await findVerses(library, stub({ results }), 'patience', 'en')).toEqual([
      { surahId: 2, ayahNumber: 1, verseKey: '2:1', surahName: 'y', relevance: 'found' },
    ]);
  });
});

describe('short explanations', () => {
  it('finds the Bukhari passage that holds a hadith', () => {
    expect(bukhariPassage(library, 'تجريبي عن الصبر')?.id).toBe('b:1');
    expect(bukhariPassage(library, 'كلام غير موجود هنا')).toBeUndefined();
  });

  it('searches with the words of the dhikr', () => {
    expect(dhikrTerms('سبحان الله وبحمده، سبحان الله العظيم')).toEqual(['سبحان الله وبحمده', 'سبحان الله العظيم']);
  });

  it('keeps the meaning of a dhikr the books do not mention', async () => {
    const reply = { found: true, answer: 'It means patience.', citations: [] };
    const result = await explainDhikr(library, async () => JSON.stringify(reply), { title: 't', text: 'الصبر جميل', repetitions: '1' }, 'en');
    expect(result).toMatchObject({ status: 'answered', answer: 'It means patience.', sources: [] });
  });

  it('shows no miracle explanation that cites nothing', async () => {
    const reply = { found: true, answer: 'Proven by science.', citations: [] };
    const card = { title: 't', summary: '', detail: '', ayahRefs: ['2:1'], followUp: '', history: [] };
    const result = await explainMiracle(library, async () => JSON.stringify(reply), card, 'en', dir);
    expect(result).toMatchObject({ status: 'unverified', answer: '' });
  });
});

describe('tafsir for every question', () => {
  const withShort = buildLibrary([
    passage('quran:2:1', 'quran', 'نص تجريبي عن الصبر', 2, 1),
    passage('quran:2:2', 'quran', 'نص تجريبي عن الشكر', 2, 2),
    passage('j:2:1', TAFSIR, 'شرح موجز للآية الاولى', 2, 1),
    passage('b:1', 'Bukhari.Sahih', 'حديث تجريبي عن الصبر'),
  ]);
  const plan = (terms: string[], verses: string[] = []) => ({ terms, verses });
  const listingOf = async (ask: Parameters<typeof answerQuestion>[2], model: unknown) => {
    const seen: string[] = [];
    await answerQuestion(withShort, async ({ content }) => {
      seen.push(content);
      return JSON.stringify(seen.length === 1 ? model : { found: false, answer: '', citations: [] });
    }, ask);
    return seen[1];
  };

  it('reads the commentary on the verses a search found, long books only when allowed', () => {
    const found = withShort.passages.filter((p) => p.source === 'quran');
    const short = expandWithTafsir(withShort, found, ['الصبر'], { dir });
    expect(short.map((p) => p.id)).toEqual(['j:2:1']);
    const long = expandWithTafsir(withShort, found, ['الصبر'], { long: true, dir });
    expect(long[0].id).toBe('j:2:1');
    expect(long.some((p) => p.source === 'IbnKathir.TafsirQuran')).toBe(true);
  });

  it('labels every passage as Quran, hadith or tafsir for the model', async () => {
    const listing = await listingOf({ question: 'q', lang: 'en', tafsir: true, tafsirDir: dir }, plan(['الصبر']));
    expect(listing).toMatch(/\[P\d+\] Quran 2:1 \(Quran\)/);
    expect(listing).toMatch(/Sahih al-Bukhari \(hadith\)/);
    expect(listing).toMatch(/Tafsir Ibn Kathir 2:1 \(tafsir: a scholar's commentary, not revelation\)/);
  });

  it('pulls in the verse a question names, and ignores a reference the books do not have', async () => {
    const named = await listingOf({ question: 'q', lang: 'en', tafsir: true, tafsirDir: dir }, plan(['شيء'], ['2:2', '99:9']));
    expect(named).toContain('Quran 2:2');
    expect(named).not.toContain('99:9');
  });

  it('leaves the long tafsirs out for an app that cannot name them', async () => {
    const listing = await listingOf({ question: 'q', lang: 'en', tafsir: false, tafsirDir: dir }, plan(['الصبر']));
    expect(listing).toContain('Tafsir al-Jalalayn 2:1');
    expect(listing).not.toContain('Ibn Kathir');
  });
});

describe('a story told in parts', () => {
  const lib = buildLibrary([
    passage('quran:2:1', 'quran', 'نص تجريبي عن الصبر', 2, 1),
    passage('quran:2:2', 'quran', 'نص تجريبي عن الشكر', 2, 2),
    passage('quran:3:1', 'quran', 'نص تجريبي عن الصدق', 3, 1),
    passage('b:1', 'Bukhari.Sahih', 'حديث تجريبي عن الصبر'),
  ]);
  const parts = (n: number) =>
    [['الاول', 'الصبر'], ['الثاني', 'الشكر'], ['الثالث', 'الصدق'], ['الرابع', 'الصبر']].slice(0, n)
      .map(([title, term]) => ({ title, terms: [term] }));

  async function run(sections: { title: string; terms: string[] }[], seen: { systems: string[]; listing: string }) {
    const call: ModelCall = async ({ system, content }) => {
      seen.systems.push(system);
      if (system.startsWith('You plan how')) return JSON.stringify({ sections });
      if (content.includes('<passages>')) {
        seen.listing = content;
        return JSON.stringify({ found: false, answer: '', citations: [] });
      }
      return JSON.stringify({ terms: ['الصبر'], verses: [], broad: true });
    };
    await answerQuestion(lib, call, { question: 'tell me the story', lang: 'en', tafsir: false });
  }

  it('plans the parts, searches each, and shows the passages under their part', async () => {
    const seen = { systems: [] as string[], listing: '' };
    await run(parts(3), seen);
    expect(seen.systems).toHaveLength(3); // search words, the plan, the answer
    expect(seen.systems[2]).toContain('grouped into numbered parts');
    expect(seen.listing).toMatch(/=== Part 1: الاول ===\n\[P\d+\] Quran 2:1/);
    expect(seen.listing).toMatch(/=== Part 2: الثاني ===\n\[P\d+\] Quran 2:2/);
    expect(seen.listing).toMatch(/=== Part 3: الثالث ===\n\[P\d+\] Quran 3:1/);
  });

  it('drops a part the books give no verse for, and does not repeat a passage in two parts', async () => {
    const seen = { systems: [] as string[], listing: '' };
    await run([...parts(3), { title: 'من الذاكرة', terms: ['كلمةغيرموجودة'] }], seen);
    expect(seen.listing).not.toContain('من الذاكرة');
    expect(seen.listing).toContain('=== Part 3: الثالث ===');
    expect(seen.listing.match(/Quran 2:1 \(Quran\)/g)).toHaveLength(1);
  });

  it('uses the ordinary search when too few parts have anything behind them', async () => {
    const seen = { systems: [] as string[], listing: '' };
    await run([parts(1)[0], { title: 'ا', terms: ['غيرموجودة'] }, { title: 'ب', terms: ['غيرموجودة'] }], seen);
    expect(seen.listing).not.toContain('=== Part');
  });

  it('uses the ordinary search when the plan has fewer than three parts', async () => {
    const seen = { systems: [] as string[], listing: '' };
    await run(parts(2), seen);
    expect(seen.listing).not.toContain('=== Part');
    expect(seen.systems[2]).not.toContain('grouped into numbered parts');
  });
});
