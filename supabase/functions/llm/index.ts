// Supabase Edge Function: llm
// Proxies chat requests to the Unsloth server (OpenAI-compatible API) so the
// key stays server-side. Only signed-in users can call it.
//
// Secrets (Dashboard → Edge Functions → Secrets, or `supabase secrets set`):
//   UNSLOTH_BASE_URL   e.g. https://<public-tunnel>/v1   (must be reachable from the internet)
//   UNSLOTH_API_KEY
//   UNSLOTH_MODEL      e.g. gemma-4-E2B-it-GGUF
//
// Deploy:  supabase functions deploy llm

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  // Signed-in users only.
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: user } = await supabase.auth.getUser();
  if (!user?.user) return json({ error: 'Not signed in' }, 401);

  const baseUrl = Deno.env.get('UNSLOTH_BASE_URL');
  const apiKey = Deno.env.get('UNSLOTH_API_KEY') ?? '';
  const model = Deno.env.get('UNSLOTH_MODEL') ?? 'gemma-4-E2B-it-GGUF';
  if (!baseUrl) return json({ error: 'UNSLOTH_BASE_URL is not set' }, 500);

  let body: { messages?: unknown[]; json?: boolean; temperature?: number; max_tokens?: number };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) return json({ error: 'messages[] required' }, 400);

  const messages = body.json
    ? [{ role: 'system', content: 'Reply with valid JSON only. No prose, no code fences.' }, ...body.messages]
    : body.messages;

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify({
      model,
      messages,
      temperature: Math.min(Math.max(body.temperature ?? 0.2, 0), 1),
      max_tokens: Math.min(body.max_tokens ?? 800, 2000),
    }),
  });

  if (!res.ok) return json({ error: `Model server error ${res.status}`, detail: (await res.text()).slice(0, 500) }, 502);
  const data = await res.json();
  return json({ content: data?.choices?.[0]?.message?.content ?? '', model });
});
