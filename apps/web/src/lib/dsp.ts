import { supabase } from './supabase';
import { callLLMJson } from './llm';

export interface Campaign {
  id: string;
  name: string;
  brand_id: string | null;
  deal_id: string | null;
  platform: 'meta' | 'google' | 'linkedin' | 'youtube' | 'affiliate' | 'other';
  status: 'planned' | 'active' | 'paused' | 'ended';
  spend: number;
  conversions: number;
  revenue: number;
  expected_roas: number | null;
  roas: number | null;
  period_start: string | null;
  created_by: string | null;
}

export interface MediaFit {
  id: string;
  industry: string;
  channels: string[];
  reason: string | null;
  status: 'suggested' | 'approved' | 'rejected';
  source: 'human' | 'ai';
  created_at: string;
}

export interface Opportunity {
  id: string;
  industry: string;
  party_id: string | null;
  opportunity_type: string;
  reason: string | null;
  priority: 'high' | 'medium' | 'low';
  status: 'new' | 'review' | 'approved' | 'converted' | 'dropped';
  estimated_value: number | null;
  owner_actor_id: string | null;
  task_id: string | null;
  source: 'human' | 'ai' | 'gap';
  created_by: string | null;
}

export interface IndustryGap {
  industry: string;
  brands_total: number;
  brands_with_deal: number;
  brands_without_deal: number;
  open_brands: string[];
  open_brand_ids: string[];
}

function check<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return (res.data ?? ([] as unknown)) as T;
}

async function uid(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Not signed in');
  return id;
}

// ---------------------------------------------------------------- campaigns
export const fetchCampaigns = async () =>
  check<Campaign[]>(await supabase.from('dsp_campaigns').select('*').order('created_at', { ascending: false }));

export async function createCampaign(input: Omit<Campaign, 'id' | 'roas' | 'created_by'>) {
  const me = await uid();
  const { data, error } = await supabase.from('dsp_campaigns').insert({ ...input, created_by: me }).select('id').single();
  if (error) throw error;
  const id = (data as { id: string }).id;
  // Feedback loop: what ROAS did we plan for?
  if (input.expected_roas != null) {
    const { error: e } = await supabase.rpc('record_expectation', {
      p_subject_type: 'campaign', p_subject_id: id, p_actor_id: me, p_metric: 'roas',
      p_metric_kind: 'numeric', p_expected_value: input.expected_roas, p_confidence: 0.6,
      p_basis: 'planned ROAS when the campaign was created',
    });
    if (e) throw e;
  }
}

export async function updateCampaignNumbers(c: Campaign, patch: { spend: number; conversions: number; revenue: number; status: Campaign['status'] }) {
  const me = await uid();
  const { error } = await supabase.from('dsp_campaigns').update(patch).eq('id', c.id);
  if (error) throw error;
  // When a campaign ends, the actual ROAS closes the loop.
  if (patch.status === 'ended' && c.expected_roas != null && patch.spend > 0) {
    const { error: e } = await supabase.rpc('record_outcome', {
      p_subject_type: 'campaign', p_subject_id: c.id, p_metric: 'roas',
      p_actual_value: Math.round((patch.revenue / patch.spend) * 100) / 100, p_proof_url: null, p_recorded_by: me,
    });
    if (e) throw e;
  }
}

// ---------------------------------------------------------------- media map
export const fetchMediaMap = async () =>
  check<MediaFit[]>(await supabase.from('dsp_media_map').select('*').order('industry'));

export async function addMediaFit(industry: string, channels: string[], reason: string, source: 'human' | 'ai' = 'human') {
  const me = await uid();
  const { error } = await supabase.from('dsp_media_map').insert({ industry, channels, reason: reason || null, source, created_by: me });
  if (error) throw error;
}

export async function decideMediaFit(id: string, status: 'approved' | 'rejected') {
  const { error } = await supabase.from('dsp_media_map').update({ status }).eq('id', id);
  if (error) throw error;
}

/**
 * Agent: suggest media for an industry using the Unsloth model (via callLLM).
 * The result is saved as status 'suggested' — a lead approves it before it counts.
 */
export async function suggestMediaWithAI(industry: string): Promise<{ channels: string[]; reason: string }> {
  const out = await callLLMJson<{ channels?: unknown; reason?: unknown }>([
    {
      role: 'system',
      content:
        'You are a media planner at an Indian performance-marketing company. ' +
        'Given an industry, return JSON {"channels": [3 to 5 media channels], "reason": "one sentence"}. ' +
        'Use channels like Instagram, Meta Ads, Google Search, YouTube, LinkedIn, Coupon partners, Cashback apps, Influencers, Affiliate networks. ' +
        'Do not invent statistics.',
    },
    { role: 'user', content: `Industry: ${industry}` },
  ]);
  const channels = Array.isArray(out.channels) ? out.channels.map(String).filter(Boolean).slice(0, 6) : [];
  if (!channels.length) throw new Error('The model did not return any channels');
  const reason = typeof out.reason === 'string' ? out.reason.slice(0, 300) : '';
  await addMediaFit(industry, channels, reason, 'ai');
  return { channels, reason };
}

// ---------------------------------------------------------------- opportunities
export const fetchOpportunities = async () =>
  check<Opportunity[]>(await supabase.from('dsp_opportunities').select('*').order('created_at', { ascending: false }));

export const fetchIndustryGaps = async () =>
  check<IndustryGap[]>(await supabase.from('v_dsp_industry_gaps').select('*').order('brands_without_deal', { ascending: false }));

export async function addOpportunity(input: {
  industry: string; party_id: string | null; opportunity_type: string; reason: string;
  priority: Opportunity['priority']; estimated_value: number | null; source?: Opportunity['source'];
}) {
  const me = await uid();
  const { error } = await supabase.from('dsp_opportunities').insert({
    ...input, reason: input.reason || null, source: input.source ?? 'human', owner_actor_id: me, created_by: me,
  });
  if (error) throw error;
}

export async function setOpportunityStatus(id: string, status: Opportunity['status']) {
  const { error } = await supabase.from('dsp_opportunities').update({ status }).eq('id', id);
  if (error) throw error;
}

export async function convertOpportunity(id: string) {
  const { error } = await supabase.rpc('dsp_convert_opportunity', { p_id: id });
  if (error) throw error;
}
