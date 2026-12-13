-- Scouting data is internal to the program (never public).
alter table sct_templates enable row level security;
alter table sct_entries enable row level security;
alter table sct_picklist enable row level security;

create policy sct_templates_read on sct_templates for select to authenticated using (teamhub_is_active());
create policy sct_templates_write on sct_templates for all to authenticated
  using (teamhub_can('scouting.manage_template', null)) with check (teamhub_can('scouting.manage_template', null));

create policy sct_entries_read on sct_entries for select to authenticated using (teamhub_is_active());
create policy sct_entries_insert on sct_entries for insert to authenticated
  with check (teamhub_can('scouting.scout', null) and scout = (select auth.uid()));
create policy sct_entries_update on sct_entries for update to authenticated
  using (scout = (select auth.uid()) or teamhub_can('scouting.delete_entries', null))
  with check (scout = (select auth.uid()) or teamhub_can('scouting.delete_entries', null));
create policy sct_entries_delete on sct_entries for delete to authenticated
  using (scout = (select auth.uid()) or teamhub_can('scouting.delete_entries', null));

create policy sct_picklist_read on sct_picklist for select to authenticated using (teamhub_in_team(team_id));
create policy sct_picklist_insert on sct_picklist for insert to authenticated with check (teamhub_can('scouting.manage_picklist', team_id));
create policy sct_picklist_update on sct_picklist for update to authenticated
  using (teamhub_can('scouting.manage_picklist', team_id)) with check (teamhub_can('scouting.manage_picklist', team_id));
create policy sct_picklist_delete on sct_picklist for delete to authenticated using (teamhub_is_admin());

alter table sct_events enable row level security;
create policy sct_events_read on sct_events for select to authenticated using (teamhub_is_active());
create policy sct_events_insert on sct_events for insert to authenticated with check (teamhub_can('scouting.scout', null));
create policy sct_events_update on sct_events for update to authenticated
  using (teamhub_can('scouting.scout', null)) with check (teamhub_can('scouting.scout', null));
-- Past event data is kept; only admins delete it.
create policy sct_events_delete on sct_events for delete to authenticated using (teamhub_is_admin());

-- Match notifications already sent (written only by the every-minute job).
-- (Guarded so a database still on the previous version of this tab can be planned; these come in 005.)
do $$
begin
  if to_regclass('public.sct_alerts') is null then return; end if;
  alter table sct_alerts enable row level security;
  create policy sct_alerts_read on sct_alerts for select to authenticated using (teamhub_is_active());
  revoke execute on function sct_send_match_alerts(int, int) from public, anon, authenticated;
  revoke execute on function sct_alert_text(text) from public, anon, authenticated;
end $$;

-- FTCScout rank requests waiting for an answer (written only by the server; admins can look).
do $$
begin
  if to_regclass('public.sct_rank_requests') is null then return; end if;
  alter table sct_rank_requests enable row level security;
  create policy sct_rank_requests_read on sct_rank_requests for select to authenticated using (teamhub_is_admin());
  revoke execute on function sct_rank_request() from public, anon, authenticated;
  revoke execute on function sct_rank_collect() from public, anon, authenticated;
  revoke execute on function sct_apply_ranks(text, text, jsonb) from public, anon, authenticated;
end $$;

-- Copying scouting between events: anyone who can scout (checked inside the function).
do $$
begin
  if to_regprocedure('public.sct_copy_entries(text, text, boolean, boolean, int[])') is null then return; end if;
  revoke execute on function sct_copy_entries(text, text, boolean, boolean, int[]) from public, anon;
end $$;

-- League ranks (FIRST's API and the scoreboard). Written only by the server and the functions below.
do $$
begin
  if to_regclass('public.sct_league_ranks') is null then return; end if;
  alter table sct_team_leagues enable row level security;
  alter table sct_league_ranks enable row level security;
  alter table sct_league_typed enable row level security;
  alter table sct_api_requests enable row level security;
  create policy sct_team_leagues_read on sct_team_leagues for select to authenticated using (teamhub_is_active());
  create policy sct_league_ranks_read on sct_league_ranks for select to authenticated using (teamhub_is_active());
  create policy sct_league_typed_read on sct_league_typed for select to authenticated using (teamhub_is_active());
  create policy sct_api_requests_read on sct_api_requests for select to authenticated using (teamhub_is_admin());
  revoke execute on function sct_league_request() from public, anon, authenticated;
  revoke execute on function sct_league_collect() from public, anon, authenticated;
  revoke execute on function sct_apply_team_events(text, int, jsonb) from public, anon, authenticated;
  revoke execute on function sct_apply_league_ranks(text, text, text, jsonb) from public, anon, authenticated;
  revoke execute on function sct_notify_league(int, int, int, text) from public, anon, authenticated;
  revoke execute on function sct_api_note(text) from public, anon, authenticated;
  revoke execute on function sct_set_ftc_api_key(text, text) from public, anon;
  revoke execute on function sct_type_league_rank(int, int, text) from public, anon;
end $$;

-- Shorter notifications and the faster league sync (009): server only, except the admin "check now" and status.
do $$
begin
  if to_regprocedure('public.sct_push_text(text, text)') is null then return; end if;
  revoke execute on function sct_push_text(text, text) from public, anon, authenticated;
  revoke execute on function sct_ftc_get(text, text, int, text, text) from public, anon, authenticated;
  revoke execute on function sct_apply_league_ranks_checked(text, text, text, jsonb) from public, anon, authenticated;
  revoke execute on function sct_league_sync_now() from public, anon;
  revoke execute on function sct_league_status() from public, anon;
end $$;
