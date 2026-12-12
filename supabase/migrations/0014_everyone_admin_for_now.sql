-- 0014 — For now everyone gets full access (Krishna sir, 12 Dec: "access baad mein dekhenge").
-- To bring roles back later: set new signups to 'member' in handle_new_user and change people on Team & AI.

update profiles set role = 'admin' where role <> 'admin';

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1));
begin
  insert into profiles (id, full_name, email, role)
  values (new.id, v_name, new.email, 'admin')
  on conflict (id) do nothing;

  insert into actors (id, kind, display_name, profile_id)
  values (new.id, 'person', v_name, new.id)
  on conflict (id) do update set profile_id = excluded.profile_id;

  return new;
end $$;
