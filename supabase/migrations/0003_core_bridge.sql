-- ============================================================================
-- Parivestra OS — bridge between Core and Brain
-- Run AFTER 0002_brain_feedback.sql. Safe to re-run.
--
-- 1. current_role_name(): Brain's RLS reads a `role_name` JWT claim. That needs
--    a Supabase auth hook. Instead we fall back to profiles.role, so it works
--    out of the box. If a hook is added later, the claim still wins.
-- 2. Brain dashboard views run with the caller's permissions (security_invoker),
--    so a member only sees their own scores — the rule Brain's RLS intends.
-- ============================================================================

create or replace function current_role_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role_name', ''),
    (select role::text from profiles where id = auth.uid() and is_active),
    'member'
  );
$$;

alter view v_actor_performance  set (security_invoker = true);
alter view v_open_expectations  set (security_invoker = true);
alter view v_actor_bias         set (security_invoker = true);
alter view v_insight_summary    set (security_invoker = true);
