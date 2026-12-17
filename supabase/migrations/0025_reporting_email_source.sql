-- 0025 — New source: "Email attachment" (Guvi on Zoho, Hypd SF on UpPromote, …).
-- The client's report arrives by email every day (scheduled export). The runner finds the newest
-- matching email in its Gmail, reads the CSV attachment and treats it like a client sheet.
-- No login, no captcha. If the file has no commission column, af_rate is used as "₹ per row / lead".

alter table report_streams add column if not exists email_query text not null default '';

create or replace function report_runner_config(p_key uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform report_check_runner(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'client', s.client_name, 'account', s.sub_account,
      'source_url', s.source_url, 'source_tab', s.source_tab,
      'columns', s.column_map, 'client_share_pct', s.client_share_pct,
      'token', s.ingest_token, 'run_hour', s.run_hour,
      'email_query', nullif(s.email_query, ''), 'rate', s.af_rate,
      'af', case when s.af_app_id <> '' then jsonb_build_object(
              'app_id', s.af_app_id, 'events', to_jsonb(s.af_events), 'campaigns', s.af_campaigns,
              'reattr', s.af_reattr, 'count_by', s.af_count_by, 'rate', s.af_rate, 'sales_rate', s.af_sales_rate)
            end,
      'vendors', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.partner_name, 'ids', to_jsonb(d.identifiers),
          'pct', d.pass_pct, 'sheet_url', d.dest_sheet_url, 'tab', d.dest_tab))
        from report_destinations d where d.stream_id = s.id and d.active), '[]'::jsonb)
    ) order by s.client_name, s.sub_account)
    from report_streams s
    where s.live and (s.source_url <> '' or s.af_app_id <> '' or s.email_query <> '')), '[]'::jsonb);
end $$;

-- report_streams has column-level SELECT (the ingest token stays secret): open the new columns
grant select (email_query, run_now_at) on report_streams to authenticated;
