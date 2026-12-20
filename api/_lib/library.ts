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
export const TAFSIR = 'Suyuti.TafsirJalalayn';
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
function search(library: Library, words: string[], source: string, every: boolean, limit: number): number[] {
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
    .slice(0, limit);
}

/** Search each book with each term, then merge so passages found by several terms rank first. */
export function retrieve(
  library: Library,
  terms: string[],
  { sources = SEARCHED, perList = PER_LIST, perSource = PER_SOURCE } = {},
): Passage[] {
  const score = new Map<number, number>();
  const bump = (doc: number, by: number) => score.set(doc, (score.get(doc) ?? 0) + by);

  for (const term of terms) {
    const all = norm(term).split(' ').filter(Boolean);
    const content = all.filter((w) => !STOP.has(w));
    const words = content.length ? content : all;
    if (!words.length) continue;

    for (const source of sources) {
      // every word first, then any word
      const found = search(library, words, source, true, perList);
      if (found.length < perList) {
        for (const doc of search(library, words, source, false, perList)) {
          if (found.length < perList && !found.includes(doc)) found.push(doc);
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

  return sources.flatMap((source) =>
    [...score.keys()]
      .filter((doc) => library.passages[doc].source === source)
      .sort((a, b) => score.get(b)! - score.get(a)!)
      .slice(0, perSource),
  )
    .sort((a, b) => score.get(b)! - score.get(a)!)
    .map((doc) => library.passages[doc]);
}

/** How many passages of each long tafsir one question may use */
const PER_TAFSIR: Record<string, number> = {
  'IbnKathir.TafsirQuran': 2,
  'Tabari.JamicBayan': 2,
  'AbuCabdAllahQurtubi.JamicLiAhkamQuran': 2,
  'IbnAhmadWahidiNaysaburi.AsbabNuzul': 2,
  'IbnAhmadWahidiNaysaburi.WajizFiTafsir': 1,
};
// Running commentaries, where the passage before a verse usually carries on into
// it. A reason of revelation or a short gloss for another verse would mislead.
const CONTINUOUS = ['IbnKathir.TafsirQuran', 'Tabari.JamicBayan'];

type TafsirRow = [string, number, number, number, number, number, string];
interface SurahTafsir {
  sources: string[];
  passages: TafsirRow[];
}

// A story question reads the same few surahs again and again
const surahCache = new Map<string, SurahTafsir>();
function surahTafsir(path: string): SurahTafsir {
  const cached = surahCache.get(path);
  if (cached) return cached;
  const data = JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as SurahTafsir;
  if (surahCache.size >= 12) surahCache.delete(surahCache.keys().next().value as string);
  surahCache.set(path, data);
  return data;
}

/**
 * The long tafsirs on one verse: for each book, the passages that share the most
 * words with the question, in the book's own order.
 */
export function tafsirPassages(
  verseKey: string,
  terms: string[],
  dir = join(process.cwd(), 'api/_data/tafsir'),
  /** Passages to keep from each book, in place of the usual number */
  perBook?: number,
): Passage[] {
  const [sura, aya] = verseKey.split(':').map(Number);
  const path = join(dir, `${sura}.json.gz`);
  if (!sura || !aya || !existsSync(path)) return [];
  const data = surahTafsir(path);
  const wanted = [...new Set(terms.flatMap((t) => norm(t).split(' ')).filter((w) => w && !STOP.has(w)).map(stemWord))];

  return data.sources.flatMap((source, index) => {
    const book = data.passages.filter((row) => row[1] === index);
    let rows = book.filter((row) => row[2] <= aya && row[3] >= aya);
    let nearby = false;
    if (!rows.length && CONTINUOUS.includes(source)) {
      rows = book.filter((row) => row[3] < aya).slice(-1);
      nearby = true;
    }
    const score = (row: TafsirRow) => {
      const words = new Set(norm(row[6]).split(' ').map(stemWord));
      return wanted.filter((w) => words.has(w)).length;
    };
    return rows
      .map((row, order) => ({ row, order, score: rows.length > 1 ? score(row) : 0 }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, perBook ?? PER_TAFSIR[source] ?? 1)
      .sort((a, b) => a.order - b.order)
      .map(({ row: [id, , from, to, volume, page, text] }) => ({
        id, source, sura, aya: from, ayaTo: to, number: 0, volume, page, text, extra: nearby ? 'nearby' : '',
      }));
  });
}

/**
 * The commentary on the verses a search found, the way a reader would look a verse
 * up in a tafsir. A story is told across many verses, and the tafsir of each is
 * where the detail between them is. `long` adds the long tafsirs (one passage per
 * book per verse); without it only the short one is added.
 */
export function expandWithTafsir(
  library: Library,
  found: Passage[],
  terms: string[],
  { long = false, verses = 4, dir }: { long?: boolean; verses?: number; dir?: string } = {},
): Passage[] {
  const taken = new Set<string>();
  const out: Passage[] = [];
  for (const p of found) {
    if (p.source !== 'quran' || taken.has(p.id)) continue;
    if (taken.size >= verses) break;
    taken.add(p.id);
    out.push(...library.passages.filter((q) => q.source === TAFSIR && q.sura === p.sura && q.aya <= p.aya && q.ayaTo >= p.aya));
    if (long) out.push(...tafsirPassages(`${p.sura}:${p.aya}`, terms, dir, 1));
  }
  return out;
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
