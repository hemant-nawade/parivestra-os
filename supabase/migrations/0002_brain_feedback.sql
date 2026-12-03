-- ============================================================================
-- Parivestra OS — Company Brain + Feedback Loop
-- Owner: Arya
-- Depends on: 0001_core.sql (Hemant) — actors, tasks, agents, agent_runs
--
-- This migration is written to run standalone. Anything the core migration
-- already created is guarded with IF NOT EXISTS, so Hemant's definitions win.
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "vector";

-- ---------------------------------------------------------------------------
-- 0. Minimal stubs so this file runs before/without core. Core overrides these.
-- ---------------------------------------------------------------------------
do $$ begin
  create type actor_kind as enum ('person', 'agent');
exception when duplicate_object then null; end $$;

create table if not exists actors (
  id            uuid primary key default gen_random_uuid(),
  kind          actor_kind not null,
  display_name  text not null,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type subject_type as enum (
    'task', 'agent_run', 'proposal', 'lead', 'campaign',
    'revenue_entry', 'vendor_payment', 'eod_report'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  -- how the expected value is compared against the actual one
  create type metric_kind as enum (
    'numeric',    -- ₹ amount, count, ratio  → relative error
    'ratio',      -- 0..1 probability        → absolute error
    'boolean',    -- won / lost, met / missed
    'categorical' -- stage, owner, bucket    → exact match
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type entity_kind as enum ('brand', 'partner', 'network', 'person', 'campaign');
exception when duplicate_object then null; end $$;

do $$ begin
  create type note_status as enum ('active', 'retired', 'rejected');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. MEMORY — everything recorded once, always with its source
-- ---------------------------------------------------------------------------
create table if not exists brain_docs (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  module       text not null,                 -- pulse | scouting | pitch | dsp | pate
  source_kind  text not null,                 -- eod | proposal | sheet | linkedin | email | agent_run
  source_ref   text,                          -- row id / url / message id in the origin system
  source_url   text,
  body         text not null,
  track        text,                          -- core | games | media  (Sayan's layering ask)
  occurred_at  timestamptz,
  created_by   uuid references actors (id),
  created_at   timestamptz not null default now(),
  -- the same source row must not be ingested twice
  constraint brain_docs_source_uniq unique (module, source_kind, source_ref)
);

create index if not exists brain_docs_module_idx    on brain_docs (module, occurred_at desc);
create index if not exists brain_docs_track_idx     on brain_docs (track) where track is not null;

create table if not exists brain_chunks (
  id          uuid primary key default gen_random_uuid(),
  doc_id      uuid not null references brain_docs (id) on delete cascade,
  seq         int  not null,
  body        text not null,
  embedding   vector(384),                    -- all-MiniLM-L6-v2 via Ollama
  created_at  timestamptz not null default now(),
  unique (doc_id, seq)
);

create index if not exists brain_chunks_doc_idx on brain_chunks (doc_id);
-- ivfflat needs data before it helps; safe to create empty.
create index if not exists brain_chunks_vec_idx
  on brain_chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- ---------------------------------------------------------------------------
-- 3. INTELLIGENCE — a live card for every brand, partner, network and person
-- ---------------------------------------------------------------------------
create table if not exists entity_cards (
  id            uuid primary key default gen_random_uuid(),
  kind          entity_kind not null,
  name          text not null,
  slug          text generated always as (lower(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g'))) stored,
  industry      text,
  track         text,
  owner_id      uuid references actors (id),  -- account owner
  summary       text,
  refreshed_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (kind, name)
);

create index if not exists entity_cards_industry_idx on entity_cards (industry);

-- every fact on a card carries its source; no source, no fact
create table if not exists entity_facts (
  id          uuid primary key default gen_random_uuid(),
  entity_id   uuid not null references entity_cards (id) on delete cascade,
  label       text not null,                  -- 'commission model', 'last offer', 'monthly DRR'
  value       text not null,
  doc_id      uuid references brain_docs (id) on delete set null,
  source_note text,
  valid_from  timestamptz not null default now(),
  valid_to    timestamptz,                    -- null = current
  created_at  timestamptz not null default now(),
  constraint entity_facts_has_source check (doc_id is not null or source_note is not null)
);

create index if not exists entity_facts_entity_idx on entity_facts (entity_id)
  where valid_to is null;

-- ---------------------------------------------------------------------------
-- 4. INSIGHTS — daily patterns, each with evidence and a rupee value
-- ---------------------------------------------------------------------------
create table if not exists insights (
  id            uuid primary key default gen_random_uuid(),
  headline      text not null,
  detail        text,
  category      text not null,                -- risk | gap | opportunity | pattern
  module        text,
  entity_id     uuid references entity_cards (id) on delete set null,
  rupee_value   numeric(14,2),                -- per day, signed: +opportunity / -risk
  confidence    numeric(3,2) check (confidence between 0 and 1),
  found_by      uuid references actors (id),  -- which agent surfaced it
  found_on      date not null default current_date,
  acted_on      boolean not null default false,
  created_at    timestamptz not null default now(),
  -- an insight without evidence is a guess; enforced by the trigger below
  constraint insights_value_needs_confidence
    check (rupee_value is null or confidence is not null)
);

create index if not exists insights_day_idx on insights (found_on desc, category);

create table if not exists insight_evidence (
  insight_id  uuid not null references insights (id) on delete cascade,
  doc_id      uuid references brain_docs (id) on delete cascade,
  ref_label   text not null,                  -- 'Proposal #27', 'DRR history Nov'
  ref_url     text,
  primary key (insight_id, ref_label)
);

-- Source-or-nothing rule: an insight must have at least one evidence row.
create or replace function enforce_insight_evidence() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from insight_evidence e where e.insight_id = new.id) then
    raise exception 'insight % has no evidence — source nahi to claim nahi', new.id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists insights_require_evidence on insights;
create constraint trigger insights_require_evidence
  after insert on insights
  deferrable initially deferred
  for each row execute function enforce_insight_evidence();

-- ---------------------------------------------------------------------------
-- 5. FEEDBACK LOOP — expected vs actual, for humans AND agents
--    This is the part Sayan asked to be inherent, not bolted on.
-- ---------------------------------------------------------------------------

-- 5a. What we thought would happen, recorded when the work starts.
create table if not exists expectations (
  id             uuid primary key default gen_random_uuid(),
  subject_type   subject_type not null,
  subject_id     uuid not null,               -- tasks.id / agent_runs.id / proposals.id ...
  actor_id       uuid not null references actors (id),   -- person or agent responsible
  metric         text not null,               -- 'win_probability', 'revenue', 'days_to_close'
  metric_kind    metric_kind not null default 'numeric',
  expected_value numeric,                     -- numeric | ratio | boolean (0/1)
  expected_label text,                        -- categorical
  confidence     numeric(3,2) check (confidence between 0 and 1),
  basis          text,                        -- why we thought so; free text or note ids
  created_at     timestamptz not null default now(),
  unique (subject_type, subject_id, metric),
  constraint expectations_has_value
    check (expected_value is not null or expected_label is not null)
);

create index if not exists expectations_actor_idx   on expectations (actor_id, created_at desc);
create index if not exists expectations_subject_idx on expectations (subject_type, subject_id);

-- 5b. What actually happened.
create table if not exists outcomes (
  id             uuid primary key default gen_random_uuid(),
  expectation_id uuid not null unique references expectations (id) on delete cascade,
  actual_value   numeric,
  actual_label   text,
  proof_url      text,                        -- BR-11: proof before anything is confirmed
  recorded_by    uuid not null references actors (id),
  recorded_at    timestamptz not null default now(),
  constraint outcomes_has_value
    check (actual_value is not null or actual_label is not null)
);

-- 5c. The score, written by a trigger so it can never drift from the data.
create table if not exists feedback_scores (
  expectation_id uuid primary key references expectations (id) on delete cascade,
  actor_id       uuid not null references actors (id),
  metric         text not null,
  accuracy       numeric(4,3) not null check (accuracy between 0 and 1),
  signed_error   numeric,                     -- actual - expected (null for categorical)
  direction      text check (direction in ('over', 'under', 'exact')),
  scored_at      timestamptz not null default now()
);

create index if not exists feedback_scores_actor_idx on feedback_scores (actor_id, scored_at desc);

create or replace function score_outcome() returns trigger
language plpgsql as $$
declare
  e            expectations%rowtype;
  acc          numeric;
  err          numeric;
  dir          text;
  denom        numeric;
begin
  select * into e from expectations where id = new.expectation_id;

  if e.metric_kind = 'categorical' then
    acc := case when e.expected_label is not distinct from new.actual_label then 1 else 0 end;
    err := null;
    dir := case when acc = 1 then 'exact' else null end;

  elsif e.metric_kind = 'boolean' then
    acc := case when coalesce(e.expected_value, 0) = coalesce(new.actual_value, 0) then 1 else 0 end;
    err := coalesce(new.actual_value, 0) - coalesce(e.expected_value, 0);
    dir := case when err > 0 then 'over' when err < 0 then 'under' else 'exact' end;

  elsif e.metric_kind = 'ratio' then
    -- both sides are 0..1, so absolute error is already on a comparable scale
    err := new.actual_value - e.expected_value;
    acc := greatest(0, 1 - abs(err));
    dir := case when err > 0 then 'over' when err < 0 then 'under' else 'exact' end;

  else -- numeric
    err   := new.actual_value - e.expected_value;
    denom := greatest(abs(e.expected_value), abs(new.actual_value), 1);
    acc   := greatest(0, 1 - abs(err) / denom);
    dir   := case when err > 0 then 'over' when err < 0 then 'under' else 'exact' end;
  end if;

  insert into feedback_scores (expectation_id, actor_id, metric, accuracy, signed_error, direction)
  values (e.id, e.actor_id, e.metric, round(acc, 3), err, dir)
  on conflict (expectation_id) do update
    set accuracy     = excluded.accuracy,
        signed_error = excluded.signed_error,
        direction    = excluded.direction,
        scored_at    = now();

  return new;
end $$;

drop trigger if exists outcomes_score on outcomes;
create trigger outcomes_score
  after insert or update on outcomes
  for each row execute function score_outcome();

-- 5d. What we learned — the part that gets fed back in.
create table if not exists improvement_notes (
  id            uuid primary key default gen_random_uuid(),
  actor_id      uuid references actors (id),  -- null = applies to everyone
  actor_kind    actor_kind,                   -- null = both people and agents
  scope         text not null,                -- 'proposal_pricing', 'lead_scoring', 'eod_quality'
  note          text not null,                -- written for the next run to read
  evidence_n    int not null default 0,       -- how many scored runs it came from
  avg_accuracy  numeric(4,3),                 -- accuracy across those runs
  status        note_status not null default 'active',
  created_by    uuid references actors (id),
  created_at    timestamptz not null default now(),
  retired_at    timestamptz
);

create index if not exists improvement_notes_lookup_idx
  on improvement_notes (scope, actor_id) where status = 'active';

-- 5e. Proof the loop actually closed: which note went into which run.
create table if not exists improvement_applications (
  id            uuid primary key default gen_random_uuid(),
  note_id       uuid not null references improvement_notes (id) on delete cascade,
  subject_type  subject_type not null,
  subject_id    uuid not null,
  applied_at    timestamptz not null default now(),
  unique (note_id, subject_type, subject_id)
);

create index if not exists improvement_applications_note_idx on improvement_applications (note_id);

-- ---------------------------------------------------------------------------
-- 6. Views the UI reads
-- ---------------------------------------------------------------------------

-- Per-actor accuracy, last 30 days, with a trend against the 30 before that.
create or replace view v_actor_performance as
with recent as (
  select actor_id, metric, avg(accuracy) acc, count(*) n
  from feedback_scores
  where scored_at >= now() - interval '30 days'
  group by actor_id, metric
),
prior as (
  select actor_id, metric, avg(accuracy) acc
  from feedback_scores
  where scored_at >= now() - interval '60 days'
    and scored_at <  now() - interval '30 days'
  group by actor_id, metric
)
select
  a.id            as actor_id,
  a.display_name,
  a.kind          as actor_kind,
  r.metric,
  round(r.acc, 3) as accuracy_30d,
  round(p.acc, 3) as accuracy_prev_30d,
  round(r.acc - p.acc, 3) as delta,
  r.n             as scored_runs
from recent r
join actors a on a.id = r.actor_id
left join prior p on p.actor_id = r.actor_id and p.metric = r.metric;

-- Work that promised something and has not reported back yet.
create or replace view v_open_expectations as
select
  e.id, e.subject_type, e.subject_id, e.metric, e.expected_value, e.expected_label,
  e.confidence, a.display_name as actor, a.kind as actor_kind, e.created_at,
  (now() - e.created_at) as open_for
from expectations e
join actors a on a.id = e.actor_id
left join outcomes o on o.expectation_id = e.id
where o.id is null
order by e.created_at;

-- Where a given actor is consistently over- or under-shooting.
create or replace view v_actor_bias as
select
  s.actor_id,
  a.display_name,
  s.metric,
  count(*)                                              as n,
  round(avg(s.accuracy), 3)                             as accuracy,
  count(*) filter (where s.direction = 'over')          as over_count,
  count(*) filter (where s.direction = 'under')         as under_count,
  case
    when count(*) filter (where s.direction = 'over')  > count(*) * 0.6 then 'over'
    when count(*) filter (where s.direction = 'under') > count(*) * 0.6 then 'under'
    else 'balanced'
  end                                                   as bias
from feedback_scores s
join actors a on a.id = s.actor_id
where s.scored_at >= now() - interval '90 days'
group by s.actor_id, a.display_name, s.metric
having count(*) >= 3;

-- Daily insight roll-up for the dashboard.
create or replace view v_insight_summary as
select
  found_on,
  category,
  count(*)                                   as n,
  sum(rupee_value) filter (where rupee_value > 0) as upside,
  sum(rupee_value) filter (where rupee_value < 0) as downside,
  count(*) filter (where acted_on)           as acted
from insights
group by found_on, category
order by found_on desc;

-- ---------------------------------------------------------------------------
-- 7. Functions the other modules call
-- ---------------------------------------------------------------------------

-- Register what you expect, at the moment work starts.
create or replace function record_expectation(
  p_subject_type   subject_type,
  p_subject_id     uuid,
  p_actor_id       uuid,
  p_metric         text,
  p_metric_kind    metric_kind default 'numeric',
  p_expected_value numeric default null,
  p_expected_label text default null,
  p_confidence     numeric default null,
  p_basis          text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into expectations (
    subject_type, subject_id, actor_id, metric, metric_kind,
    expected_value, expected_label, confidence, basis
  ) values (
    p_subject_type, p_subject_id, p_actor_id, p_metric, p_metric_kind,
    p_expected_value, p_expected_label, p_confidence, p_basis
  )
  on conflict (subject_type, subject_id, metric) do update
    set expected_value = excluded.expected_value,
        expected_label = excluded.expected_label,
        confidence     = excluded.confidence,
        basis          = excluded.basis
  returning id into v_id;
  return v_id;
end $$;

-- Report what happened. Scoring fires automatically.
create or replace function record_outcome(
  p_subject_type subject_type,
  p_subject_id   uuid,
  p_metric       text,
  p_actual_value numeric default null,
  p_actual_label text default null,
  p_proof_url    text default null,
  p_recorded_by  uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_exp uuid;
  v_id  uuid;
  v_by  uuid;
begin
  select id into v_exp from expectations
   where subject_type = p_subject_type and subject_id = p_subject_id and metric = p_metric;

  if v_exp is null then
    raise exception 'no expectation registered for % % / % — register it before the work starts',
      p_subject_type, p_subject_id, p_metric;
  end if;

  -- auth.uid() is null when an agent writes through the service role, so the
  -- caller must name the actor in that case rather than hit a constraint error.
  v_by := coalesce(p_recorded_by, auth.uid());
  if v_by is null then
    raise exception 'record_outcome needs p_recorded_by when there is no signed-in user (agent/service-role calls)';
  end if;

  insert into outcomes (expectation_id, actual_value, actual_label, proof_url, recorded_by)
  values (v_exp, p_actual_value, p_actual_label, p_proof_url, v_by)
  on conflict (expectation_id) do update
    set actual_value = excluded.actual_value,
        actual_label = excluded.actual_label,
        proof_url    = excluded.proof_url,
        recorded_at  = now()
  returning id into v_id;

  return v_id;
end $$;

-- Pull the notes that should go into the next run's context, and log that
-- they were used. This call is what makes the loop a loop.
create or replace function get_context_notes(
  p_actor_id     uuid,
  p_scope        text,
  p_subject_type subject_type default null,
  p_subject_id   uuid default null,
  p_limit        int default 5
) returns table (note_id uuid, note text, avg_accuracy numeric, evidence_n int)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with picked as (
    select n.id, n.note, n.avg_accuracy, n.evidence_n
    from improvement_notes n
    where n.status = 'active'
      and n.scope = p_scope
      and (n.actor_id is null or n.actor_id = p_actor_id)
      and (n.actor_kind is null
           or n.actor_kind = (select kind from actors where id = p_actor_id))
    order by n.actor_id nulls last, n.evidence_n desc, n.created_at desc
    limit p_limit
  ),
  logged as (
    insert into improvement_applications (note_id, subject_type, subject_id)
    select p.id, p_subject_type, p_subject_id
    from picked p
    where p_subject_type is not null and p_subject_id is not null
    on conflict do nothing
    returning 1
  )
  select p.id, p.note, p.avg_accuracy, p.evidence_n from picked p;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Row level security — default deny, then open by role
-- ---------------------------------------------------------------------------
alter table brain_docs               enable row level security;
alter table brain_chunks             enable row level security;
alter table entity_cards             enable row level security;
alter table entity_facts             enable row level security;
alter table insights                 enable row level security;
alter table insight_evidence         enable row level security;
alter table expectations             enable row level security;
alter table outcomes                 enable row level security;
alter table feedback_scores          enable row level security;
alter table improvement_notes        enable row level security;
alter table improvement_applications enable row level security;

-- Reads the role claim set by core auth. Falls back to 'member'.
create or replace function current_role_name() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'role_name', ''),
    'member'
  );
$$;

-- Everyone signed in can read the Brain; it is shared knowledge.
do $$
declare t text;
begin
  foreach t in array array[
    'brain_docs','brain_chunks','entity_cards','entity_facts',
    'insights','insight_evidence','improvement_notes'
  ] loop
    execute format(
      'drop policy if exists %1$I_read on %1$I;
       create policy %1$I_read on %1$I for select to authenticated using (true);', t);
  end loop;
end $$;

-- Scores and expectations: you see your own; leads and admin see everyone's.
drop policy if exists expectations_read on expectations;
create policy expectations_read on expectations for select to authenticated
  using (actor_id = auth.uid() or current_role_name() in ('lead', 'admin'));

drop policy if exists feedback_scores_read on feedback_scores;
create policy feedback_scores_read on feedback_scores for select to authenticated
  using (actor_id = auth.uid() or current_role_name() in ('lead', 'admin'));

drop policy if exists outcomes_read on outcomes;
create policy outcomes_read on outcomes for select to authenticated
  using (
    exists (
      select 1 from expectations e
      where e.id = outcomes.expectation_id
        and (e.actor_id = auth.uid() or current_role_name() in ('lead', 'admin'))
    )
  );

drop policy if exists improvement_applications_read on improvement_applications;
create policy improvement_applications_read on improvement_applications
  for select to authenticated using (true);

-- Writes go through the functions above (security definer), so no direct
-- insert policies are granted on expectations / outcomes / feedback_scores.
drop policy if exists brain_docs_write on brain_docs;
create policy brain_docs_write on brain_docs for insert to authenticated
  with check (current_role_name() in ('lead', 'admin'));

drop policy if exists insights_write on insights;
create policy insights_write on insights for insert to authenticated
  with check (current_role_name() in ('lead', 'admin'));

drop policy if exists improvement_notes_write on improvement_notes;
create policy improvement_notes_write on improvement_notes for insert to authenticated
  with check (current_role_name() in ('lead', 'admin'));

-- Only a lead or admin may retire a note; agents may never edit their own.
drop policy if exists improvement_notes_update on improvement_notes;
create policy improvement_notes_update on improvement_notes for update to authenticated
  using (current_role_name() in ('lead', 'admin'))
  with check (current_role_name() in ('lead', 'admin'));

grant execute on function record_expectation(subject_type, uuid, uuid, text, metric_kind, numeric, text, numeric, text) to authenticated;
grant execute on function record_outcome(subject_type, uuid, text, numeric, text, text, uuid) to authenticated;
grant execute on function get_context_notes(uuid, text, subject_type, uuid, int) to authenticated;
