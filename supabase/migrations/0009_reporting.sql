-- 0009 · Central Reporting (demand → data pipeline → supply)
-- From the 11 Dec review with Prathmesh sir:
--   * One common infra: a SOURCE (demand: the brand that pays us) flows through a data pipeline to many
--     DESTINATIONS (supply: partners/vendors), and into the Brain and analytics.
--   * Four pipeline types: 1 Sheet to sheet · 2 CRM to sheet / MMP · 3 MMP to sheet / Email · 4 Misc.
--   * Task 1: pipelines production grade — anyone can switch them on/off and change percentages and values.
--   * Task 2: plug and play — "Add partner" maps a new destination to a stream.
--   * Commission split is a dynamic field per partner (e.g. pass 70%, keep 30%), never hard-coded,
--     and every change is logged.
-- Safe to re-run.

-- ── Streams: one per source (client + sub-account) ───────────────────────────────────────────
create table if not exists report_streams (
  id                  uuid primary key default gen_random_uuid(),
  client_name         text not null,                      -- Hypd, LehLah, Snapdeal…
  sub_account         text not null default '',           -- Meesho, Amazon, Storefront…
  pipeline_type       smallint not null check (pipeline_type between 1 and 4),
  source_label        text not null default '',           -- "HYPD <> Parivestra | FY26-27", AppsFlyer app id…
  source_url          text not null default '',
  how_it_runs         text not null default '',           -- what happens today, in plain words
  default_pass_pct    numeric(5,2) check (default_pass_pct between 0 and 100),
  live                boolean not null default false,     -- on/off switch
  party_id            uuid references parties (id) on delete set null,
  owner_actor_id      uuid references actors (id) on delete set null,
  column_map          jsonb not null default '{}'::jsonb, -- which source column is date / id / orders / sales / commission
  ingest_token        uuid not null default gen_random_uuid(), -- for Apps Script push; only leads/admins see it
  notes               text not null default '',
  created_by          uuid references profiles (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create unique index if not exists report_streams_uq on report_streams (lower(client_name), lower(sub_account));

-- ── Destinations: one per partner on a stream ───────────────────────────────────────────────
create table if not exists report_destinations (
  id                  uuid primary key default gen_random_uuid(),
  stream_id           uuid not null references report_streams (id) on delete cascade,
  partner_name        text not null,
  party_id            uuid references parties (id) on delete set null,
  identifiers         text[] not null default '{}',       -- tracking IDs / sub IDs / AppsFlyer PIDs (stored lower-case, trimmed)
  pass_pct            numeric(5,2) check (pass_pct between 0 and 100), -- % of gross commission passed to the partner
  destination_label   text not null default '',           -- "Parivestra x Affalliances - Reports"
  destination_url     text not null default '',
  active              boolean not null default true,
  created_by          uuid references profiles (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create unique index if not exists report_destinations_uq on report_destinations (stream_id, lower(partner_name));

-- Every commission change, with who and why.
create table if not exists report_commission_changes (
  id              uuid primary key default gen_random_uuid(),
  destination_id  uuid not null references report_destinations (id) on delete cascade,
  old_pass_pct    numeric(5,2),
  new_pass_pct    numeric(5,2),
  reason          text not null,
  changed_by      uuid references profiles (id) on delete set null default auth.uid(),
  changed_at      timestamptz not null default now()
);

-- ── Runs, rows, QC ───────────────────────────────────────────────────────────────────────────
create table if not exists report_runs (
  id              uuid primary key default gen_random_uuid(),
  stream_id       uuid not null references report_streams (id) on delete cascade,
  source          text not null default 'upload' check (source in ('upload', 'apps_script', 'api', 'manual')),
  status          text not null default 'running' check (status in ('running', 'done', 'failed')),
  rows_in         int not null default 0,
  rows_new        int not null default 0,
  rows_duplicate  int not null default 0,
  rows_unmapped   int not null default 0,
  rows_bad        int not null default 0,
  file_name       text not null default '',
  error           text not null default '',
  started_by      uuid references profiles (id) on delete set null,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz
);
create index if not exists report_runs_stream_idx on report_runs (stream_id, started_at desc);

create table if not exists report_rows (
  id                 uuid primary key default gen_random_uuid(),
  stream_id          uuid not null references report_streams (id) on delete cascade,
  destination_id     uuid references report_destinations (id) on delete set null,
  run_id             uuid references report_runs (id) on delete set null,
  row_date           date not null,
  identifier         text not null default '',
  orders             numeric not null default 0,
  sales              numeric not null default 0,         -- order value / GMV
  gross_commission   numeric not null default 0,         -- what the brand pays us
  pass_pct           numeric(5,2),                        -- the % in force when the row came in
  passed_commission  numeric not null default 0,         -- to the partner
  our_commission     numeric not null default 0,         -- what we keep
  row_hash           text not null,                       -- whole-row hash: the duplicate key
  raw                jsonb not null default '{}'::jsonb,
  info_state         text not null default 'observed' check (info_state in ('observed', 'inferred', 'verified')),
  created_at         timestamptz not null default now()
);
create unique index if not exists report_rows_hash_uq on report_rows (stream_id, row_hash);
create index if not exists report_rows_date_idx on report_rows (stream_id, row_date);

create table if not exists report_qc_issues (
  id          uuid primary key default gen_random_uuid(),
  stream_id   uuid not null references report_streams (id) on delete cascade,
  run_id      uuid references report_runs (id) on delete cascade,
  kind        text not null,                -- unmapped_id | bad_date | negative_value | no_pass_pct
  identifier  text not null default '',
  detail      text not null default '',
  raw         jsonb not null default '{}'::jsonb,
  resolved    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists report_qc_open_idx on report_qc_issues (stream_id) where not resolved;

-- ── Touch / guard triggers ───────────────────────────────────────────────────────────────────
create or replace function report_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists report_streams_touch on report_streams;
create trigger report_streams_touch before update on report_streams for each row execute function report_touch();
drop trigger if exists report_destinations_touch on report_destinations;
create trigger report_destinations_touch before update on report_destinations for each row execute function report_touch();

-- IDs are matched trimmed + lower-case + without inner spaces ("ayush 24" == "ayush24").
create or replace function report_clean_id(p text) returns text language sql immutable as $$
  select lower(regexp_replace(coalesce(p, ''), '\s+', '', 'g'));
$$;

create or replace function report_clean_ids() returns trigger language plpgsql as $$
begin
  new.identifiers := coalesce((select array_agg(distinct x) from (
    select report_clean_id(i) x from unnest(new.identifiers) i) s where x <> ''), '{}');
  return new;
end $$;
drop trigger if exists report_destinations_ids on report_destinations;
create trigger report_destinations_ids before insert or update of identifiers on report_destinations
  for each row execute function report_clean_ids();

-- Pass % only changes through report_change_commission (so it is always logged).
create or replace function report_guard_pass_pct() returns trigger language plpgsql as $$
begin
  if new.pass_pct is distinct from old.pass_pct and coalesce(current_setting('report.commission_rpc', true), '') <> 'on' then
    raise exception 'Use "Change commission" to change a percentage, so the change is logged.';
  end if;
  return new;
end $$;
drop trigger if exists report_destinations_guard on report_destinations;
create trigger report_destinations_guard before update on report_destinations
  for each row execute function report_guard_pass_pct();

-- ── RPCs ─────────────────────────────────────────────────────────────────────────────────────
create or replace function report_change_commission(p_destination uuid, p_new_pct numeric, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare d report_destinations;
begin
  if not is_lead_or_admin() then raise exception 'Only a lead or admin can change a commission.'; end if;
  if p_new_pct is not null and (p_new_pct < 0 or p_new_pct > 100) then raise exception 'Percentage must be between 0 and 100.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Please write why the commission is changing.'; end if;
  select * into d from report_destinations where id = p_destination for update;
  if d.id is null then raise exception 'partner not found'; end if;
  if d.pass_pct is not distinct from p_new_pct then return; end if;
  perform set_config('report.commission_rpc', 'on', true);
  update report_destinations set pass_pct = p_new_pct where id = d.id;
  perform set_config('report.commission_rpc', 'off', true);
  insert into report_commission_changes (destination_id, old_pass_pct, new_pass_pct, reason, changed_by)
  values (d.id, d.pass_pct, p_new_pct, trim(p_reason), auth.uid());
  insert into events (type, source_module, payload, actor_id)
  values ('reporting.commission_changed', 'reporting',
          jsonb_build_object('destination_id', d.id, 'from', d.pass_pct, 'to', p_new_pct), auth.uid());
end $$;
revoke all on function report_change_commission(uuid, numeric, text) from public;
grant execute on function report_change_commission(uuid, numeric, text) to authenticated;

-- Ingest a batch of rows into a stream.
-- p_rows: [{ "date": "2026-12-10", "identifier": "ayush80", "orders": 3, "sales": 4500, "commission": 450, ...any other keys kept as raw }]
-- Called by a signed-in lead/admin (upload screen), or by Apps Script with the stream's ingest token.
create or replace function report_ingest(p_stream uuid, p_rows jsonb, p_source text default 'upload',
                                         p_token uuid default null, p_file text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s report_streams; v_run uuid; r jsonb; v_id text; v_date date; v_dest report_destinations;
  v_gross numeric; v_orders numeric; v_sales numeric; v_pct numeric; v_hash text;
  v_matches int; n_in int := 0; n_new int := 0; n_dup int := 0; n_unmapped int := 0; n_bad int := 0;
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null then raise exception 'stream not found'; end if;
  if p_token is not null then
    if p_token <> s.ingest_token then raise exception 'invalid ingest token'; end if;
  elsif not is_lead_or_admin() then
    raise exception 'Only a lead or admin can load data.';
  end if;
  if not s.live then raise exception 'This pipeline is switched off. Switch it on first.'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'rows must be a JSON array'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Send at most 5000 rows at a time.'; end if;

  insert into report_runs (stream_id, source, file_name, started_by)
  values (s.id, coalesce(nullif(p_source, ''), 'upload'), coalesce(p_file, ''), auth.uid())
  returning id into v_run;

  for r in select * from jsonb_array_elements(p_rows) loop
    n_in := n_in + 1;
    v_id := report_clean_id(r ->> 'identifier');
    begin
      v_date := (r ->> 'date')::date;
    exception when others then v_date := null;
    end;
    begin
      v_gross  := coalesce(nullif(regexp_replace(r ->> 'commission', '[^0-9.\-]', '', 'g'), '')::numeric, 0);
      v_orders := coalesce(nullif(regexp_replace(r ->> 'orders', '[^0-9.\-]', '', 'g'), '')::numeric, 0);
      v_sales  := coalesce(nullif(regexp_replace(r ->> 'sales', '[^0-9.\-]', '', 'g'), '')::numeric, 0);
    exception when others then v_date := null;
    end;
    if v_date is null then
      n_bad := n_bad + 1;
      insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
      values (s.id, v_run, 'bad_date', v_id, 'Date or number could not be read', r);
      continue;
    end if;
    if v_gross < 0 or v_sales < 0 then
      insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
      values (s.id, v_run, 'negative_value', v_id, 'Negative commission or sales (check if this is a reversal)', r);
    end if;

    -- whole-row hash: the same row sent twice is a duplicate, a row differing in any cell is not
    v_hash := md5(r::text);

    v_dest := null;
    select count(*) into v_matches from report_destinations
     where stream_id = s.id and active and v_id <> '' and v_id = any (identifiers);
    if v_matches = 1 then
      select * into v_dest from report_destinations
       where stream_id = s.id and active and v_id = any (identifiers);
    end if;
    v_pct := coalesce(v_dest.pass_pct, s.default_pass_pct);

    begin
      insert into report_rows (stream_id, destination_id, run_id, row_date, identifier, orders, sales,
                               gross_commission, pass_pct, passed_commission, our_commission, row_hash, raw)
      values (s.id, v_dest.id, v_run, v_date, v_id, v_orders, v_sales, v_gross, v_pct,
              case when v_dest.id is null or v_pct is null then 0 else round(v_gross * v_pct / 100, 2) end,
              case when v_dest.id is null or v_pct is null then 0 else round(v_gross - v_gross * v_pct / 100, 2) end,
              v_hash, r);
      n_new := n_new + 1;
      if v_dest.id is null then
        n_unmapped := n_unmapped + 1;
        insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
        values (s.id, v_run, case when v_matches > 1 then 'ambiguous_id' else 'unmapped_id' end, v_id,
                case when v_id = '' then 'Row has no tracking ID'
                     when v_matches > 1 then 'This ID belongs to ' || v_matches || ' partners on this stream; fix the mapping'
                     else 'No partner has this ID on this stream' end, r);
      elsif v_pct is null then
        insert into report_qc_issues (stream_id, run_id, kind, identifier, detail, raw)
        values (s.id, v_run, 'no_pass_pct', v_id, 'Partner ' || v_dest.partner_name || ' has no commission % set', r);
      end if;
    exception when unique_violation then
      n_dup := n_dup + 1;
    end;
  end loop;

  update report_runs
     set status = 'done', rows_in = n_in, rows_new = n_new, rows_duplicate = n_dup,
         rows_unmapped = n_unmapped, rows_bad = n_bad, finished_at = now()
   where id = v_run;

  insert into events (type, source_module, payload, actor_id)
  values ('reporting.ingested', 'reporting',
          jsonb_build_object('stream_id', s.id, 'run_id', v_run, 'new', n_new, 'duplicate', n_dup, 'unmapped', n_unmapped), auth.uid());

  return jsonb_build_object('run_id', v_run, 'rows_in', n_in, 'rows_new', n_new, 'rows_duplicate', n_dup,
                            'rows_unmapped', n_unmapped, 'rows_bad', n_bad);
end $$;
revoke all on function report_ingest(uuid, jsonb, text, uuid, text) from public;
grant execute on function report_ingest(uuid, jsonb, text, uuid, text) to authenticated, anon;

-- Re-check unmapped rows after a partner or ID is added (applies the current % to rows with no partner yet).
create or replace function report_remap(p_stream uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_lead_or_admin() then raise exception 'Only a lead or admin can re-map rows.'; end if;
  with m as (
    select r.id, d.id as dest, coalesce(d.pass_pct, s.default_pass_pct) as pct, r.gross_commission g
      from report_rows r
      join report_streams s on s.id = r.stream_id
      join report_destinations d on d.stream_id = r.stream_id and d.active and r.identifier = any (d.identifiers)
     where r.stream_id = p_stream and r.destination_id is null
       and (select count(*) from report_destinations d2
             where d2.stream_id = r.stream_id and d2.active and r.identifier = any (d2.identifiers)) = 1
  )
  update report_rows r
     set destination_id = m.dest, pass_pct = m.pct,
         passed_commission = case when m.pct is null then 0 else round(m.g * m.pct / 100, 2) end,
         our_commission    = case when m.pct is null then 0 else round(m.g - m.g * m.pct / 100, 2) end
    from m where r.id = m.id;
  get diagnostics n = row_count;
  update report_qc_issues q set resolved = true
   where q.stream_id = p_stream and q.kind in ('unmapped_id', 'ambiguous_id') and not q.resolved
     and (select count(*) from report_destinations d where d.stream_id = p_stream and d.active and q.identifier = any (d.identifiers)) = 1;
  return n;
end $$;
revoke all on function report_remap(uuid) from public;
grant execute on function report_remap(uuid) to authenticated;

-- Write the month's numbers for a client into the Brain as observed facts (a person can verify later).
create or replace function report_push_to_brain(p_stream uuid) returns int language plpgsql security definer set search_path = public as $$
declare s report_streams; v_card uuid; k record; n int := 0; v_month text := to_char(current_date, 'Mon YYYY');
begin
  if not is_lead_or_admin() then raise exception 'Only a lead or admin can send to the Brain.'; end if;
  select * into s from report_streams where id = p_stream;
  select id into v_card from entity_cards where kind = 'brand' and name = s.client_name;
  if v_card is null then
    insert into entity_cards (kind, name, summary) values ('brand', s.client_name, 'Reporting client') returning id into v_card;
  end if;
  select * into k from v_report_stream_kpis where stream_id = p_stream;
  update entity_facts set valid_to = now()
   where entity_id = v_card and valid_to is null and label like s.sub_account || ' · %' and label like '%' || v_month;
  insert into entity_facts (entity_id, label, value, source_note) values
    (v_card, s.sub_account || ' · gross commission · ' || v_month, coalesce(k.mrr, 0)::text, 'Reporting module · observed · month to date'),
    (v_card, s.sub_account || ' · our commission · ' || v_month, coalesce(k.mrc, 0)::text, 'Reporting module · observed · month to date'),
    (v_card, s.sub_account || ' · orders · ' || v_month, coalesce(k.orders_mtd, 0)::text, 'Reporting module · observed · month to date');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function report_push_to_brain(uuid) from public;
grant execute on function report_push_to_brain(uuid) to authenticated;

-- ── KPI view (Business Snapshot): R = gross commission (revenue to us), C = what we keep ──────
-- WRR/WRC = last 7 days · MRR/MRC = month to date · DRR/DRC = month to date ÷ days passed
create or replace view v_report_stream_kpis with (security_invoker = true) as
select
  s.id as stream_id, s.client_name, s.sub_account, s.pipeline_type, s.live,
  coalesce(sum(r.gross_commission) filter (where r.row_date > current_date - 7), 0) as wrr,
  coalesce(sum(r.our_commission)   filter (where r.row_date > current_date - 7), 0) as wrc,
  coalesce(sum(r.gross_commission) filter (where r.row_date >= date_trunc('month', current_date)), 0) as mrr,
  coalesce(sum(r.our_commission)   filter (where r.row_date >= date_trunc('month', current_date)), 0) as mrc,
  round(coalesce(sum(r.gross_commission) filter (where r.row_date >= date_trunc('month', current_date)), 0)
        / extract(day from current_date), 2) as drr,
  round(coalesce(sum(r.our_commission) filter (where r.row_date >= date_trunc('month', current_date)), 0)
        / extract(day from current_date), 2) as drc,
  coalesce(sum(r.passed_commission) filter (where r.row_date >= date_trunc('month', current_date)), 0) as passed_mtd,
  coalesce(sum(r.orders) filter (where r.row_date >= date_trunc('month', current_date)), 0) as orders_mtd,
  coalesce(sum(r.sales)  filter (where r.row_date >= date_trunc('month', current_date)), 0) as sales_mtd,
  max(r.row_date) as last_data_date,
  (select max(started_at) from report_runs x where x.stream_id = s.id) as last_run_at,
  (select count(*) from report_qc_issues q where q.stream_id = s.id and not q.resolved) as open_issues,
  (select count(*) from report_destinations d where d.stream_id = s.id and d.active) as partners
from report_streams s
left join report_rows r on r.stream_id = s.id
group by s.id;

create or replace view v_report_partner_mtd with (security_invoker = true) as
select d.id as destination_id, d.stream_id, d.partner_name, d.pass_pct, d.active,
       coalesce(sum(r.orders), 0) as orders, coalesce(sum(r.sales), 0) as sales,
       coalesce(sum(r.gross_commission), 0) as gross, coalesce(sum(r.passed_commission), 0) as passed,
       coalesce(sum(r.our_commission), 0) as ours
  from report_destinations d
  left join report_rows r on r.destination_id = d.id and r.row_date >= date_trunc('month', current_date)
 group by d.id;

-- ── RLS ──────────────────────────────────────────────────────────────────────────────────────
alter table report_streams enable row level security;
alter table report_destinations enable row level security;
alter table report_commission_changes enable row level security;
alter table report_runs enable row level security;
alter table report_rows enable row level security;
alter table report_qc_issues enable row level security;

do $$ declare t text; begin
  foreach t in array array['report_streams','report_destinations','report_commission_changes','report_runs','report_rows','report_qc_issues'] loop
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('create policy %I on %I for select to authenticated using (true)', t || '_read', t);
  end loop;
end $$;

drop policy if exists report_streams_write on report_streams;
create policy report_streams_write on report_streams for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());
drop policy if exists report_destinations_write on report_destinations;
create policy report_destinations_write on report_destinations for all to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());
drop policy if exists report_qc_write on report_qc_issues;
create policy report_qc_write on report_qc_issues for update to authenticated
  using (is_lead_or_admin()) with check (is_lead_or_admin());

grant select on report_streams, report_destinations, report_commission_changes, report_runs, report_rows, report_qc_issues,
  v_report_stream_kpis, v_report_partner_mtd to authenticated;
grant insert, update, delete on report_streams, report_destinations to authenticated;
grant update on report_qc_issues to authenticated;

-- The ingest token is a secret: no one reads the column directly (leads/admins get it through report_stream_token).
revoke select on report_streams from authenticated;
grant select (id, client_name, sub_account, pipeline_type, source_label, source_url, how_it_runs, default_pass_pct, live,
              party_id, owner_actor_id, column_map, notes, created_by, created_at, updated_at) on report_streams to authenticated;
create or replace function report_stream_token(p_stream uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if not is_lead_or_admin() then raise exception 'Only a lead or admin can see the connection key.'; end if;
  select ingest_token into t from report_streams where id = p_stream;
  return t;
end $$;
revoke all on function report_stream_token(uuid) from public;
grant execute on function report_stream_token(uuid) to authenticated;

insert into tools (key, name, owner_name, description, sort_order)
values ('reporting', 'Central reporting', 'Arya + Hemant', 'Every client''s data through one pipeline to partners, the dashboard and the Brain', 15)
on conflict (key) do update set description = excluded.description, enabled = true;
