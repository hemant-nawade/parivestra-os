-- 0023 — "Send now" goes out at once (Krishna sir / team, 16 Dec): the website pings the runner's web-app link.
-- The link only makes the runner send emails already queued with "Send now", so it holds no secret;
-- the 5-minute check stays as a backup.

alter table report_runner add column if not exists mail_now_url text not null default '';

create or replace function report_mail_now_url() returns text
language sql stable security definer set search_path = public as $$
  select mail_now_url from report_runner limit 1
$$;
revoke all on function report_mail_now_url() from public;
grant execute on function report_mail_now_url() to authenticated;

create or replace function report_set_mail_now_url(p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only the admin can change this.'; end if;
  p_url := trim(coalesce(p_url, ''));
  if p_url <> '' and p_url !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$' then
    raise exception 'Paste the Web app URL from Apps Script (starts with https://script.google.com/macros/s/ and ends with /exec).';
  end if;
  update report_runner set mail_now_url = p_url where id = true;  -- Supabase blocks UPDATE without WHERE
end $$;
revoke all on function report_set_mail_now_url(text) from public;
grant execute on function report_set_mail_now_url(text) to authenticated;
