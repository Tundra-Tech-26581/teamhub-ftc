alter table drv_fields enable row level security;
alter table drv_runs enable row level security;
create policy drv_fields_read on drv_fields for select to authenticated using (teamhub_is_active());
create policy drv_fields_write on drv_fields for update to authenticated
  using (teamhub_can('driver-practice.manage_fields', null)) with check (teamhub_can('driver-practice.manage_fields', null));
create policy drv_runs_read on drv_runs for select to authenticated using (teamhub_in_team(team_id));
create policy drv_runs_insert on drv_runs for insert to authenticated
  with check (teamhub_can('driver-practice.log', team_id) and created_by = (select auth.uid()));
create policy drv_runs_change on drv_runs for update to authenticated
  using (created_by = (select auth.uid()) or teamhub_can('driver-practice.manage_fields', team_id)) with check (teamhub_can('driver-practice.log', team_id) or teamhub_can('driver-practice.manage_fields', team_id));
create policy drv_runs_delete on drv_runs for delete to authenticated
  using (created_by = (select auth.uid()) or teamhub_can('driver-practice.manage_fields', team_id));

-- Live practice scoring (Tundra Tech customization). Rules: everyone reads; anyone allowed (default: everyone) edits.
-- Rule sets are never deleted from the app, only archived, so old runs can still show where their points came from.
-- (Guarded so a database still on the previous version of this tab can be planned; these come in 002.)
do $$
begin
  if to_regclass('public.drv_matches') is null then return; end if;
  alter table drv_rulesets enable row level security;
  alter table drv_ruleset_history enable row level security;
  alter table drv_matches enable row level security;
  create policy drv_rulesets_read on drv_rulesets for select to authenticated using (teamhub_is_active());
  create policy drv_rulesets_insert on drv_rulesets for insert to authenticated
    with check (teamhub_can('driver-practice.edit_rules', null));
  create policy drv_rulesets_update on drv_rulesets for update to authenticated
    using (teamhub_can('driver-practice.edit_rules', null)) with check (teamhub_can('driver-practice.edit_rules', null));
  -- Versions are written only by the rule set's trigger.
  create policy drv_ruleset_history_read on drv_ruleset_history for select to authenticated using (teamhub_is_active());
  -- Matches: anyone who can log runs can run and score one for their team; the TV reads it as any team member.
  create policy drv_matches_read on drv_matches for select to authenticated using (teamhub_in_team(team_id));
  create policy drv_matches_insert on drv_matches for insert to authenticated
    with check (teamhub_can('driver-practice.log', team_id) and created_by = (select auth.uid()));
  create policy drv_matches_update on drv_matches for update to authenticated
    using (teamhub_can('driver-practice.log', team_id)) with check (teamhub_can('driver-practice.log', team_id));
  create policy drv_matches_delete on drv_matches for delete to authenticated
    using (created_by = (select auth.uid()) or teamhub_can('driver-practice.manage_fields', team_id));
end $$;
