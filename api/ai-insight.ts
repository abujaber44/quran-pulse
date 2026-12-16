import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { asText } from './_lib/answer.js';
import { chatHistory, guard, text, textList } from './_lib/guard.js';
import { explainDhikr, explainMiracle, reflectOnHadith } from './_lib/insight.js';
import { loadLibrary } from './_lib/library.js';
import { ANSWER_MODEL, modelCall, overDailyLimit } from './_lib/model.js';

const client = new Anthropic();
const SHORT_MODEL = 'claude-haiku-4-5';

const PROMPTS: Record<string, Record<string, string>> = {
  share: {
    en: `You write a single short note to accompany a Quran verse that someone is sharing with a friend or family member.
- If an intention is provided (comfort, congratulate, condolence, encouragement, gratitude), write 1-2 warm, personal sentences connecting THIS specific verse to that intention, addressed gently to the recipient.
- If no intention is provided, write exactly one elegant sentence of reflection (tadabbur) on the verse.
- Never repeat or quote the verse text. No hashtags, no emojis, no greetings like "Dear...".
- Output only the note text, nothing else.
- Respond entirely in English.`,
    ar: `أنت تكتب ملاحظة قصيرة واحدة ترافق آية قرآنية يشاركها شخص مع صديق أو قريب.
- إذا وُجدت نية (مواساة، تهنئة، تعزية، تشجيع، امتنان)، اكتب جملة أو جملتين دافئتين شخصيتين تربطان هذه الآية تحديداً بتلك النية، موجّهة برفق إلى المتلقي.
- إذا لم تُذكر نية، اكتب جملة واحدة أنيقة من التدبر في الآية.
- لا تكرر نص الآية ولا تقتبسه. بدون وسوم أو رموز تعبيرية أو تحيات.
- أخرج نص الملاحظة فقط لا غير.
- أجب بالكامل باللغة العربية.`,
  },
};

// The app stores a successful reply for a week, so a failure is sent as an error
const noAnswer = (res: VercelResponse, lang: 'en' | 'ar') =>
  res.status(502).json({
    error: lang === 'ar' ? 'تعذّر توثيق إجابة من المصادر. حاول مرة أخرى.' : "I couldn't confirm an answer against my sources. Please try again.",
  });

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'ai-insight', 15)) return;

  const { type, context, lang } = req.body as { type?: string; context?: Record<string, any>; lang?: string };

  if (!type || !context || !['miracle', 'hadith', 'athkar', 'share'].includes(type)) {
    return res.status(400).json({ error: 'Missing or invalid type. Must be: miracle, hadith, athkar, or share' });
  }

  const resolvedLang = lang === 'ar' ? 'ar' : 'en';

  // The share note is about a verse the user already has in front of them
  const library = type === 'share' ? null : loadLibrary();
  if (type !== 'share' && !library) {
    console.error('api/_data/library.json.gz is missing: run scripts/build-ask-library.mjs before deploying');
    return res.status(503).json({ error: 'Explanations are not available yet' });
  }

  try {
    if (type === 'hadith') {
      const insight = await reflectOnHadith(library!, modelCall(SHORT_MODEL), {
        arabic: text(context.arabic, 4000),
        english: text(context.english, 4000),
        source: text(context.source, 200),
      }, resolvedLang);
      if (!insight) return noAnswer(res, resolvedLang);
      return res.status(200).json({ insight });
    }

    if (type === 'athkar' || type === 'miracle') {
      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] ?? 'unknown';
      if (overDailyLimit(ip)) {
        return res.status(429).json({ error: 'Daily question limit reached. Please try again tomorrow.' });
      }
      const call = modelCall(ANSWER_MODEL);
      const result = type === 'athkar'
        ? await explainDhikr(library!, call, {
          title: text(context.title, 200),
          text: text(context.text, 5000),
          repetitions: text(context.repetitions, 20),
        }, resolvedLang)
        : await explainMiracle(library!, call, {
          title: text(context.title, 200),
          summary: text(context.summary, 1000),
          detail: text(context.detail, 4000),
          ayahRefs: textList(context.ayahRefs, 20, 12),
          followUp: text(context.followUpQuestion, 600),
          history: chatHistory(context.priorMessages),
        }, resolvedLang);
      if (result.status !== 'answered' && !result.answer) return noAnswer(res, resolvedLang);
      return res.status(200).json({ insight: asText(result, resolvedLang) });
    }

    const response = await client.messages.create({
      model: SHORT_MODEL,
      max_tokens: 2048,
      system: PROMPTS.share[resolvedLang],
      messages: [{
        role: 'user',
        content: `Verse: ${text(context.verseKey, 8)} (${text(context.surahName, 60)})
Arabic: ${text(context.arabicText, 5000)}
Translation: ${text(context.translation, 5000)}
Intention: ${text(context.intention, 40) || 'none — write a single reflection sentence'}`,
      }],
    });

    const textBlock = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text');
    return res.status(200).json({ insight: textBlock?.text ?? '' });
  } catch (error) {
    console.error('AI insight error:', error);
    return res.status(500).json({ error: 'Failed to generate insight. Please try again.' });
  }
}
