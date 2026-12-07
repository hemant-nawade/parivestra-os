import { supabase } from './supabase';
import type { Contacts } from './scoutParse';

export type LeadStatus = 'New' | 'Reviewed' | 'Contacted' | 'Won' | 'Lost';

export interface ScoutLead {
  id: string;
  post_url: string;
  site: 'linkedin' | 'indiamart' | 'tradeindia' | 'web';
  page_type: string;
  author_name: string;
  author_url: string;
  post_text: string;
  keywords: string[];
  intent: 'High' | 'Normal';
  intent_words: string[];
  lead_types: string[];
  vertical: string;
  campaign_models: string[];
  geo: string;
  contacts: Partial<Contacts>;
  compliance_flag: boolean;
  compliance_terms: string[];
  post_date: string | null;
  post_date_source: string;
  source: string;
  info_state: 'observed' | 'inferred' | 'verified';
  tag: string;
  status: LeadStatus;
  notes: string;
  owner_actor_id: string | null;
  added_by: string | null;
  party_id: string | null;
  task_id: string | null;
  captured_at: string;
}

export interface Keyword { id: string; keyword: string; active: boolean }

/** Daily capture limits per person, from the Parivestra Playwright Scouting Session Guide. */
export const DAILY_LIMITS: Record<ScoutLead['site'], number> = { linkedin: 60, indiamart: 80, tradeindia: 80, web: 150 };

const unwrap = <T,>({ data, error }: { data: T | null; error: unknown }) => {
  if (error) throw error;
  return data as T;
};

export const fetchLeads = async () =>
  unwrap(await supabase.from('scout_leads').select('*').order('captured_at', { ascending: false }).limit(500)) as ScoutLead[];

export const fetchKeywords = async () =>
  unwrap(await supabase.from('scout_keywords').select('id, keyword, active').order('keyword')) as Keyword[];

export async function addLead(row: Partial<ScoutLead>, userId: string) {
  const { error } = await supabase.from('scout_leads').insert({ ...row, added_by: userId });
  if (error && (error as { code?: string }).code === '23505') {
    const { data } = await supabase.from('scout_leads').select('status, added_by, captured_at').eq('post_url', row.post_url!).maybeSingle();
    throw new Error(`Already saved${data ? ` on ${data.captured_at.slice(0, 10)} · status: ${data.status}` : ''}. Duplicates are blocked.`);
  }
  if (error) throw error;
}

export const updateLead = async (id: string, patch: Partial<Pick<ScoutLead, 'status' | 'notes' | 'owner_actor_id' | 'info_state'>>) =>
  unwrap(await supabase.from('scout_leads').update(patch).eq('id', id).select('id'));

export const convertLead = async (id: string, company: string, kind: string) =>
  unwrap(await supabase.rpc('scout_convert_lead', { p_lead: id, p_company: company, p_kind: kind })) as string;

export const addKeyword = async (keyword: string) =>
  unwrap(await supabase.from('scout_keywords').insert({ keyword: keyword.trim() }).select('id'));

export const toggleKeyword = async (k: Keyword) =>
  unwrap(await supabase.from('scout_keywords').update({ active: !k.active }).eq('id', k.id).select('id'));
