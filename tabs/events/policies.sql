alter table evt_notes enable row level security;
create policy evt_notes_read on evt_notes for select to authenticated using (teamhub_in_team(team_id));
create policy evt_notes_write on evt_notes for all to authenticated
  using (teamhub_can('events.notes', team_id)) with check (teamhub_can('events.notes', team_id));

-- Signed-up events: everyone in the program can see them (the whole program's timeline uses them); people with
-- events.signups add and remove their team's. Calendar-made rows are managed by the calendar integration.
-- (Guarded so a database still on the previous version of this tab can be planned; the table comes in 002.)
do $$
begin
  if to_regclass('public.evt_signups') is null then return; end if;
  alter table evt_signups enable row level security;
  create policy evt_signups_read on evt_signups for select to authenticated using (teamhub_in_team(null));
  create policy evt_signups_add on evt_signups for insert to authenticated
    with check (teamhub_can('events.signups', team_id) and added_by = auth.uid() and source = 'manual');
  create policy evt_signups_remove on evt_signups for delete to authenticated
    using (teamhub_can('events.signups', team_id) and source = 'manual');
end $$;
