import { supabase } from './supabase';
import type { EntityCard, EntityFact, Insight, InsightEvidence } from './types';

export async function fetchInsights(day?: string): Promise<Insight[]> {
  let q = supabase.from('insights').select('*').order('found_on', { ascending: false });
  if (day) q = q.eq('found_on', day);
  const { data, error } = await q.limit(60);
  if (error) throw error;
  return (data ?? []) as Insight[];
}

export async function fetchEvidence(insightIds: string[]): Promise<Record<string, InsightEvidence[]>> {
  if (insightIds.length === 0) return {};
  const { data, error } = await supabase
    .from('insight_evidence')
    .select('*')
    .in('insight_id', insightIds);
  if (error) throw error;
  const grouped: Record<string, InsightEvidence[]> = {};
  for (const row of (data ?? []) as InsightEvidence[]) {
    (grouped[row.insight_id] ??= []).push(row);
  }
  return grouped;
}

export async function fetchEntities(search?: string): Promise<EntityCard[]> {
  let q = supabase.from('entity_cards').select('*').order('name');
  if (search) q = q.ilike('name', `%${search}%`);
  const { data, error } = await q.limit(100);
  if (error) throw error;
  return (data ?? []) as EntityCard[];
}

/** Current facts only — valid_to null means the fact still holds. */
export async function fetchEntityFacts(entityId: string): Promise<EntityFact[]> {
  const { data, error } = await supabase
    .from('entity_facts')
    .select('*')
    .eq('entity_id', entityId)
    .is('valid_to', null)
    .order('label');
  if (error) throw error;
  return (data ?? []) as EntityFact[];
}
