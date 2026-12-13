export const config = { runtime: 'edge' };

import { clientIp, json, rateLimit, str } from './_guard';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const limited = rateLimit(`deep-dive:${clientIp(req)}`, 30, 10 * 60_000);
  if (!limited.ok) return json({ error: 'Too many requests. Please wait a moment.' }, 429, { ...CORS, 'Retry-After': String(limited.retryAfterSec) });

  const body = await req.json().catch(() => null);
  const symbol = str(body?.symbol, 40);
  const name = str(body?.name, 120);
  const category = str(body?.category, 80);
  const description = str(body?.description, 2000);
  if (symbol === null || name === null || category === null || description === null) {
    return json({ error: 'Invalid request' }, 400, CORS);
  }

  const anthropicResp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY!,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-opus-4-6',
      max_tokens: 600,
      stream: true,
      messages: [{
        role: 'user',
        content: `Give a concise deep dive on ${name} (${symbol}), a ${category} cryptocurrency.

Context: ${description}

Cover in 4 short paragraphs (3-4 sentences each):
1. What problem it solves
2. How it works technically
3. Key strengths and real-world use
4. Main risks or criticisms

No headers. Plain prose. Be sharp and educational — assume a crypto beginner.`,
      }],
    }),
  });

  if (!anthropicResp.ok) {
    // Don't forward the provider's error body to the browser.
    return json({ error: 'The AI service is unavailable right now.' }, anthropicResp.status === 429 ? 429 : 502, CORS);
  }

  return new Response(anthropicResp.body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      ...CORS,
    },
  });
}
