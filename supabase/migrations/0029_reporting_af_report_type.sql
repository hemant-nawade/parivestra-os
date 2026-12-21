-- 0029 — AppsFlyer report type per account (Krishna sir, 21 Dec):
--   aggregated = the "partners by date" report (default, what runs today)
--   raw        = raw data: in-app events, one row per event (media source, campaign, event time)
--   p360       = Protect360 raw report: in-app events that AppsFlyer blocked as fraud
-- The campaign-name filter (af_campaigns) and the vendor PID filter work the same for all three.

alter table report_streams add column if not exists af_report_type text not null default 'aggregated';
alter table report_streams drop constraint if exists report_streams_af_report_type_chk;
alter table report_streams add constraint report_streams_af_report_type_chk check (af_report_type in ('aggregated', 'raw', 'p360'));
grant select (af_report_type) on report_streams to authenticated;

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
              'reattr', s.af_reattr, 'count_by', s.af_count_by, 'rate', s.af_rate, 'sales_rate', s.af_sales_rate,
              'report_type', s.af_report_type)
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
