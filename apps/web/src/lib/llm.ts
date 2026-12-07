import { supabase } from './supabase';

/** AI is OFF until the Unsloth worker / llm Edge Function is connected. Set VITE_AI_ENABLED=true to turn it on. */
export const AI_ENABLED = import.meta.env.VITE_AI_ENABLED === 'true';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * The ONE way any module talks to the model (Unsloth, gemma-4-E2B).
 * The key never reaches the browser: this calls the `llm` Edge Function,
 * which holds UNSLOTH_API_KEY / UNSLOTH_BASE_URL / UNSLOTH_MODEL as secrets.
 *
 *   const text = await callLLM([{ role: 'user', content: 'Standardise: ...' }], { json: true });
 */
export async function callLLM(
  messages: ChatMessage[],
  opts: { json?: boolean; temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const { data, error } = await supabase.functions.invoke('llm', {
    body: { messages, json: opts.json ?? false, temperature: opts.temperature ?? 0.2, max_tokens: opts.maxTokens ?? 800 },
  });
  if (error) throw error;
  return (data as { content: string }).content;
}

/** callLLM + JSON.parse with one retry, for structured output (EOD, scoring). */
export async function callLLMJson<T>(messages: ChatMessage[]): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callLLM(messages, { json: true });
    const match = raw.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (match) {
      try {
        return JSON.parse(match[0]) as T;
      } catch {
        /* retry */
      }
    }
  }
  throw new Error('Model did not return valid JSON');
}
