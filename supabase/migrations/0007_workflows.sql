-- ============================================================================
-- Parivestra OS — Agents + Humans + Workflows (HR point 4)
-- Owner: Ramsha   (idea + screens from pulse-ops-v1, made real on Core here)
-- Run after 0001 → 0006. Safe to re-run.
--
--   workflows            a named process, e.g. "Lead qualification"
--   workflow_steps       ordered steps; each done by an agent or a person,
--                        optionally needing approval by a role
--   workflow_runs        one execution of a workflow for a subject
--   workflow_run_steps   progress of each step; every step becomes a task
--                        on the shared Core board
--
-- Feedback loop: an AGENT step registers  agent_run · task_success = 1  when it
-- starts; the outcome is 1 when approved/done and 0 when rejected. So agents that
-- keep getting rejected at the approval gate lose accuracy on the Brain.
-- ============================================================================

create table if not exists workflows (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  description  text,
  module       text,                                   -- scouting | pulse | dsp | eod | pate ...
  active       boolean not null default true,
  created_by   uuid references actors (id) on delete set null,
  created_at   timestamptz not null default now()
);

create table if not exists workflow_steps (
  id                 uuid primary key default gen_random_uuid(),
  workflow_id        uuid not null references workflows (id) on delete cascade,
  position           int not null check (position >= 1),
  title              text not null,
  actor_kind         actor_kind not null,               -- who does it: agent or person
  actor_id           uuid references actors (id) on delete set null,   -- a specific one (optional)
  requires_approval  boolean not null default false,
  approver_role      role_name,                         -- who approves (default lead)
  sla_hours          int check (sla_hours > 0),
  created_at         timestamptz not null default now(),
  unique (workflow_id, position)
);

create table if not exists workflow_runs (
  id            uuid primary key default gen_random_uuid(),
  workflow_id   uuid not null references workflows (id) on delete cascade,
  subject       text not null,                          -- "Licious coupon partners", a lead name ...
  status        text not null default 'running'
                check (status in ('running', 'waiting_approval', 'done', 'rejected', 'cancelled')),
  current_step  int not null default 1,
  started_by    uuid references actors (id) on delete set null,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create index if not exists workflow_runs_status_idx on workflow_runs (status, started_at desc);

create table if not exists workflow_run_steps (
  id           uuid primary key default gen_random_uuid(),
  run_id       uuid not null references workflow_runs (id) on delete cascade,
  step_id      uuid not null references workflow_steps (id) on delete cascade,
  position     int not null,
  status       text not null default 'in_progress'
               check (status in ('in_progress', 'waiting_approval', 'approved', 'rejected', 'done')),
  assignee_actor_id uuid references actors (id) on delete set null,
  task_id      uuid references tasks (id) on delete set null,
  output       text,                                    -- what the agent/person produced
  decided_by   uuid references actors (id) on delete set null,
  decided_at   timestamptz,
  note         text,
  created_at   timestamptz not null default now(),
  unique (run_id, position)
);

-- ---------------------------------------------------------------------------
-- Internal: open step N of a run → task on the board (+ expectation for agents)
-- ---------------------------------------------------------------------------
create or replace function wf_open_step(p_run uuid, p_pos int) returns uuid
language plpgsql security definer set search_path = public as $$
declare r workflow_runs; s workflow_steps; v_task uuid; v_rs uuid; v_assignee uuid; v_wf text;
begin
  select * into r from workflow_runs where id = p_run;
  select * into s from workflow_steps where workflow_id = r.workflow_id and position = p_pos;
  if s.id is null then return null; end if;
  select name into v_wf from workflows where id = r.workflow_id;
  v_assignee := s.actor_id;

  insert into tasks (title, detail, module, status, priority, assignee_actor_id, created_by_actor_id)
  values (s.title || ' · ' || r.subject,
          'Workflow "' || v_wf || '", step ' || p_pos
            || case when s.requires_approval then ' (needs approval)' else '' end,
          'agents', 'open', 2, v_assignee, coalesce(auth.uid(), r.started_by))
  returning id into v_task;

  insert into workflow_run_steps (run_id, step_id, position, assignee_actor_id, task_id)
  values (p_run, s.id, p_pos, v_assignee, v_task)
  returning id into v_rs;

  update workflow_runs set current_step = p_pos, status = 'running' where id = p_run;

  if s.actor_kind = 'agent' and v_assignee is not null then
    perform record_expectation('agent_run', v_rs, v_assignee, 'task_success', 'boolean', 1, null, 0.7,
                               'workflow step: ' || s.title);
  end if;
  return v_rs;
end $$;

-- Start a workflow for a subject. Returns the run id.
create or replace function start_workflow(p_workflow uuid, p_subject text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_run uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if coalesce(btrim(p_subject), '') = '' then raise exception 'subject is required'; end if;
  if not exists (select 1 from workflows where id = p_workflow and active) then
    raise exception 'workflow not found or inactive'; end if;
  if not exists (select 1 from workflow_steps where workflow_id = p_workflow) then
    raise exception 'workflow has no steps'; end if;
  insert into workflow_runs (workflow_id, subject, started_by)
  values (p_workflow, p_subject, auth.uid()) returning id into v_run;
  perform wf_open_step(v_run, 1);
  insert into events (type, source_module, payload, actor_id)
  values ('workflow.started', 'agents', jsonb_build_object('run_id', v_run, 'workflow_id', p_workflow), auth.uid());
  return v_run;
end $$;

-- Mark a step's work as finished. If the step needs approval it waits;
-- otherwise the next step opens (or the run completes).
create or replace function complete_workflow_step(p_run_step uuid, p_output text default null)
returns void language plpgsql security definer set search_path = public as $$
declare rs workflow_run_steps; s workflow_steps;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into rs from workflow_run_steps where id = p_run_step for update;
  if rs.id is null or rs.status <> 'in_progress' then raise exception 'step is not in progress'; end if;
  select * into s from workflow_steps where id = rs.step_id;
  -- person step: the assignee (or anyone if unassigned); agent step: the agent's owner.
  -- A lead or admin can always complete.
  if not (is_lead_or_admin()
          or rs.assignee_actor_id is null
          or rs.assignee_actor_id = auth.uid()
          or (s.actor_kind = 'agent' and exists (
                select 1 from agents g where g.id = rs.assignee_actor_id and g.owner_actor_id = auth.uid()))) then
    raise exception 'only the assignee, the agent''s owner or a lead can complete this step';
  end if;

  update workflow_run_steps set output = p_output where id = rs.id;

  if s.requires_approval then
    update workflow_run_steps set status = 'waiting_approval' where id = rs.id;
    update workflow_runs set status = 'waiting_approval' where id = rs.run_id;
    update tasks set status = 'blocked' where id = rs.task_id;
  else
    perform wf_finish_step(rs.id, true, auth.uid(), null);
  end if;
end $$;

-- Approve or reject a step that waits for approval.
create or replace function decide_workflow_step(p_run_step uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare rs workflow_run_steps; s workflow_steps; v_need text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into rs from workflow_run_steps where id = p_run_step for update;
  if rs.id is null or rs.status <> 'waiting_approval' then raise exception 'step is not waiting for approval'; end if;
  select * into s from workflow_steps where id = rs.step_id;
  v_need := coalesce(s.approver_role::text, 'lead');
  if not (my_role() = 'admin' or my_role() = v_need or (v_need = 'member')) then
    raise exception 'this step needs approval by a %', v_need;
  end if;
  if rs.assignee_actor_id = auth.uid() then raise exception 'you cannot approve your own step'; end if;
  perform wf_finish_step(rs.id, p_approve, auth.uid(), p_note);
end $$;

-- Internal: close a step, score agents, open the next step or end the run.
create or replace function wf_finish_step(p_run_step uuid, p_ok boolean, p_by uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare rs workflow_run_steps; s workflow_steps; v_next int;
begin
  select * into rs from workflow_run_steps where id = p_run_step;
  select * into s from workflow_steps where id = rs.step_id;

  update workflow_run_steps
     set status = case when p_ok then (case when s.requires_approval then 'approved' else 'done' end) else 'rejected' end,
         decided_by = p_by, decided_at = now(), note = p_note
   where id = rs.id;
  update tasks set status = case when p_ok then 'done' else 'cancelled' end,
                   done_at = case when p_ok then now() end
   where id = rs.task_id;

  if exists (select 1 from expectations where subject_type = 'agent_run' and subject_id = rs.id and metric = 'task_success') then
    perform record_outcome('agent_run', rs.id, 'task_success', case when p_ok then 1 else 0 end, null, null, p_by);
  end if;

  if not p_ok then
    update workflow_runs set status = 'rejected', finished_at = now() where id = rs.run_id;
    return;
  end if;

  select min(position) into v_next from workflow_steps
   where workflow_id = s.workflow_id and position > rs.position;
  if v_next is null then
    update workflow_runs set status = 'done', finished_at = now() where id = rs.run_id;
    insert into events (type, source_module, payload, actor_id)
    values ('workflow.done', 'agents', jsonb_build_object('run_id', rs.run_id), p_by);
  else
    perform wf_open_step(rs.run_id, v_next);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table workflows          enable row level security;
alter table workflow_steps     enable row level security;
alter table workflow_runs      enable row level security;
alter table workflow_run_steps enable row level security;

do $$
declare t text;
begin
  foreach t in array array['workflows','workflow_steps','workflow_runs','workflow_run_steps'] loop
    execute format('drop policy if exists %1$I_read on %1$I;
      create policy %1$I_read on %1$I for select to authenticated using (true);', t);
  end loop;
end $$;

-- Workflow design: lead/admin. Runs and steps change only through the RPCs.
drop policy if exists workflows_write on workflows;
create policy workflows_write on workflows for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());
drop policy if exists workflow_steps_write on workflow_steps;
create policy workflow_steps_write on workflow_steps for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());

revoke all on function wf_open_step(uuid, int) from public;
revoke all on function wf_finish_step(uuid, boolean, uuid, text) from public;
grant execute on function start_workflow(uuid, text) to authenticated;
grant execute on function complete_workflow_step(uuid, text) to authenticated;
grant execute on function decide_workflow_step(uuid, boolean, text) to authenticated;
