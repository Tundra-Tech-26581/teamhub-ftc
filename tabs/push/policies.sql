-- Re-applied on every plan. Every object must start with push_.
alter table push_subscriptions enable row level security;
alter table push_vapid enable row level security;

-- People see and remove their own devices. Adding goes through push_register (one person per device).
create policy push_subscriptions_read on push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy push_subscriptions_delete on push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));
-- Preferences: each person reads and changes only their own.
-- (Guarded so a database still on the version before 002 can be planned.)
do $$
begin
  if to_regclass('public.push_prefs') is null then return; end if;
  alter table push_prefs enable row level security;
  create policy push_prefs_read on push_prefs for select to authenticated using (user_id = (select auth.uid()));
  create policy push_prefs_insert on push_prefs for insert to authenticated with check (user_id = (select auth.uid()));
  create policy push_prefs_update on push_prefs for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  create policy push_prefs_delete on push_prefs for delete to authenticated using (user_id = (select auth.uid()));
end $$;
-- push_vapid has no policies: only the push function (service role) can use it.
revoke all on push_vapid from anon, authenticated;

revoke execute on function push_public_key(), push_register(text, text, text, text), push_unregister(text), push_test(), push_stats() from public, anon;

-- Pausing phone notifications (003): each person sees and changes only their own pause.
-- (Guarded so a database still on the version before 003 can be planned.)
do $$
begin
  if to_regclass('public.push_quiet') is null then return; end if;
  alter table push_quiet enable row level security;
  create policy push_quiet_read on push_quiet for select to authenticated using (user_id = (select auth.uid()));
  create policy push_quiet_insert on push_quiet for insert to authenticated with check (user_id = (select auth.uid()) and source = 'self');
  create policy push_quiet_update on push_quiet for update to authenticated
    using (user_id = (select auth.uid()) and source = 'self') with check (user_id = (select auth.uid()) and source = 'self');
  create policy push_quiet_delete on push_quiet for delete to authenticated using (user_id = (select auth.uid()) and source = 'self');
  revoke execute on function push_is_quiet(uuid) from public, anon, authenticated;
end $$;

