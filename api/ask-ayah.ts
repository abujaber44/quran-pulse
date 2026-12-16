import type { VercelRequest, VercelResponse } from '@vercel/node';
import { answerQuestion, asText } from './_lib/answer.js';
import { chatHistory, guard, text } from './_lib/guard.js';
import { loadLibrary } from './_lib/library.js';
import { ANSWER_MODEL, modelCall, overDailyLimit } from './_lib/model.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'ask-ayah', 10)) return;

  const body = req.body as Record<string, unknown>;
  const verseKey = text(body.verseKey, 8);
  const question = text(body.question, 600).trim();
  if (!question || !/^\d{1,3}:\d{1,3}$/.test(verseKey)) {
    return res.status(400).json({ error: 'Missing required fields: question, verseKey' });
  }

  const library = loadLibrary();
  if (!library) {
    console.error('api/_data/library.json.gz is missing: run scripts/build-ask-library.mjs before deploying');
    return res.status(503).json({ error: 'Ask is not available yet' });
  }
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] ?? 'unknown';
  if (overDailyLimit(ip)) return res.status(429).json({ error: 'Daily question limit reached. Please try again tomorrow.' });

  const lang = body.lang === 'ar' ? 'ar' : 'en';
  try {
    const result = await answerQuestion(library, modelCall(ANSWER_MODEL), {
      question,
      lang,
      verseKey,
      tafsir: true,
      history: chatHistory(body.conversationHistory),
    });
    return res.status(200).json({ answer: asText(result, lang) });
  } catch (error) {
    console.error('Ask ayah failed:', error);
    return res.status(500).json({ error: 'Failed to get AI response. Please try again.' });
  }
}
