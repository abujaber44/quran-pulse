// Search over the bundled books. Small enough (about 27,000 passages) to index
// in memory when the function starts, so no database or outside service.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { norm, stemWord } from './arabic.js';

export interface Passage {
  id: string;
  source: string;
  sura: number;
  aya: number;
  ayaTo: number;
  number: number;
  volume: number;
  page: number;
  text: string;
  /** For a verse, its everyday spelling; for a book passage, its chapter headings */
  extra: string;
}

export interface Library {
  passages: Passage[];
  normalized: string[];
  /** word → [passage index, count, passage index, count, …] */
  words: Map<string, number[]>;
  stems: Map<string, number[]>;
  lengths: number[];
  averageLength: number;
}

/** Books every question searches. Tafsir is only added for a question about one verse. */
export const SEARCHED = ['quran', 'Bukhari.Sahih', 'Muslim.Sahih'];
const TAFSIR = 'Suyuti.TafsirJalalayn';
const PER_LIST = 6;
const PER_SOURCE = 6;

const STOP = new Set(
  norm('ما ماذا هل كيف متى اين لماذا من في على عن الى إلى هو هي هذا هذه ذلك التي الذي ان أن إن لا لم لن قد كان و أو او ثم مع عند حكم قال يا ايها كل بعد قبل اذا إذا لي له').split(' '),
);

function add(index: Map<string, number[]>, token: string, doc: number) {
  const list = index.get(token);
  if (!list) index.set(token, [doc, 1]);
  else if (list[list.length - 2] === doc) list[list.length - 1]++;
  else list.push(doc, 1);
}

export function buildLibrary(passages: Passage[]): Library {
  const library: Library = { passages, normalized: [], words: new Map(), stems: new Map(), lengths: [], averageLength: 0 };
  passages.forEach((p, doc) => {
    // As the library was built: verses in everyday spelling (الليل for ٱلَّيْلِ), books with their headings
    const normalized = norm(p.source === 'quran' ? p.extra : `${p.text} ${p.extra}`);
    const tokens = normalized.split(' ').filter(Boolean);
    for (const token of tokens) {
      add(library.words, token, doc);
      add(library.stems, stemWord(token), doc);
    }
    library.normalized.push(` ${normalized} `);
    library.lengths.push(tokens.length);
  });
  library.averageLength = library.lengths.reduce((a, b) => a + b, 0) / Math.max(1, passages.length);
  return library;
}

let loaded: Library | null = null;

/** Null when the data file was not uploaded with this deployment. */
export function loadLibrary(path = join(process.cwd(), 'api/_data/library.json.gz')): Library | null {
  if (loaded) return loaded;
  if (!existsSync(path)) return null;
  const data = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as {
    sources: string[];
    passages: [string, number, number, number, number, number, number, number, string, string][];
  };
  loaded = buildLibrary(
    data.passages.map(([id, source, sura, aya, ayaTo, number, volume, page, text, extra]) => ({
      id, source: data.sources[source], sura, aya, ayaTo, number, volume, page, text, extra,
    })),
  );
  return loaded;
}

/** BM25 over passages matching every word (or any word) of the term, in one book. */
function search(library: Library, words: string[], source: string, every: boolean): number[] {
  const scores = new Map<number, number>();
  const hits = new Map<number, number>();
  const total = library.passages.length;
  words.forEach((word) => {
    const seen = new Set<number>();
    for (const [index, weight, token] of [[library.words, 2, word], [library.stems, 1, stemWord(word)]] as const) {
      const list = index.get(token);
      if (!list) continue;
      const idf = Math.log(1 + (total - list.length / 2 + 0.5) / (list.length / 2 + 0.5));
      for (let i = 0; i < list.length; i += 2) {
        const doc = list[i];
        if (library.passages[doc].source !== source) continue;
        const tf = list[i + 1];
        const norming = 1.2 * (0.25 + (0.75 * library.lengths[doc]) / library.averageLength);
        scores.set(doc, (scores.get(doc) ?? 0) + (weight * idf * tf * 2.2) / (tf + norming));
        if (!seen.has(doc)) {
          seen.add(doc);
          hits.set(doc, (hits.get(doc) ?? 0) + 1);
        }
      }
    }
  });
  return [...scores.keys()]
    .filter((doc) => !every || hits.get(doc) === words.length)
    .sort((a, b) => scores.get(b)! - scores.get(a)!)
    .slice(0, PER_LIST);
}

/** Search each book with each term, then merge so passages found by several terms rank first. */
export function retrieve(library: Library, terms: string[]): Passage[] {
  const score = new Map<number, number>();
  const bump = (doc: number, by: number) => score.set(doc, (score.get(doc) ?? 0) + by);

  for (const term of terms) {
    const all = norm(term).split(' ').filter(Boolean);
    const content = all.filter((w) => !STOP.has(w));
    const words = content.length ? content : all;
    if (!words.length) continue;

    for (const source of SEARCHED) {
      // every word first, then any word
      const found = search(library, words, source, true);
      if (found.length < PER_LIST) {
        for (const doc of search(library, words, source, false)) {
          if (found.length < PER_LIST && !found.includes(doc)) found.push(doc);
        }
      }
      // The exact wording counts for most: otherwise long passages lose to short ones sharing one word
      if (all.length > 1) {
        const phrase = ` ${all.join(' ')} `;
        found
          .filter((doc) => library.normalized[doc].includes(phrase))
          .forEach((doc, rank) => bump(doc, 3 / (10 + rank)));
      }
      found.forEach((doc, rank) => bump(doc, 1 / (10 + rank)));
    }
  }

  return SEARCHED.flatMap((source) =>
    [...score.keys()]
      .filter((doc) => library.passages[doc].source === source)
      .sort((a, b) => score.get(b)! - score.get(a)!)
      .slice(0, PER_SOURCE),
  )
    .sort((a, b) => score.get(b)! - score.get(a)!)
    .map((doc) => library.passages[doc]);
}

/** A verse and its short explanation, for a question asked from that verse. */
export function versePassages(library: Library, verseKey: string): Passage[] {
  const [sura, aya] = verseKey.split(':').map(Number);
  if (!sura || !aya) return [];
  return library.passages.filter(
    (p) => (p.source === 'quran' || p.source === TAFSIR) && p.sura === sura && p.aya <= aya && p.ayaTo >= aya,
  );
}

export interface Citation {
  passage: string;
  quote: string;
}

/** A citation counts only if the passage was retrieved and the quote really is in it. */
export function confirmed(citation: Citation, passage: Passage | undefined): boolean {
  const quote = norm(citation.quote);
  if (!passage || quote.length <= 3) return false;
  const texts = passage.source === 'quran' ? [passage.text, passage.extra] : [passage.text];
  return texts.some((text) => norm(text).includes(quote));
}
