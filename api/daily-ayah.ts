import type { VercelRequest, VercelResponse } from '@vercel/node';
import { quranBrackets } from './_lib/answer.js';
import { guard, textList } from './_lib/guard.js';
import { dailyReason } from './_lib/insight.js';
import { loadLibrary, TAFSIR, versePassages } from './_lib/library.js';
import { modelCall } from './_lib/model.js';
import { arabicVerse, englishVerse } from './_lib/quran.js';

const MODEL = 'claude-haiku-4-5';

const SYSTEM_PROMPTS: Record<string, string> = {
  en: `You are a wise Islamic scholar who selects a daily Quran verse for a Muslim app user. Based on their reading history, bookmarks, and the current date, pick ONE ayah that is relevant, inspiring, and connects to their spiritual journey.

Return a raw JSON object (no markdown, no code blocks) with:
- surahId (number 1-114)
- surahName (string)
- ayahNumber (number)
- verseKey (string like "2:255")

Pick REAL verses only. Be thoughtful — connect the ayah to their reading patterns or the time of year.`,

  ar: `أنت عالم إسلامي حكيم يختار آية قرآنية يومية لمستخدم تطبيق مسلم. بناءً على تاريخ قراءتهم ومفضلاتهم والتاريخ الحالي، اختر آية واحدة ملهمة ومرتبطة برحلتهم الروحية.

أرجع كائن JSON خام (بدون markdown أو كتل كود) يحتوي:
- surahId (رقم 1-114)
- surahName (اسم السورة بالعربية)
- ayahNumber (رقم)
- verseKey (مثل "2:255")

اختر آيات حقيقية فقط. كن مدروساً — اربط الآية بأنماط قراءتهم أو الوقت من السنة.`,
};

const PICK = {
  type: 'object',
  properties: {
    surahId: { type: 'integer' },
    surahName: { type: 'string' },
    ayahNumber: { type: 'integer' },
    verseKey: { type: 'string' },
  },
  required: ['surahId', 'surahName', 'ayahNumber', 'verseKey'],
  additionalProperties: false,
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'daily-ayah', 10)) return;

  const body = req.body as Record<string, unknown>;
  const { lang } = body;
  const recentSurahs = textList(body.recentSurahs, 5, 60);
  const bookmarkTags = textList(body.bookmarkTags, 5, 60);
  const today = typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : undefined;

  const resolvedLang = lang === 'ar' ? 'ar' : 'en';

  let userContext = `Today's date: ${today ?? new Date().toISOString().split('T')[0]}\n`;

  if (recentSurahs.length > 0) {
    userContext += `Recently read surahs: ${recentSurahs.join(', ')}\n`;
  } else {
    userContext += `This user is new — they haven't read any surahs yet. Pick a welcoming, foundational verse.\n`;
  }

  if (bookmarkTags.length > 0) {
    userContext += `Bookmarked themes: ${bookmarkTags.join(', ')}\n`;
  }

  try {
    // A fixed shape: asked for bare JSON, the model now and then wrote something else
    const raw = await modelCall(MODEL)({ system: SYSTEM_PROMPTS[resolvedLang], content: userContext, schema: PICK, effort: 'low' });
    if (raw === null) return res.status(500).json({ error: 'Failed to generate daily ayah' });
    const result = JSON.parse(raw) as { surahId: number; surahName: string; ayahNumber: number; verseKey: string };

    if (!result.surahId || !result.verseKey) {
      return res.status(500).json({ error: 'Invalid response from AI' });
    }

    // Installed apps show these fields directly, so none of the verse is the model's own
    result.verseKey = `${Number(result.surahId)}:${Number(result.ayahNumber)}`;
    const library = loadLibrary();
    const passages = library ? versePassages(library, result.verseKey) : [];
    const verse = passages.find((p) => p.source === 'quran');
    const meaning = passages.find((p) => p.source === TAFSIR)?.text ?? '';
    const arabicText = await arabicVerse(result.verseKey);
    const translation = resolvedLang === 'ar' ? meaning && quranBrackets(meaning) : await englishVerse(result.verseKey);
    if (!library || !verse || !arabicText || !translation) {
      return res.status(500).json({ error: 'Invalid response from AI' });
    }
    const reason = await dailyReason(modelCall(MODEL), { verse: verse.text, meaning, context: userContext }, resolvedLang);

    // Only the known fields: the model sometimes adds its own
    const { surahId, surahName, ayahNumber, verseKey } = result;
    return res.status(200).json({ ayah: { surahId, surahName, ayahNumber, verseKey, arabicText, translation, reason } });
  } catch (error) {
    console.error('Daily ayah error:', error);
    return res.status(500).json({ error: 'Failed to generate daily ayah' });
  }
}
