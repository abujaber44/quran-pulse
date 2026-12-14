import type { VercelRequest, VercelResponse } from '@vercel/node';

// Installed apps send every memorized ayah with a quiz request, so this is generous.
// Each handler cuts what it actually passes on.
const MAX_BODY_CHARS = 1_000_000;

// Per server instance, so this slows abuse down but does not stop it
const counts = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(key: string, limit: number): boolean {
  const now = Date.now();
  const entry = counts.get(key);
  if (!entry || now > entry.resetAt) {
    if (counts.size > 5000) counts.clear();
    counts.set(key, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count++;
  return entry.count > limit;
}

/** Method, rate and size checks. Returns false once it has answered the request. */
export function guard(
  req: VercelRequest,
  res: VercelResponse,
  name: string,
  limitPerMinute: number,
): boolean {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return false;
  }
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0] ?? 'unknown';
  if (isRateLimited(`${name}:${ip}`, limitPerMinute)) {
    res.status(429).json({ error: 'Too many requests. Please try again later.' });
    return false;
  }
  if (!req.body || typeof req.body !== 'object' || JSON.stringify(req.body).length > MAX_BODY_CHARS) {
    res.status(400).json({ error: 'Invalid request' });
    return false;
  }
  return true;
}

/** Any client value as a bounded string. */
export const text = (value: unknown, max: number): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, max) : '';

export const textList = (value: unknown, items: number, max: number): string[] =>
  Array.isArray(value) ? value.slice(0, items).map((v) => text(v, max)).filter(Boolean) : [];

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** The last few turns, with anything that is not a plain chat message removed. */
export const chatHistory = (value: unknown): ChatMessage[] =>
  (Array.isArray(value) ? value : [])
    .filter(
      (m): m is ChatMessage =>
        !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length > 0,
    )
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
