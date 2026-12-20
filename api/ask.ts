import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash } from 'node:crypto';
import { answerQuestion, PIPELINE_FINGERPRINT } from './_lib/answer.js';
import { answerCache, cacheKey, cached } from './_lib/cache.js';
import { chatHistory, guard, text } from './_lib/guard.js';
import { loadLibrary } from './_lib/library.js';
import { ANSWER_MODEL, modelCall, overDailyLimit } from './_lib/model.js';

// Saved answers are valid only for the prompts, search and model that wrote them
const VERSION = createHash('sha1').update(`${PIPELINE_FINGERPRINT}\n${ANSWER_MODEL}`).digest('hex').slice(0, 12);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'ask', 6)) return;

  const body = req.body as Record<string, unknown>;
  const question = text(body.question, 600).trim();
  const verseKey = text(body.verseKey, 8);
  // Checked first, so an empty request shows whether the books were uploaded, at no cost
  const library = loadLibrary();
  if (!library) {
    console.error('api/_data/library.json.gz is missing: run scripts/build-ask-library.mjs before deploying');
    return res.status(503).json({ error: 'Ask is not available yet' });
  }
  if (!question) return res.status(400).json({ error: 'Missing question' });

  const lang = body.lang === 'ar' ? 'ar' : 'en';
  const history = chatHistory(body.history);
  const tafsir = body.sourcesVersion === 2;
  const verse = /^\d{1,3}:\d{1,3}$/.test(verseKey) ? verseKey : undefined;
  // A question that leans on the chat before it ("and in the hadith?") is not the same question twice
  const key = history.length ? null : cacheKey({ question, lang, verseKey: verse, tafsir, version: VERSION });

  // An app that asks to follow along gets one line of JSON per step, then the answer.
  // Characters outside ASCII are escaped, so the stream can be read byte by byte.
  const follow = body.progress === true;
  const send = (event: Record<string, unknown>) =>
    res.write(JSON.stringify(event).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n');
  const startStream = () => {
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
  };

  // A saved answer costs nothing, so it does not count against the day's limit
  const saved = key ? await answerCache.get(key) : undefined;
  if (saved) {
    if (!follow) return res.status(200).json(saved);
    startStream();
    send({ type: 'result', result: saved });
    return res.end();
  }

  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] ?? 'unknown';
  if (overDailyLimit(ip)) return res.status(429).json({ error: 'Daily question limit reached. Please try again tomorrow.' });
  if (follow) startStream();

  try {
    const { result } = await cached(answerCache, key, () =>
      answerQuestion(library, modelCall(ANSWER_MODEL), {
        question,
        lang,
        verseKey: verse,
        // Older app versions would label the long tafsirs as Sahih Muslim
        tafsir,
        history,
        onProgress: follow ? (progress) => send({ type: 'progress', ...progress }) : undefined,
      }),
    );
    if (follow) {
      send({ type: 'result', result });
      return res.end();
    }
    return res.status(200).json(result);
  } catch (error) {
    console.error('Ask failed:', error);
    if (follow) {
      send({ type: 'error', error: 'Failed to get an answer. Please try again.' });
      return res.end();
    }
    return res.status(500).json({ error: 'Failed to get an answer. Please try again.' });
  }
}
