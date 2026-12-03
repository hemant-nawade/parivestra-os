-- ============================================================================
-- Parivestra OS — Core (always on)
-- Login/users, teams, roles, actors (people + agents), parties, deals,
-- tasks, agents, agent runs, events, audit, tool switches.
--
-- Every tool (Pulse, Scouting, DSP, Brain, Agents, PATE link) depends ONLY on
-- this file. Tools add their own tables keyed by these IDs (PRD section 07).
--
-- Run order:  0001_core.sql → 0002_brain_feedback.sql → 0003_core_bridge.sql
-- Safe to re-run.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type role_name as enum ('member', 'lead', 'finance', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type actor_kind as enum ('person', 'agent');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Teams & people
-- ---------------------------------------------------------------------------
create table if not exists teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  created_at  timestamptz not null default now()
);

-- One row per login. id = auth.users.id
create table if not exists profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '',
  email       text,
  role        role_name not null default 'member',
  team_id     uuid references teams (id) on delete set null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Actors: anyone who does work — a person or an agent.
-- For a person, actors.id = profiles.id = auth.uid()  (Brain RLS relies on it).
-- Demo/offline people may exist without a profile (profile_id null).
-- ---------------------------------------------------------------------------
create table if not exists actors (
  id            uuid primary key default gen_random_uuid(),
  kind          actor_kind not null,
  display_name  text not null,
  created_at    timestamptz not null default now()
);
alter table actors add column if not exists profile_id uuid unique references profiles (id) on delete set null;
alter table actors add column if not exists team_id uuid references teams (id) on delete set null;
alter table actors add column if not exists is_active boolean not null default true;

-- ---------------------------------------------------------------------------
-- Tool switches (each tool works alone or together — PRD section 07)
-- ---------------------------------------------------------------------------
create table if not exists tools (
  key          text primary key,
  name         text not null,
  owner_name   text,
  description  text,
  enabled      boolean not null default true,
  sort_order   int not null default 100
);

insert into tools (key, name, owner_name, description, sort_order) values
  ('brain',     'Company Brain + Feedback loop', 'Arya',     'Memory, insights, expected vs actual for people and agents', 10),
  ('pulse',     'Pulse · Revenue',               'Sneha',    'Targets, revenue ledger, proof, DRR board', 20),
  ('eod',       'EOD + SLM',                     'Shravani', 'End-of-day input standardised by a small language model', 30),
  ('agents',    'Agents, humans & workflows',    'Ramsha',   'Add agents and humans, build agent + human workflows', 40),
  ('scouting',  'Omnichannel scouting',          'Nihal',    'Leads from every channel, scouting agents, day/night shifts', 50),
  ('dsp',       'DSP · Media & opportunity map', 'Anuradha', 'Media mapping and opportunity mapping across industries', 60),
  ('pate',      'PATE link',                     'Core',     'Connect deals to PATE Portal client codes', 70)
on conflict (key) do nothing;

create or replace function tool_enabled(p_key text) returns boolean
language sql stable as $$
  select coalesce((select enabled from tools where key = p_key), false)
$$;

-- ---------------------------------------------------------------------------
-- Parties and deals (PRD section 04: parties + deals, not supply/demand columns)
-- A party is a client where it is the brand, a vendor where it is the partner.
-- ---------------------------------------------------------------------------
create table if not exists parties (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  tags        text[] not null default '{}',   -- brand | marketplace | coupon | affiliate_network | agency | individual | survey_app
  aliases     text[] not null default '{}',   -- FK -> Flipkart
  industry    text,
  created_at  timestamptz not null default now()
);

create table if not exists deals (
  id              uuid primary key default gen_random_uuid(),
  brand_id        uuid not null references parties (id) on delete restrict,   -- demand, who pays
  partner_id      uuid not null references parties (id) on delete restrict,   -- supply, who delivers
  via_id          uuid references parties (id) on delete set null,            -- optional network
  campaign_type   text,                                                       -- coupons | cps | survey | cpm ...
  payout_model    text not null default 'CPS' check (payout_model in ('CPS', 'CPA', 'CPL', 'fixed', 'other')),
  owner_actor_id  uuid references actors (id) on delete set null,
  status          text not null default 'live' check (status in ('prospect', 'live', 'paused', 'ended')),
  track           text not null default 'core' check (track in ('core', 'games', 'media')),
  client_code     text,                                                       -- PATE Portal link (CL-0001)
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint deals_brand_not_partner check (brand_id <> partner_id)
);
create unique index if not exists deals_pair_uniq
  on deals (brand_id, partner_id, coalesce(campaign_type, ''));
create index if not exists deals_owner_idx on deals (owner_actor_id);
create index if not exists deals_track_idx on deals (track, status);

-- ---------------------------------------------------------------------------
-- Agents (job card + autonomy + kill switch). agents.id = actors.id
-- ---------------------------------------------------------------------------
create table if not exists agents (
  id              uuid primary key references actors (id) on delete cascade,
  code            text not null unique,                 -- AG-GAP-01
  job             text not null,
  owner_actor_id  uuid references actors (id) on delete set null,
  autonomy        text not null default 'L0' check (autonomy in ('L0', 'L1', 'L2', 'L3')),
  killed          boolean not null default false,
  job_card        jsonb not null default '{}'::jsonb,   -- scopes, metric it must move, budget
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Shared task board (people + agents)
-- ---------------------------------------------------------------------------
create table if not exists tasks (
  id                   uuid primary key default gen_random_uuid(),
  title                text not null,
  detail               text,
  module               text,                            -- pulse | scouting | dsp | brain | agents | pate
  status               text not null default 'open'
                       check (status in ('open', 'in_progress', 'blocked', 'done', 'cancelled')),
  priority             int not null default 3 check (priority between 1 and 5),
  assignee_actor_id    uuid references actors (id) on delete set null,
  created_by_actor_id  uuid references actors (id) on delete set null,
  deal_id              uuid references deals (id) on delete set null,
  -- R3 metric-backed work
  target_metric        text,
  baseline             numeric,
  expected             numeric,
  actual               numeric,
  due_on               date,
  done_at              timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists tasks_board_idx on tasks (status, priority, created_at);
create index if not exists tasks_assignee_idx on tasks (assignee_actor_id);

create table if not exists agent_runs (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references agents (id) on delete cascade,
  task_id      uuid references tasks (id) on delete set null,
  status       text not null default 'queued'
               check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  summary      text,
  cost_inr     numeric(10, 2) not null default 0,
  started_at   timestamptz,
  finished_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists agent_runs_agent_idx on agent_runs (agent_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Events (tools talk through events, not calls) + audit
-- ---------------------------------------------------------------------------
create table if not exists events (
  id             bigserial primary key,
  type           text not null,                         -- lead.won, revenue.confirmed, deal.turned_red ...
  source_module  text not null,
  payload        jsonb not null default '{}'::jsonb,
  actor_id       uuid references actors (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists events_type_idx on events (type, created_at desc);

create table if not exists audit_log (
  id          bigserial primary key,
  actor_id    uuid references actors (id) on delete set null,
  action      text not null,
  entity      text,
  entity_id   text,
  detail      jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select role::text from profiles where id = auth.uid() and is_active), 'member')
$$;

create or replace function is_lead_or_admin() returns boolean
language sql stable as $$ select my_role() in ('lead', 'admin') $$;

create or replace function is_admin() returns boolean
language sql stable as $$ select my_role() = 'admin' $$;

create or replace function set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

drop trigger if exists deals_updated_at on deals;
create trigger deals_updated_at before update on deals
  for each row execute function set_updated_at();

drop trigger if exists tasks_updated_at on tasks;
create trigger tasks_updated_at before update on tasks
  for each row execute function set_updated_at();

-- New login -> profile + person actor with the SAME id. First user = admin.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1));
  v_role role_name := case when exists (select 1 from profiles) then 'member' else 'admin' end;
begin
  insert into profiles (id, full_name, email, role)
  values (new.id, v_name, new.email, v_role)
  on conflict (id) do nothing;

  insert into actors (id, kind, display_name, profile_id)
  values (new.id, 'person', v_name, new.id)
  on conflict (id) do update set profile_id = excluded.profile_id;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Only an admin may change someone's role or deactivate them.
create or replace function protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active)
     and auth.uid() is not null and not is_admin() then
    raise exception 'only an admin can change role or active status';
  end if;
  if new.full_name is distinct from old.full_name then
    update actors set display_name = new.full_name where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists profiles_protect on profiles;
create trigger profiles_protect before update on profiles
  for each row execute function protect_profile_fields();

-- Create an agent (actor + agent row) in one call.
create or replace function create_agent(
  p_name text, p_code text, p_job text,
  p_autonomy text default 'L0', p_job_card jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is not null and not is_lead_or_admin() then
    raise exception 'only a lead or admin can create agents';
  end if;
  if p_autonomy = 'L3' and auth.uid() is not null and not is_admin() then
    raise exception 'only an admin can create an L3 agent';
  end if;
  insert into actors (kind, display_name) values ('agent', p_name) returning id into v_id;
  insert into agents (id, code, job, owner_actor_id, autonomy, job_card)
  values (v_id, p_code, p_job, auth.uid(), p_autonomy, coalesce(p_job_card, '{}'::jsonb));
  insert into audit_log (actor_id, action, entity, entity_id, detail)
  values (auth.uid(), 'agent.created', 'agent', v_id::text, jsonb_build_object('code', p_code, 'autonomy', p_autonomy));
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table teams       enable row level security;
alter table profiles    enable row level security;
alter table actors      enable row level security;
alter table tools       enable row level security;
alter table parties     enable row level security;
alter table deals       enable row level security;
alter table agents      enable row level security;
alter table tasks       enable row level security;
alter table agent_runs  enable row level security;
alter table events      enable row level security;
alter table audit_log   enable row level security;

-- Signed-in users can read the shared core.
do $$
declare t text;
begin
  foreach t in array array['teams','profiles','actors','tools','parties','deals','agents','tasks','agent_runs','events'] loop
    execute format(
      'drop policy if exists %1$I_read on %1$I;
       create policy %1$I_read on %1$I for select to authenticated using (true);', t);
  end loop;
end $$;

drop policy if exists audit_log_read on audit_log;
create policy audit_log_read on audit_log for select to authenticated using (is_admin());

-- teams / tools: admin
drop policy if exists teams_write on teams;
create policy teams_write on teams for all to authenticated using (is_admin()) with check (is_admin());
drop policy if exists tools_write on tools;
create policy tools_write on tools for all to authenticated using (is_admin()) with check (is_admin());

-- profiles: yourself (name) or admin (anything; role guarded by trigger)
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid() or is_admin()) with check (id = auth.uid() or is_admin());

-- actors: lead/admin manage (people actors are created by the signup trigger)
drop policy if exists actors_write on actors;
create policy actors_write on actors for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());

-- parties: any signed-in user can add; lead/admin edit/delete
drop policy if exists parties_insert on parties;
create policy parties_insert on parties for insert to authenticated with check (true);
drop policy if exists parties_update on parties;
create policy parties_update on parties for update to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());
drop policy if exists parties_delete on parties;
create policy parties_delete on parties for delete to authenticated using (is_admin());

-- deals: lead/admin create; owner or lead/admin edit; admin delete
drop policy if exists deals_insert on deals;
create policy deals_insert on deals for insert to authenticated with check (is_lead_or_admin());
drop policy if exists deals_update on deals;
create policy deals_update on deals for update to authenticated
  using (owner_actor_id = auth.uid() or is_lead_or_admin())
  with check (owner_actor_id = auth.uid() or is_lead_or_admin());
drop policy if exists deals_delete on deals;
create policy deals_delete on deals for delete to authenticated using (is_admin());

-- agents: lead/admin (create through create_agent())
drop policy if exists agents_write on agents;
create policy agents_write on agents for update to authenticated
  using (is_lead_or_admin() or owner_actor_id = auth.uid())
  with check (is_lead_or_admin() or owner_actor_id = auth.uid());

-- tasks: anyone posts; assignee / creator / lead / admin update
drop policy if exists tasks_insert on tasks;
create policy tasks_insert on tasks for insert to authenticated with check (true);
drop policy if exists tasks_update on tasks;
create policy tasks_update on tasks for update to authenticated
  using (assignee_actor_id = auth.uid() or created_by_actor_id = auth.uid() or is_lead_or_admin())
  with check (assignee_actor_id = auth.uid() or created_by_actor_id = auth.uid() or is_lead_or_admin());

-- agent_runs: written by the agent worker (service role) or lead/admin
drop policy if exists agent_runs_write on agent_runs;
create policy agent_runs_write on agent_runs for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());

-- events: anyone signed in may announce
drop policy if exists events_insert on events;
create policy events_insert on events for insert to authenticated with check (true);

grant execute on function create_agent(text, text, text, text, jsonb) to authenticated;
grant execute on function tool_enabled(text) to authenticated;
