const AI_API_BASE = process.env.EXPO_PUBLIC_AI_API_URL ?? 'http://localhost:3000';

export type AiFeature =
  | 'ask'
  | 'ask-ayah'
  | 'miracle'
  | 'search'
  | 'quiz'
  | 'daily-ayah'
  | 'share-note'
  | 'athkar'
  | 'hadith';

/** Sends one AI answer to the developer. Only ever called when the user asks to. */
export async function reportAiContent(params: {
  feature: AiFeature;
  content: string;
  reason: 'inaccurate' | 'offensive';
  lang: string;
}): Promise<void> {
  const response = await fetch(`${AI_API_BASE}/api/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, content: params.content.slice(0, 4000) }),
  });
  if (!response.ok) throw new Error(`Report failed: ${response.status}`);
}
