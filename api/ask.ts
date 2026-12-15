import Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { answerQuestion, type ModelCall } from './_lib/answer.js';
import { guard, text } from './_lib/guard.js';
import { loadLibrary } from './_lib/library.js';

const client = new Anthropic();
const MODEL = process.env.ASK_MODEL ?? 'claude-opus-5-5';

// Per server instance: this caps a runaway client, it is not a spending limit.
// Set the real limit on the API key's workspace in the Anthropic Console.
const DAILY_PER_IP = Number(process.env.ASK_DAILY_PER_IP ?? 30);
const DAILY_TOTAL = Number(process.env.ASK_DAILY_TOTAL ?? 500);
let day = '';
let total = 0;
const perIp = new Map<string, number>();

function overDailyLimit(ip: string): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    total = 0;
    perIp.clear();
  }
  const used = perIp.get(ip) ?? 0;
  if (used >= DAILY_PER_IP || total >= DAILY_TOTAL) return true;
  perIp.set(ip, used + 1);
  total++;
  return false;
}

const call: ModelCall = async ({ system, content, schema, effort }) => {
  // output_config and fallbacks are newer than the pinned SDK's types; the API takes them as sent
  const params = {
    model: MODEL,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content }],
    output_config: { effort, format: { type: 'json_schema', schema } },
    ...(MODEL.startsWith('claude-haiku') ? {} : { fallbacks: 'default' }),
  };
  const response = (await client.messages.create(params as unknown as Anthropic.MessageCreateParamsNonStreaming, {
    headers: MODEL.startsWith('claude-haiku') ? {} : { 'anthropic-beta': 'server-side-fallback-2026-07-01' },
  })) as Anthropic.Message;
  if ((response.stop_reason as string) === 'refusal') return null;
  if (response.stop_reason === 'max_tokens') throw new Error('Answer was cut off');
  return response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
};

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

  try {
    const result = await answerQuestion(library, call, {
      question,
      lang: body.lang === 'ar' ? 'ar' : 'en',
      verseKey: /^\d{1,3}:\d{1,3}$/.test(verseKey) ? verseKey : undefined,
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('Ask failed:', error);
    return res.status(500).json({ error: 'Failed to get an answer. Please try again.' });
  }
}
