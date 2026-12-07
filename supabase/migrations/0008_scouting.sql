-- 0008 · Scouting (Lead finder)
-- Ported from hemant-nawade/linkedin-lead-scout into Parivestra OS.
-- Leads from LinkedIn / IndiaMART / TradeIndia / web, qualified by rules (no AI), one pipeline:
-- New -> Reviewed -> Contacted -> Won / Lost. A lead can become a company (party) + a follow-up task.
-- PIOS: every lead carries an information state (observed / inferred / verified) and its source.
-- Safe to re-run.

create table if not exists scout_keywords (
  id          uuid primary key default gen_random_uuid(),
  keyword     text not null,
  active      boolean not null default true,
  created_by  uuid references profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists scout_keywords_kw_uq on scout_keywords (lower(keyword));

insert into scout_keywords (keyword, created_by) values
  ('affiliate marketing', null), ('affiliate marketing projects', null), ('affiliate', null),
  ('performance marketing', null), ('RTDS', null)
on conflict do nothing;

create table if not exists scout_leads (
  id                uuid primary key default gen_random_uuid(),
  post_url          text not null,                       -- normalised; the duplicate key
  site              text not null default 'linkedin' check (site in ('linkedin', 'indiamart', 'tradeindia', 'web')),
  page_type         text not null default 'post',        -- post | person | company | product | job | page
  author_name       text not null default '',
  author_url        text not null default '',
  post_text         text not null default '',
  keywords          text[] not null default '{}',
  intent            text not null default 'Normal' check (intent in ('High', 'Normal')),
  intent_words      text[] not null default '{}',
  lead_types        text[] not null default '{}',
  vertical          text not null default '',
  campaign_models   text[] not null default '{}',
  geo               text not null default '',
  contacts          jsonb not null default '{}'::jsonb,  -- emails, phones, whatsapp, links
  compliance_flag   boolean not null default false,
  compliance_terms  text[] not null default '{}',
  post_date         timestamptz,
  post_date_source  text not null default '',            -- link | age | ''
  source            text not null default 'manual' check (source in ('manual', 'capture', 'session', 'webhook', 'search', 'sample')),
  info_state        text not null default 'observed' check (info_state in ('observed', 'inferred', 'verified')),
  tag               text not null default '',
  status            text not null default 'New' check (status in ('New', 'Reviewed', 'Contacted', 'Won', 'Lost')),
  notes             text not null default '',
  owner_actor_id    uuid references actors (id) on delete set null,
  added_by          uuid references profiles (id) on delete set null default auth.uid(),
  party_id          uuid references parties (id) on delete set null,
  task_id           uuid references tasks (id) on delete set null,
  captured_at       timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists scout_leads_url_uq on scout_leads (post_url);
create index if not exists scout_leads_status_idx on scout_leads (status, captured_at desc);

create or replace function scout_touch() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into events (type, source_module, payload, actor_id)
    values ('lead.status_changed', 'scouting',
            jsonb_build_object('lead_id', new.id, 'from', old.status, 'to', new.status), auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists scout_leads_touch on scout_leads;
create trigger scout_leads_touch before update on scout_leads for each row execute function scout_touch();

-- Turn a lead into a company (party) + a follow-up task on the shared board.
create or replace function scout_convert_lead(p_lead uuid, p_company text, p_kind text default 'agency')
returns uuid language plpgsql security definer set search_path = public as $$
declare l scout_leads; v_party uuid; v_task uuid; v_name text := nullif(trim(p_company), '');
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into l from scout_leads where id = p_lead for update;
  if l.id is null then raise exception 'lead not found'; end if;
  if l.task_id is not null then return l.task_id; end if;
  if v_name is null then raise exception 'company name is required'; end if;

  select id into v_party from parties where lower(name) = lower(v_name);
  if v_party is null then
    insert into parties (name, tags, industry)
    values (v_name, array[coalesce(nullif(p_kind, ''), 'agency')], nullif(l.vertical, ''))
    returning id into v_party;
  end if;

  insert into tasks (title, detail, module, status, priority, assignee_actor_id, created_by_actor_id, target_metric)
  values (
    'Follow up lead · ' || v_name,
    left(coalesce(l.post_text, ''), 400) || E'\n\nSource: ' || l.post_url,
    'scouting', 'open', case when l.intent = 'High' then 1 else 2 end,
    coalesce(l.owner_actor_id, auth.uid()), auth.uid(), 'lead_contacted'
  ) returning id into v_task;

  update scout_leads
     set party_id = v_party, task_id = v_task, owner_actor_id = coalesce(owner_actor_id, auth.uid()),
         status = case when status = 'New' then 'Reviewed' else status end
   where id = l.id;

  insert into events (type, source_module, payload, actor_id)
  values ('lead.converted', 'scouting', jsonb_build_object('lead_id', l.id, 'party_id', v_party, 'task_id', v_task), auth.uid());
  return v_task;
end $$;
revoke all on function scout_convert_lead(uuid, text, text) from public;
grant execute on function scout_convert_lead(uuid, text, text) to authenticated;

-- RLS: everyone signed in reads and adds; the person who added it, its owner, a lead or an admin edits.
alter table scout_keywords enable row level security;
alter table scout_leads enable row level security;

drop policy if exists scout_keywords_read on scout_keywords;
create policy scout_keywords_read on scout_keywords for select to authenticated using (true);
drop policy if exists scout_keywords_write on scout_keywords;
create policy scout_keywords_write on scout_keywords for all to authenticated
  using (is_lead_or_admin() or created_by = auth.uid()) with check (is_lead_or_admin() or created_by = auth.uid());

drop policy if exists scout_leads_read on scout_leads;
create policy scout_leads_read on scout_leads for select to authenticated using (true);
drop policy if exists scout_leads_insert on scout_leads;
create policy scout_leads_insert on scout_leads for insert to authenticated with check (added_by = auth.uid());
drop policy if exists scout_leads_update on scout_leads;
create policy scout_leads_update on scout_leads for update to authenticated
  using (is_lead_or_admin() or added_by = auth.uid() or owner_actor_id = auth.uid() or owner_actor_id is null)
  with check (true);
drop policy if exists scout_leads_delete on scout_leads;
create policy scout_leads_delete on scout_leads for delete to authenticated using (is_admin());

grant select, insert, update on scout_leads, scout_keywords to authenticated;
grant delete on scout_leads, scout_keywords to authenticated;

update tools set owner_name = 'Nihal', description = 'Leads from LinkedIn, IndiaMART, TradeIndia and the web, qualified by rules, one follow-up pipeline' where key = 'scouting';
