alter table ix_annchat_feeds enable row level security;
-- Everyone who can see the channel can see that it receives announcements; channel managers switch it on and off.
create policy ix_annchat_feeds_read on ix_annchat_feeds for select to authenticated
  using (exists (select 1 from chat_channels c where c.id = channel_id and teamhub_in_team(c.team_id)));
create policy ix_annchat_feeds_insert on ix_annchat_feeds for insert to authenticated
  with check (created_by = (select auth.uid()) and exists (select 1 from chat_channels c where c.id = channel_id and teamhub_can('chat.manage_channels', c.team_id)));
create policy ix_annchat_feeds_delete on ix_annchat_feeds for delete to authenticated
  using (exists (select 1 from chat_channels c where c.id = channel_id and teamhub_can('chat.manage_channels', c.team_id)));
