// Packs the books the Ask feature searches into api/_data/library.json.gz.
// The output is git-ignored (book texts stay out of the public repo) but is
// uploaded with `vercel --prod`, so build it before deploying.
//
//   node scripts/build-ask-library.mjs [path/to/quran-pulse-library]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const library = process.argv[2] ?? join(homedir(), 'dev/quran-pulse-library');
const SOURCES = ['quran', 'Bukhari.Sahih', 'Muslim.Sahih', 'Suyuti.TafsirJalalayn'];

const passages = [];
SOURCES.forEach((source, index) => {
  for (const line of readFileSync(join(library, 'data', `${source}.jsonl`), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    const [sura, aya, , ayaTo] = r.ayah ?? [];
    passages.push([r.id, index, sura ?? 0, aya ?? 0, ayaTo ?? aya ?? 0, r.number ?? 0, r.volume ?? 0, r.page ?? 0, r.text, r.text_simple ?? (r.headings ?? []).slice(-2).join(' ')]);
  }
});

mkdirSync('api/_data', { recursive: true });
const packed = gzipSync(JSON.stringify({ sources: SOURCES, passages }), { level: 9 });
writeFileSync('api/_data/library.json.gz', packed);
console.log(`${passages.length} passages, ${(packed.length / 1e6).toFixed(1)} MB`);
