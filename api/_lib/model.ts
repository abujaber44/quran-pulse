import Anthropic from '@anthropic-ai/sdk';
import type { ModelCall } from './answer.js';

const client = new Anthropic();

/** The model that writes answers from the books. */
// Sonnet costs half of Opus. Every quote is still checked against the books, so the model
// writes the answer but cannot make a claim the books do not back. Set ASK_MODEL to change it.
export const ANSWER_MODEL = process.env.ASK_MODEL ?? 'claude-sonnet-5-5';

/** A call that must reply with the given JSON shape. */
export const modelCall = (model: string): ModelCall => async ({ system, content, schema, effort }) => {
  // Haiku 4.5 rejects effort and has no server-side fallback
  const small = model.startsWith('claude-haiku');
  // output_config and fallbacks are newer than the pinned SDK's types; the API takes them as sent
  const params = {
    model,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content }],
    output_config: { ...(small ? {} : { effort }), format: { type: 'json_schema', schema } },
    ...(small ? {} : { fallbacks: 'default' }),
  };
  const response = (await client.messages.create(params as unknown as Anthropic.MessageCreateParamsNonStreaming, {
    headers: small ? {} : { 'anthropic-beta': 'server-side-fallback-2026-07-01' },
  })) as Anthropic.Message;
  if ((response.stop_reason as string) === 'refusal') return null;
  if (response.stop_reason === 'max_tokens') throw new Error('Answer was cut off');
  return response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
};

// Per server instance: this caps a runaway client, it is not a spending limit.
// Set the real limit on the API key's workspace in the Anthropic Console.
const DAILY_PER_IP = Number(process.env.ASK_DAILY_PER_IP ?? 30);
const DAILY_TOTAL = Number(process.env.ASK_DAILY_TOTAL ?? 500);
let day = '';
let total = 0;
const perIp = new Map<string, number>();

export function overDailyLimit(ip: string): boolean {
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
