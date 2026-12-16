import type { VercelRequest, VercelResponse } from '@vercel/node';
import { findVerses } from './_lib/find.js';
import { guard, text as clip } from './_lib/guard.js';
import { loadLibrary } from './_lib/library.js';
import { modelCall } from './_lib/model.js';
import { arabicVerse, englishVerse } from './_lib/quran.js';

// Search runs as the user types, so it stays on the small, cheap model
const MODEL = process.env.SEARCH_MODEL ?? 'claude-haiku-4-5';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'search-verses', 10)) return;

  const body = req.body as Record<string, unknown>;
  const query = clip(body.query, 200).trim();
  if (query.length < 2) {
    return res.status(400).json({ error: 'Query must be at least 2 characters' });
  }
  const library = loadLibrary();
  if (!library) {
    console.error('api/_data/library.json.gz is missing: run scripts/build-ask-library.mjs before deploying');
    return res.status(503).json({ error: 'Search is not available yet' });
  }

  const lang = body.lang === 'ar' ? 'ar' : 'en';
  try {
    const found = await findVerses(library, modelCall(MODEL), query, lang);
    // Installed apps show `translation`, so fill it with published verse text
    const verseText = lang === 'ar' ? arabicVerse : englishVerse;
    const results = await Promise.all(
      found.map(async (r) => {
        const translation = await verseText(r.verseKey).catch(() => null);
        return translation ? { ...r, translation } : null;
      }),
    );
    return res.status(200).json({ results: results.filter(Boolean) });
  } catch (error) {
    console.error('Search error:', error);
    return res.status(500).json({ error: 'Search failed. Please try again.' });
  }
}
