-- 0024 — "Run now" button per account on Setup (Krishna sir, 16 Dec): no need to open Apps Script.
-- The website marks the account; the runner's web-app link (or its 5-minute check) runs it right away.

alter table report_streams add column if not exists run_now_at timestamptz;

create or replace function report_request_run(p_stream uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not report_can_see(p_stream) then raise exception 'You do not have access to this account.'; end if;
  update report_streams set run_now_at = now() where id = p_stream;
end $$;
revoke all on function report_request_run(uuid) from public;
grant execute on function report_request_run(uuid) to authenticated;

-- Runner takes the waiting "Run now" accounts and clears them in one step (so nothing runs twice)
create or replace function report_take_run_requests(p_key uuid) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  perform report_check_runner(p_key);
  with t as (update report_streams set run_now_at = null where run_now_at is not null returning id)
  select coalesce(array_agg(id), '{}') into ids from t;
  return ids;
end $$;
revoke all on function report_take_run_requests(uuid) from public;
grant execute on function report_take_run_requests(uuid) to anon, authenticated;
