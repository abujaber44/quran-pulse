import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { chatHistory, guard, text } from './_lib/guard.js';

const client = new Anthropic();

const SYSTEM_PROMPTS: Record<string, string> = {
  en: `You are a knowledgeable Islamic scholar and Quran teacher. Answer questions about Quranic verses grounding your responses in classical tafsir sources (Ibn Kathir, Al-Tabari, Al-Qurtubi, Al-Sa'di).

Guidelines:
- Always reference which tafsir source you are drawing from
- Be respectful, precise, and educational
- When discussing Arabic grammar or linguistics, explain clearly for non-Arabic speakers
- If a question is outside your knowledge, say so honestly
- Keep responses focused and concise (2-4 paragraphs)
- You may reference related verses when relevant
- Do not write Quranic Arabic from memory. Quote only the ayah text given to you, and cite other verses by surah:ayah number
- You are not a mufti: for religious rulings, advise asking a qualified scholar
- Respond entirely in English.`,

  ar: `أنت عالم إسلامي ومعلم قرآن ذو خبرة واسعة. أجب عن أسئلة الآيات القرآنية مستنداً إلى مصادر التفسير الكلاسيكية (ابن كثير، الطبري، القرطبي، السعدي).

الإرشادات:
- اذكر دائماً مصدر التفسير الذي تستند إليه
- كن محترماً ودقيقاً وتعليمياً
- إذا كان السؤال خارج نطاق معرفتك، قل ذلك بصدق
- اجعل الإجابات مركّزة وموجزة (2-4 فقرات)
- يمكنك الإشارة إلى آيات ذات صلة عند الحاجة
- لا تكتب نصاً قرآنياً من ذاكرتك. اقتبس فقط نص الآية المعطى لك، وأشر إلى الآيات الأخرى برقم السورة والآية
- لست مفتياً: في الأحكام الشرعية انصح بسؤال عالم مؤهل
- أجب بالكامل باللغة العربية.`,
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'ask-ayah', 10)) return;

  const body = req.body as Record<string, unknown>;
  const { lang } = body;
  const surahName = text(body.surahName, 60);
  const ayahNumber = text(body.ayahNumber, 4);
  const verseKey = text(body.verseKey, 8);
  const arabicText = text(body.arabicText, 5000);
  const translation = text(body.translation, 5000);
  const question = text(body.question, 600);

  if (!question || !verseKey) {
    return res.status(400).json({ error: 'Missing required fields: question, verseKey' });
  }

  const systemPrompt = SYSTEM_PROMPTS[lang === 'ar' ? 'ar' : 'en'];
  const contextPrompt = `The user is asking about Surah ${surahName}, Ayah ${ayahNumber} (${verseKey}):\n\nArabic: ${arabicText}\nTranslation: ${translation}`;

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: contextPrompt },
    { role: 'assistant', content: lang === 'ar' ? 'فهمت. سأجيب عن أسئلة هذه الآية مستنداً إلى التفسير الكلاسيكي.' : 'I understand. I will answer questions about this ayah grounding my responses in classical tafsir.' },
    ...chatHistory(body.conversationHistory),
    { role: 'user', content: question },
  ];

  try {
    const response = await client.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 2048,
      system: systemPrompt,
      messages,
    });

    const textBlock = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text');
    return res.status(200).json({ answer: textBlock?.text ?? '' });
  } catch (error) {
    console.error('Claude API error:', error);
    return res.status(500).json({ error: 'Failed to get AI response. Please try again.' });
  }
}
