-- ============================================================================
-- Parivestra Pulse V2 — EOD + SLM            (Owner: Shravani)
-- Run after: 0001_core.sql, 0002_brain_feedback.sql, 0003_core_bridge.sql
-- Uses: actors (core), record_expectation / record_outcome / current_role_name (brain).
-- Pulse V1 tables are declared IF NOT EXISTS and columns added IF NOT EXISTS,
-- so this file is safe to re-run.
-- ============================================================================
create extension if not exists "pgcrypto";

create table if not exists daily_reports (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references actors (id),
  report_date date not null,
  body text not null default '',
  status text not null default 'submitted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (actor_id, report_date)
);
create table if not exists task_logs (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references daily_reports (id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now()
);
create table if not exists dependencies (   -- blockers
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references actors (id),
  description text not null,
  created_at timestamptz not null default now()
);
create table if not exists leaves (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references actors (id),
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now()
);

-- columns this module relies on (R1 value+source, R3 metric block)
alter table task_logs add column if not exists task_id uuid;       -- core tasks.id; FK once confirmed
alter table task_logs add column if not exists description text;
alter table task_logs add column if not exists metric text;
alter table task_logs add column if not exists value numeric;
alter table task_logs add column if not exists source text;
alter table task_logs add column if not exists source_ref text;
alter table task_logs add column if not exists target_metric text;
alter table task_logs add column if not exists target_link text;
alter table task_logs add column if not exists baseline numeric;
alter table task_logs add column if not exists expected numeric;
alter table task_logs add column if not exists actual numeric;
alter table task_logs add column if not exists impact int;
alter table task_logs add column if not exists proof_url text;
alter table task_logs add column if not exists note text;
alter table dependencies add column if not exists task_log_id uuid;
alter table dependencies add column if not exists report_id uuid;
alter table dependencies add column if not exists priority int not null default 3;
alter table dependencies add column if not exists status text not null default 'open';
alter table dependencies add column if not exists updated_at timestamptz not null default now();
alter table dependencies add column if not exists resolved_at timestamptz;
alter table leaves add column if not exists leave_type text;
alter table leaves add column if not exists reason text;
alter table leaves add column if not exists status text not null default 'pending';
alter table leaves add column if not exists decided_by uuid;
alter table leaves add column if not exists decided_at timestamptz;
alter table leaves add column if not exists decision_note text;

-- ---------------------------------------------------------------------------
-- New: SLM processing + version history
-- ---------------------------------------------------------------------------
create table if not exists eod_processing (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references actors (id),
  idempotency_key text not null,
  report_date date not null,
  original_text text not null,
  status text not null default 'pending'
    check (status in ('pending','processing','extracted','failed','submitted')),
  attempts int not null default 0,
  lease_until timestamptz,
  ai_output jsonb,
  corrected_output jsonb,
  error_code text,                       -- safe code only, never employee text
  model text,
  report_id uuid references daily_reports (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (actor_id, idempotency_key)
);
create index if not exists eod_processing_queue_idx on eod_processing (status, created_at);
create index if not exists eod_processing_actor_idx on eod_processing (actor_id, created_at desc);

create table if not exists eod_versions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references daily_reports (id) on delete cascade,
  version int not null,
  edited_by uuid not null references actors (id),
  original_text text,
  ai_output jsonb,
  corrected_output jsonb,
  created_at timestamptz not null default now(),
  unique (report_id, version)
);

-- ---------------------------------------------------------------------------
-- RLS: owner reads own; lead/admin read all (team scoping needs core `teams`: TODO)
-- All writes go through the RPCs below.
-- ---------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['daily_reports','task_logs','dependencies','leaves','eod_processing','eod_versions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke insert, update, delete on %I from authenticated', t);
  end loop;
end $$;

drop policy if exists daily_reports_read on daily_reports;
create policy daily_reports_read on daily_reports for select to authenticated
  using (actor_id = auth.uid() or current_role_name() in ('lead','admin'));
drop policy if exists task_logs_read on task_logs;
create policy task_logs_read on task_logs for select to authenticated
  using (exists (select 1 from daily_reports r where r.id = report_id
         and (r.actor_id = auth.uid() or current_role_name() in ('lead','admin'))));
drop policy if exists dependencies_read on dependencies;
create policy dependencies_read on dependencies for select to authenticated
  using (actor_id = auth.uid() or current_role_name() in ('lead','admin'));
drop policy if exists leaves_read on leaves;
create policy leaves_read on leaves for select to authenticated
  using (actor_id = auth.uid() or current_role_name() in ('lead','admin'));
drop policy if exists eod_processing_read on eod_processing;
create policy eod_processing_read on eod_processing for select to authenticated
  using (actor_id = auth.uid() or current_role_name() in ('lead','admin'));
drop policy if exists eod_versions_read on eod_versions;
create policy eod_versions_read on eod_versions for select to authenticated
  using (exists (select 1 from daily_reports r where r.id = report_id
         and (r.actor_id = auth.uid() or current_role_name() in ('lead','admin'))));

-- ---------------------------------------------------------------------------
-- RPC 1 (employee): queue text for the SLM. Idempotent on (actor, key).
-- ---------------------------------------------------------------------------
create or replace function request_eod_processing(p_key text, p_date date, p_text text, p_skip_ai boolean default false)
returns eod_processing language plpgsql security definer set search_path = public as $$
declare r eod_processing;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if coalesce(btrim(p_text), '') = '' then raise exception 'report text is required'; end if;
  if p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'report date is in the future'; end if;
  -- p_skip_ai: manual entry; row starts as 'extracted' with no ai_output so the worker never claims it
  insert into eod_processing (actor_id, idempotency_key, report_date, original_text, status)
  values (auth.uid(), p_key, p_date, p_text, case when p_skip_ai then 'extracted' else 'pending' end)
  on conflict (actor_id, idempotency_key) do nothing;
  select * into r from eod_processing where actor_id = auth.uid() and idempotency_key = p_key;
  return r;
end $$;

-- RPC 2 (agent_worker role only): claim one job. 10-minute lease, max 3 attempts.
create or replace function eod_claim_pending()
returns setof eod_processing language plpgsql security definer set search_path = public as $$
begin
  update eod_processing set status = 'failed', error_code = 'max_attempts', updated_at = now()
   where status = 'processing' and lease_until < now() and attempts >= 3;
  return query
  update eod_processing p
     set status = 'processing', lease_until = now() + interval '10 minutes',
         attempts = p.attempts + 1, updated_at = now()
   where p.id = (select id from eod_processing
                  where (status = 'pending' or (status = 'processing' and lease_until < now()))
                    and attempts < 3
                  order by created_at for update skip locked limit 1)
  returning p.*;
end $$;

-- RPC 3 (agent_worker only): store extraction. The model never touches reports/tasks/revenue.
create or replace function eod_post_extraction(
  p_id uuid, p_status text, p_ai jsonb, p_error_code text, p_model text
) returns void language plpgsql security definer set search_path = public as $$
declare v_actor uuid; v_conf numeric;
begin
  if p_status not in ('extracted','failed') then raise exception 'bad status %', p_status; end if;
  update eod_processing
     set status = p_status, ai_output = p_ai, error_code = p_error_code, model = p_model,
         lease_until = null, updated_at = now()
   where id = p_id and status = 'processing'
   returning actor_id into v_actor;
  if v_actor is null then raise exception 'job % is not in processing state', p_id; end if;
  -- Brain contract: expected = model self-reported confidence (only if it gave one)
  if p_status = 'extracted' and p_ai ? 'confidence' and jsonb_typeof(p_ai -> 'confidence') = 'number' then
    v_conf := (p_ai ->> 'confidence')::numeric;
    if v_conf between 0 and 1 then
      perform record_expectation('eod_report', p_id, v_actor, 'fields_extracted', 'ratio',
                                 v_conf, null, v_conf, 'SLM self-reported confidence');
    end if;
  end if;
end $$;

-- RPC 4 (employee): save the REVIEWED report. Enforces R1/R3 in the database.
-- p_tasks: [{task,description,metric,value,source,source_ref,target_metric,target_link,
--            baseline,expected,actual,impact,proof_url,note,task_id}]
-- p_blockers: [{description,priority,task_index}]
create or replace function submit_reviewed_eod(
  p_processing_id uuid, p_body text, p_tasks jsonb, p_blockers jsonb default '[]'
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  pr eod_processing; v_report uuid; v_ver int; t jsonb; i int := 0;
  v_total int; v_kept int;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into pr from eod_processing where id = p_processing_id for update;
  if pr.id is null or pr.actor_id <> auth.uid() then raise exception 'processing record not found'; end if;
  if pr.status = 'submitted' then return pr.report_id; end if;          -- idempotent
  if pr.status in ('pending', 'processing') then
    raise exception 'the AI is still reading this report; wait for it or submit manually'; end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) = 0 then
    raise exception 'at least one task entry is required'; end if;

  for t in select * from jsonb_array_elements(p_tasks) loop
    i := i + 1;
    if coalesce(btrim(t ->> 'task'), '') = '' then raise exception 'task % needs a name', i; end if;
    if nullif(t ->> 'value','') is not null and coalesce(btrim(t ->> 'source'), '') = '' then
      raise exception 'task % has a value but no source (R1)', i; end if;
    if coalesce((t ->> 'impact')::int, 0) >= 3
       and (nullif(t ->> 'value','') is null or coalesce(btrim(t ->> 'proof_url'), '') = '') then
      raise exception 'task % has impact >= 3 and needs a metric value and proof (R1/R3)', i; end if;
  end loop;

  insert into daily_reports (actor_id, report_date, body, status)
  values (pr.actor_id, pr.report_date, coalesce(p_body, pr.original_text), 'submitted')
  on conflict (actor_id, report_date) do update
    set body = excluded.body, status = 'submitted', updated_at = now()
  returning id into v_report;

  delete from task_logs where report_id = v_report;   -- replaced; history kept in eod_versions
  insert into task_logs (report_id, task_id, title, description, metric, value, source, source_ref,
                         target_metric, target_link, baseline, expected, actual, impact, proof_url, note)
  select v_report, nullif(x ->> 'task_id','')::uuid, x ->> 'task', x ->> 'description', x ->> 'metric',
         nullif(x ->> 'value','')::numeric, x ->> 'source', x ->> 'source_ref',
         x ->> 'target_metric', x ->> 'target_link', nullif(x ->> 'baseline','')::numeric,
         nullif(x ->> 'expected','')::numeric, nullif(x ->> 'actual','')::numeric,
         nullif(x ->> 'impact','')::int, x ->> 'proof_url', x ->> 'note'
    from jsonb_array_elements(p_tasks) x;

  insert into dependencies (actor_id, report_id, description, priority)
  select pr.actor_id, v_report, b ->> 'description', coalesce(nullif(b ->> 'priority','')::int, 3)
    from jsonb_array_elements(coalesce(p_blockers, '[]')) b
   where coalesce(btrim(b ->> 'description'), '') <> '';

  select coalesce(max(version), 0) + 1 into v_ver from eod_versions where report_id = v_report;
  insert into eod_versions (report_id, version, edited_by, original_text, ai_output, corrected_output)
  values (v_report, v_ver, auth.uid(), pr.original_text, pr.ai_output,
          jsonb_build_object('tasks', p_tasks, 'blockers', p_blockers));

  update eod_processing set status = 'submitted', report_id = v_report, updated_at = now(),
         corrected_output = jsonb_build_object('tasks', p_tasks, 'blockers', p_blockers)
   where id = pr.id;

  -- Brain contract: actual = share of AI-extracted fields the employee left unchanged
  if exists (select 1 from expectations where subject_type = 'eod_report' and subject_id = pr.id
              and metric = 'fields_extracted') and pr.ai_output is not null then
    select count(*) filter (where a.v is not null and jsonb_typeof(a.v) <> 'null'),
           count(*) filter (where a.v is not null and jsonb_typeof(a.v) <> 'null' and a.v = c.v)
      into v_total, v_kept
      from (select (o.ord - 1) idx, kv.key, kv.value v
              from jsonb_array_elements(pr.ai_output -> 'tasks') with ordinality o(val, ord),
                   jsonb_each(o.val) kv) a
      left join (select (o.ord - 1) idx, kv.key, kv.value v
                   from jsonb_array_elements(p_tasks) with ordinality o(val, ord),
                        jsonb_each(o.val) kv) c using (idx, key);
    if v_total > 0 then
      perform record_outcome('eod_report', pr.id, 'fields_extracted', round(v_kept::numeric / v_total, 4),
                             null, null, auth.uid());
    end if;
  end if;
  return v_report;
end $$;

-- RPC 5-6: blockers. Only a person changes status; AI never resolves one.
create or replace function create_blocker(p_description text, p_priority int default 3, p_task_log_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if coalesce(btrim(p_description), '') = '' then raise exception 'description is required'; end if;
  insert into dependencies (actor_id, description, priority, task_log_id)
  values (auth.uid(), p_description, least(greatest(p_priority, 1), 5), p_task_log_id) returning id into v;
  return v;
end $$;

create or replace function update_blocker(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('open','in_progress','resolved') then raise exception 'bad status'; end if;
  update dependencies set status = p_status, updated_at = now(),
         resolved_at = case when p_status = 'resolved' then now() end
   where id = p_id and (actor_id = auth.uid() or current_role_name() in ('lead','admin'));
  if not found then raise exception 'blocker not found'; end if;
end $$;

-- RPC 7-8: leave. Types are free text (company policy not invented). Lead/admin decide, never their own.
create or replace function request_leave(p_type text, p_start date, p_end date, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_end < p_start then raise exception 'end date is before start date'; end if;
  if coalesce(btrim(p_type), '') = '' then raise exception 'leave type is required'; end if;
  insert into leaves (actor_id, leave_type, start_date, end_date, reason)
  values (auth.uid(), p_type, p_start, p_end, p_reason) returning id into v;
  return v;
end $$;

create or replace function decide_leave(p_id uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_decision not in ('approved','rejected') then raise exception 'bad decision'; end if;
  if current_role_name() not in ('lead','admin') then raise exception 'not allowed'; end if;
  update leaves set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = p_id and status = 'pending' and actor_id <> auth.uid();
  if not found then raise exception 'leave not found, already decided, or is your own'; end if;
end $$;

-- Grants: employees get request/submit RPCs; only agent_worker gets the queue RPCs.
revoke all on function eod_claim_pending() from public;
revoke all on function eod_post_extraction(uuid, text, jsonb, text, text) from public;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'agent_worker') then
    create role agent_worker nologin;
  end if;
  grant usage on schema public to agent_worker;
  grant execute on function eod_claim_pending() to agent_worker;
  grant execute on function eod_post_extraction(uuid, text, jsonb, text, text) to agent_worker;
  -- Supabase: let the API switch into agent_worker when the worker's JWT says role=agent_worker
  -- (the JWT is made with agents/make_worker_jwt.py).
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    grant agent_worker to authenticator;
  end if;
end $$;
