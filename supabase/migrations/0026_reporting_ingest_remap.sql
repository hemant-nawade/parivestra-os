-- 0026 — Arya's portal-helper feedback (18 Dec):
--   1) report_ingest now returns unmapped_ids (which IDs still have no vendor; first 50)
--   2) re-sending a file now maps rows that were unmapped before (after the vendor ID was added),
--      so the helper can just send again; "Re-check unknown IDs" keeps working too.

create or replace function report_remap_rows(p_stream uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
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
revoke all on function report_remap_rows(uuid) from public;   -- internal: called by report_ingest / report_remap only

create or replace function report_remap(p_stream uuid) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not report_can_see(p_stream) then raise exception 'You do not have access to this account.'; end if;
  return report_remap_rows(p_stream);
end $$;

CREATE OR REPLACE FUNCTION public.report_ingest(p_stream uuid, p_rows jsonb, p_source text DEFAULT 'upload'::text, p_token uuid DEFAULT NULL::uuid, p_file text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s report_streams; v_run uuid; r jsonb; v_id text; v_date date; v_dest report_destinations;
  v_gross numeric; v_orders numeric; v_sales numeric; v_pct numeric; v_hash text;
  v_matches int; v_ids text[] := '{}'; v_still text[]; n_remapped int := 0; n_in int := 0; n_new int := 0; n_dup int := 0; n_unmapped int := 0; n_bad int := 0;
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null then raise exception 'stream not found'; end if;
  if p_token is not null then
    if p_token <> s.ingest_token then raise exception 'invalid ingest token'; end if;
  elsif not report_can_see(p_stream) then
    raise exception 'You do not have access to this account.';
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
    if v_id <> '' and not (v_id = any (v_ids)) and array_length(v_ids, 1) is distinct from 500 then v_ids := v_ids || v_id; end if;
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
    -- our share of the client's commission (e.g. Hypd 70%)
    v_gross := round(v_gross * coalesce(s.client_share_pct, 100) / 100, 2);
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

  -- Rows sent earlier with an ID that now belongs to a vendor get mapped now (re-sending a file fixes them)
  n_remapped := report_remap_rows(s.id);
  select coalesce(array_agg(distinct identifier order by identifier), '{}') into v_still
    from (select identifier from report_rows
           where stream_id = s.id and destination_id is null and identifier = any (v_ids) limit 1000) x;
  n_unmapped := (select count(*) from report_rows where run_id = v_run and destination_id is null);

  update report_runs
     set status = 'done', rows_in = n_in, rows_new = n_new, rows_duplicate = n_dup,
         rows_unmapped = n_unmapped, rows_bad = n_bad, finished_at = now()
   where id = v_run;

  insert into events (type, source_module, payload, actor_id)
  values ('reporting.ingested', 'reporting',
          jsonb_build_object('stream_id', s.id, 'run_id', v_run, 'new', n_new, 'duplicate', n_dup, 'unmapped', n_unmapped), auth.uid());

  return jsonb_build_object('run_id', v_run, 'rows_in', n_in, 'rows_new', n_new, 'rows_duplicate', n_dup,
                            'rows_unmapped', n_unmapped, 'rows_bad', n_bad, 'rows_remapped', n_remapped,
                            'unmapped_ids', to_jsonb(v_still[1:50]));
end $function$;
