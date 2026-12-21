-- 0028 — "Fetch now" (login) button for portal accounts (Krishna sir, 21 Dec).
-- The website marks the account; the portal helper (on a team PC / VPS) polls with the account's
-- ingest token, opens the portal, the person solves the captcha if asked, and the helper reports back.
-- No captcha is bypassed: a human solves it, only when the saved login has expired.

alter table report_streams add column if not exists portal_key text not null default '';
alter table report_streams add column if not exists fetch_requested_at timestamptz;
alter table report_streams add column if not exists fetch_status text not null default '';   -- requested | running | need_login | ok | error
alter table report_streams add column if not exists fetch_msg text not null default '';
alter table report_streams add column if not exists fetch_at timestamptz;
alter table report_streams add column if not exists helper_seen_at timestamptz;

grant select (portal_key, fetch_requested_at, fetch_status, fetch_msg, fetch_at, helper_seen_at) on report_streams to authenticated;

-- Website button "Fetch now"
create or replace function report_request_fetch(p_stream uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not report_can_see(p_stream) then raise exception 'You do not have access to this account.'; end if;
  if coalesce((select portal_key from report_streams where id = p_stream), '') = '' then
    raise exception 'This account has no portal helper. Press Edit and set "Portal helper".';
  end if;
  update report_streams set fetch_requested_at = now(), fetch_status = 'requested', fetch_msg = '', fetch_at = now()
   where id = p_stream;
end $$;
revoke all on function report_request_fetch(uuid) from public;
grant execute on function report_request_fetch(uuid) to authenticated;

-- Helper asks "anything for me?" (every ~20 s). Takes the request in one step so it never runs twice.
create or replace function report_helper_poll(p_stream uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s report_streams%rowtype; wanted boolean := false;
begin
  select * into s from report_streams where id = p_stream;
  if not found or s.ingest_token is null or p_token is null or p_token <> s.ingest_token then
    raise exception 'invalid ingest token';
  end if;
  if s.fetch_requested_at is not null then
    wanted := true;
    update report_streams set fetch_requested_at = null, fetch_status = 'running', fetch_msg = 'Helper started', fetch_at = now(),
           helper_seen_at = now() where id = p_stream;
  else
    update report_streams set helper_seen_at = now() where id = p_stream;
  end if;
  return jsonb_build_object('fetch', wanted, 'portal', s.portal_key);
end $$;
revoke all on function report_helper_poll(uuid, uuid) from public;
grant execute on function report_helper_poll(uuid, uuid) to anon, authenticated;

-- Helper tells the website what is happening ("need_login" = please solve the captcha on the helper PC)
create or replace function report_helper_status(p_stream uuid, p_token uuid, p_status text, p_msg text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s report_streams%rowtype;
begin
  select * into s from report_streams where id = p_stream;
  if not found or s.ingest_token is null or p_token is null or p_token <> s.ingest_token then
    raise exception 'invalid ingest token';
  end if;
  if p_status not in ('running', 'need_login', 'ok', 'error') then raise exception 'bad status'; end if;
  update report_streams set fetch_status = p_status, fetch_msg = left(coalesce(p_msg, ''), 300), fetch_at = now(),
         helper_seen_at = now() where id = p_stream;
end $$;
revoke all on function report_helper_status(uuid, uuid, text, text) from public;
grant execute on function report_helper_status(uuid, uuid, text, text) to anon, authenticated;
