import type { VercelRequest, VercelResponse } from '@vercel/node';
import { answerQuestion } from './_lib/answer.js';
import { chatHistory, guard, text } from './_lib/guard.js';
import { loadLibrary } from './_lib/library.js';
import { ANSWER_MODEL, modelCall, overDailyLimit } from './_lib/model.js';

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

  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] ?? 'unknown';
  if (overDailyLimit(ip)) return res.status(429).json({ error: 'Daily question limit reached. Please try again tomorrow.' });

  // An app that asks to follow along gets one line of JSON per step, then the answer.
  // Characters outside ASCII are escaped, so the stream can be read byte by byte.
  const follow = body.progress === true;
  const send = (event: Record<string, unknown>) =>
    res.write(JSON.stringify(event).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '\n');
  if (follow) {
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
  }

  try {
    const result = await answerQuestion(library, modelCall(ANSWER_MODEL), {
      question,
      lang: body.lang === 'ar' ? 'ar' : 'en',
      verseKey: /^\d{1,3}:\d{1,3}$/.test(verseKey) ? verseKey : undefined,
      // Older app versions would label the long tafsirs as Sahih Muslim
      tafsir: body.sourcesVersion === 2,
      history: chatHistory(body.history),
      onProgress: follow ? (progress) => send({ type: 'progress', ...progress }) : undefined,
    });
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
