-- 0015 — Reporting data goes into the Second Brain by itself after every daily run (Sayan sir, point 3).
-- Before: someone had to press "Send to Brain". Now the runner does it for each client sheet that ran OK.
-- Facts per client account (this month): gross, ours, orders, sales, and what each vendor gets.

create or replace function report_brain_sync(p_stream uuid) returns int
language plpgsql security definer set search_path = public as $$
declare s report_streams; v_card uuid; k record; d record; n int := 0; m int; v_month text := to_char(current_date, 'Mon YYYY');
begin
  select * into s from report_streams where id = p_stream;
  if s.id is null then return 0; end if;
  select id into v_card from entity_cards where kind = 'brand' and name = s.client_name;
  if v_card is null then
    insert into entity_cards (kind, name, summary) values ('brand', s.client_name, 'Reporting client') returning id into v_card;
  end if;
  select * into k from v_report_stream_kpis where stream_id = p_stream;

  -- close this month's old facts for this account, then write fresh ones
  update entity_facts set valid_to = now()
   where entity_id = v_card and valid_to is null
     and label like coalesce(nullif(s.sub_account, ''), s.client_name) || ' · %' and label like '%' || v_month;

  insert into entity_facts (entity_id, label, value, source_note) values
    (v_card, coalesce(nullif(s.sub_account, ''), s.client_name) || ' · gross commission · ' || v_month, coalesce(k.mrr, 0)::text, 'Reporting · observed · month to date'),
    (v_card, coalesce(nullif(s.sub_account, ''), s.client_name) || ' · our commission · ' || v_month, coalesce(k.mrc, 0)::text, 'Reporting · observed · month to date'),
    (v_card, coalesce(nullif(s.sub_account, ''), s.client_name) || ' · orders · ' || v_month, coalesce(k.orders_mtd, 0)::text, 'Reporting · observed · month to date'),
    (v_card, coalesce(nullif(s.sub_account, ''), s.client_name) || ' · sales · ' || v_month, coalesce(k.sales_mtd, 0)::text, 'Reporting · observed · month to date');
  get diagnostics n = row_count;

  for d in select * from v_report_partner_mtd where stream_id = p_stream and active and gross > 0 loop
    insert into entity_facts (entity_id, label, value, source_note)
    values (v_card, coalesce(nullif(s.sub_account, ''), s.client_name) || ' · vendor ' || d.partner_name || ' gets · ' || v_month,
            d.passed::text, 'Reporting · observed · month to date · ' || coalesce(d.pass_pct::text || '% of our share', '% not set'));
    get diagnostics m = row_count; n := n + m;
  end loop;
  return n;
end $$;
revoke all on function report_brain_sync(uuid) from public;

-- button on the account page: same sync, lead/admin only
create or replace function report_push_to_brain(p_stream uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_lead_or_admin() then raise exception 'Only a lead or admin can send to the Brain.'; end if;
  return report_brain_sync(p_stream);
end $$;
revoke all on function report_push_to_brain(uuid) from public;
grant execute on function report_push_to_brain(uuid) to authenticated;

-- runner: after a client sheet runs OK, sync it to the Brain
create or replace function report_runner_done(p_key uuid, p_stream uuid, p_dest uuid,
                                              p_status text, p_rows int default null, p_detail text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  if p_status not in ('ok', 'error') then raise exception 'status must be ok or error'; end if;
  insert into report_delivery_log (stream_id, destination_id, status, rows_written, detail)
  values (p_stream, p_dest, p_status, p_rows, left(coalesce(p_detail, ''), 1000));
  if p_dest is not null then
    update report_destinations
       set last_delivered_at = now(), last_status = p_status, last_rows = p_rows,
           last_error = case when p_status = 'error' then left(coalesce(p_detail, ''), 500) else '' end
     where id = p_dest;
  elsif p_stream is not null then
    update report_streams
       set last_run_at = now(), last_run_status = p_status,
           last_run_error = case when p_status = 'error' then left(coalesce(p_detail, ''), 500) else '' end
     where id = p_stream;
    if p_status = 'ok' then
      begin
        perform report_brain_sync(p_stream);
      exception when others then
        insert into report_delivery_log (stream_id, status, detail) values (p_stream, 'error', 'Brain sync: ' || sqlerrm);
      end;
    end if;
  end if;
end $$;
revoke all on function report_runner_done(uuid, uuid, uuid, text, int, text) from public;
grant execute on function report_runner_done(uuid, uuid, uuid, text, int, text) to anon, authenticated;
