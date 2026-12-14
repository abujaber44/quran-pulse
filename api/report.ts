import type { VercelRequest, VercelResponse } from '@vercel/node';
import { guard, text } from './_lib/guard.js';

/**
 * Receives "report this AI answer" from the app. Set REPORT_WEBHOOK_URL (a
 * Slack, Discord or form-service webhook) to be told about reports; without it
 * they only reach the Vercel logs, which are not kept for long.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!guard(req, res, 'report', 5)) return;

  const { feature, content, reason, lang } = req.body as Record<string, unknown>;
  const report = {
    feature: text(feature, 40),
    reason: text(reason, 500),
    content: text(content, 4000),
    lang: text(lang, 5),
  };
  if (!report.content) return res.status(400).json({ error: 'Nothing to report' });

  console.warn('AI content report:', JSON.stringify(report));

  const webhook = process.env.REPORT_WEBHOOK_URL;
  if (webhook) {
    const message = `AI report (${report.feature}, ${report.lang}): ${report.reason}\n\n${report.content}`.slice(0, 1900);
    try {
      const sent = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // "text" is read by Slack, "content" by Discord
        body: JSON.stringify({ text: message, content: message }),
        signal: AbortSignal.timeout(8000),
      });
      if (!sent.ok) throw new Error(`Webhook responded ${sent.status}`);
    } catch (error) {
      console.error('Report webhook failed:', error);
      return res.status(502).json({ error: 'Could not send the report' });
    }
  }

  return res.status(200).json({ ok: true });
}
