-- ============================================================================
-- Parivestra OS — DSP: separate flow for Media mapping + Opportunity mapping
-- Owner: Anuradha  (UI from Parivestra-DSP-Frontend, made persistent here)
-- Run after 0001 → 0005. Safe to re-run.
--
--   dsp_campaigns      spend / conversions / revenue per campaign → ROAS
--   dsp_media_map      which media fits which industry (human approves AI ideas)
--   dsp_opportunities  opportunities in related industries → task on the board
--   v_dsp_industry_gaps  brands in an industry we already sell to, with no deal yet
-- ============================================================================

create table if not exists dsp_campaigns (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  brand_id        uuid references parties (id) on delete set null,
  deal_id         uuid references deals (id) on delete set null,
  platform        text not null default 'meta' check (platform in ('meta', 'google', 'linkedin', 'youtube', 'affiliate', 'other')),
  status          text not null default 'active' check (status in ('planned', 'active', 'paused', 'ended')),
  spend           numeric(14, 2) not null default 0 check (spend >= 0),
  conversions     int not null default 0 check (conversions >= 0),
  revenue         numeric(14, 2) not null default 0 check (revenue >= 0),
  expected_roas   numeric(8, 2) check (expected_roas >= 0),
  roas            numeric(8, 2) generated always as (case when spend > 0 then round(revenue / spend, 2) end) stored,
  period_start    date,
  period_end      date,
  created_by      uuid references actors (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists dsp_campaigns_brand_idx on dsp_campaigns (brand_id);

create table if not exists dsp_media_map (
  id           uuid primary key default gen_random_uuid(),
  industry     text not null,
  channels     text[] not null default '{}',
  reason       text,
  status       text not null default 'suggested' check (status in ('suggested', 'approved', 'rejected')),
  source       text not null default 'human' check (source in ('human', 'ai')),
  created_by   uuid references actors (id) on delete set null,
  decided_by   uuid references actors (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists dsp_media_map_industry_idx on dsp_media_map (lower(industry));

create table if not exists dsp_opportunities (
  id                uuid primary key default gen_random_uuid(),
  industry          text not null,
  party_id          uuid references parties (id) on delete set null,   -- a specific brand, if known
  opportunity_type  text not null,                                       -- campaign | brand partnership | lead gen | media buy
  reason            text,
  priority          text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  status            text not null default 'new' check (status in ('new', 'review', 'approved', 'converted', 'dropped')),
  estimated_value   numeric(14, 2) check (estimated_value >= 0),
  owner_actor_id    uuid references actors (id) on delete set null,
  task_id           uuid references tasks (id) on delete set null,       -- set when converted
  source            text not null default 'human' check (source in ('human', 'ai', 'gap')),
  created_by        uuid references actors (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists dsp_opportunities_status_idx on dsp_opportunities (status, priority);

drop trigger if exists dsp_campaigns_updated_at on dsp_campaigns;
create trigger dsp_campaigns_updated_at before update on dsp_campaigns
  for each row execute function set_updated_at();
drop trigger if exists dsp_opportunities_updated_at on dsp_opportunities;
create trigger dsp_opportunities_updated_at before update on dsp_opportunities
  for each row execute function set_updated_at();

-- Opportunity mapping in related industries: for every industry where we
-- already have a live deal, list the brands in that industry with no deal.
create or replace view v_dsp_industry_gaps
with (security_invoker = true) as
with brand_parties as (
  select p.id, p.name, p.industry
  from parties p
  where p.industry is not null and 'brand' = any (p.tags)
),
dealt as (
  select distinct d.brand_id from deals d where d.status in ('live', 'prospect')
)
select
  bp.industry,
  count(*)                                                as brands_total,
  count(*) filter (where dl.brand_id is not null)         as brands_with_deal,
  count(*) filter (where dl.brand_id is null)             as brands_without_deal,
  coalesce(array_agg(bp.name order by bp.name) filter (where dl.brand_id is null), '{}') as open_brands,
  coalesce(array_agg(bp.id) filter (where dl.brand_id is null), '{}')                    as open_brand_ids
from brand_parties bp
left join dealt dl on dl.brand_id = bp.id
group by bp.industry
having count(*) filter (where dl.brand_id is not null) > 0;

-- Convert an approved opportunity into work: a task on the shared board.
create or replace function dsp_convert_opportunity(p_id uuid, p_assignee uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare o dsp_opportunities; v_task uuid; v_brand text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into o from dsp_opportunities where id = p_id for update;
  if o.id is null then raise exception 'opportunity not found'; end if;
  if o.status = 'converted' then return o.task_id; end if;
  if o.status not in ('approved', 'review', 'new') then raise exception 'opportunity is %', o.status; end if;
  if not (is_lead_or_admin() or o.owner_actor_id = auth.uid() or o.created_by = auth.uid()) then
    raise exception 'only the owner, creator, a lead or an admin can convert this';
  end if;
  select name into v_brand from parties where id = o.party_id;
  insert into tasks (title, detail, module, status, priority, assignee_actor_id, created_by_actor_id,
                     target_metric, expected)
  values (
    'Pitch ' || coalesce(v_brand, o.industry) || ' · ' || o.opportunity_type,
    coalesce(o.reason, '') || ' (from DSP opportunity map)',
    'dsp', 'open', case o.priority when 'high' then 1 when 'medium' then 2 else 3 end,
    coalesce(p_assignee, o.owner_actor_id, auth.uid()), auth.uid(),
    'deal_won', o.estimated_value
  ) returning id into v_task;
  update dsp_opportunities set status = 'converted', task_id = v_task where id = o.id;
  insert into events (type, source_module, payload, actor_id)
  values ('opportunity.converted', 'dsp', jsonb_build_object('opportunity_id', o.id, 'task_id', v_task), auth.uid());
  return v_task;
end $$;

-- RLS: everyone signed in reads; anyone adds; creator / lead / admin edits.
alter table dsp_campaigns enable row level security;
alter table dsp_media_map enable row level security;
alter table dsp_opportunities enable row level security;

do $$
declare t text;
begin
  foreach t in array array['dsp_campaigns','dsp_media_map','dsp_opportunities'] loop
    execute format('drop policy if exists %1$I_read on %1$I;
      create policy %1$I_read on %1$I for select to authenticated using (true);', t);
    execute format('drop policy if exists %1$I_insert on %1$I;
      create policy %1$I_insert on %1$I for insert to authenticated with check (created_by = auth.uid());', t);
    execute format('drop policy if exists %1$I_update on %1$I;
      create policy %1$I_update on %1$I for update to authenticated
        using (created_by = auth.uid() or is_lead_or_admin())
        with check (created_by = auth.uid() or is_lead_or_admin());', t);
    execute format('drop policy if exists %1$I_delete on %1$I;
      create policy %1$I_delete on %1$I for delete to authenticated using (is_lead_or_admin());', t);
  end loop;
end $$;

-- Only a lead/admin approves media fits (AI suggestions stay 'suggested' until then).
create or replace function dsp_guard_media_decision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and auth.uid() is not null and not is_lead_or_admin() then
    raise exception 'only a lead or admin can approve or reject a media fit';
  end if;
  if new.status is distinct from old.status then new.decided_by := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists dsp_media_map_decision on dsp_media_map;
create trigger dsp_media_map_decision before update on dsp_media_map
  for each row execute function dsp_guard_media_decision();

grant execute on function dsp_convert_opportunity(uuid, uuid) to authenticated;
