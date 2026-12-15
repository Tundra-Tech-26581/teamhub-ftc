-- Re-applied on every plan. Every object must start with chat_.

-- Spam protection and blocked words (uses the tab's settings, so it's rebuilt whenever they change in the wizard).
-- Runs after chat_messages_guard (triggers run in name order), so team_id is already set.
create or replace function chat_messages_spam() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f chat_filters;
begin
  if new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
  f := chat_filter_match(new.body, new.team_id);
  if f.id is not null and f.action = 'block' then
    raise exception 'That message has a word or phrase the moderators have blocked. Try saying it another way.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' and new.author is not null and not teamhub_can('chat.moderate', new.team_id) then
    if (select count(*) from chat_messages where author = new.author and created_at > now() - interval '1 minute') >= {{settings.maxPerMinute}} then
      raise exception 'You''re sending messages too fast. Wait a minute and try again.' using errcode = 'P0001';
    end if;
    if {{settings.blockRepeats}} and char_length(btrim(new.body)) > 0 and exists (
      select 1 from chat_messages
      where author = new.author and deleted_at is null and created_at > now() - interval '2 minutes'
        and chat_normalize(body) = chat_normalize(new.body)
    ) then
      raise exception 'You just sent that message.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists chat_messages_spam on chat_messages;
create trigger chat_messages_spam before insert or update on chat_messages for each row execute function chat_messages_spam();
alter table chat_channels enable row level security;
alter table chat_messages enable row level security;
alter table chat_history enable row level security;
alter table chat_reports enable row level security;
alter table chat_mutes enable row level security;
alter table chat_filters enable row level security;
alter table chat_reactions enable row level security;
alter table chat_typing enable row level security;
alter table chat_notify enable row level security;
-- chat_viewing has no policies: only chat_set_viewing and the notification trigger use it.
alter table chat_viewing enable row level security;

-- Voice calls rule from the tab's settings (see chat_voice_ticket and the voice server function).
create or replace function chat_voice_rule() returns text
language sql immutable set search_path = public as $$
  select {{settings.voiceAdultRule}}::text
$$;

-- Voice: everyone in the team sees who is in a call and the record of calls. Only the voice server function writes.
-- (Guarded so a database still on the version before voice, 008, can be planned.)
do $$
begin
  if to_regclass('public.chat_voice_presence') is null then return; end if;
  alter table chat_voice_presence enable row level security;
  alter table chat_voice_log enable row level security;
  create policy chat_voice_presence_read on chat_voice_presence for select to authenticated using (teamhub_in_team(team_id));
  create policy chat_voice_log_read on chat_voice_log for select to authenticated using (teamhub_in_team(team_id));
end $$;

-- Channels: everyone in the team sees every channel (there are no private channels).
create policy chat_channels_read on chat_channels for select to authenticated using (teamhub_in_team(team_id));
create policy chat_channels_insert on chat_channels for insert to authenticated
  with check (teamhub_can('chat.manage_channels', team_id) and created_by = (select auth.uid()));
create policy chat_channels_update on chat_channels for update to authenticated
  using (teamhub_can('chat.manage_channels', team_id)) with check (teamhub_can('chat.manage_channels', team_id));
-- No delete policy: channels are archived, never deleted, so the youth-protection record stays complete.

-- Messages: readable by the whole team. Sending goes through chat_can_post (permission, post mode, archived, mutes).
create policy chat_messages_read on chat_messages for select to authenticated using (teamhub_in_team(team_id));
create policy chat_messages_insert on chat_messages for insert to authenticated
  with check (author = (select auth.uid()) and chat_can_post(channel_id));
-- Authors edit their own text (the old text is kept). Deleting, pinning and moderation use the chat_ functions.
create policy chat_messages_update on chat_messages for update to authenticated
  using (author = (select auth.uid()) and deleted_at is null and teamhub_can('chat.post', team_id))
  with check (author = (select auth.uid()));
-- No delete policy: messages are soft-deleted by chat_delete_message.

-- History: mentors (chat.review) only. Written only by the database.
create policy chat_history_read on chat_history for select to authenticated using (teamhub_can('chat.review', team_id));

-- Reports: the reporter sees their own; moderators and reviewers see the team's. Written by chat_report_message.
create policy chat_reports_read on chat_reports for select to authenticated using (
  reported_by = (select auth.uid()) or teamhub_can('chat.moderate', team_id) or teamhub_can('chat.review', team_id)
);

-- Mutes: the muted person sees their own (so the app can say why they can't post); moderators see the team's.
create policy chat_mutes_read on chat_mutes for select to authenticated using (
  user_id = (select auth.uid()) or teamhub_can('chat.moderate', team_id)
);

-- Filters: only moderators see and change the list (so it isn't a list of words to try).
create policy chat_filters_read on chat_filters for select to authenticated using (teamhub_can('chat.moderate', team_id));
create policy chat_filters_insert on chat_filters for insert to authenticated
  with check (teamhub_can('chat.moderate', team_id) and created_by = (select auth.uid()));
create policy chat_filters_delete on chat_filters for delete to authenticated using (teamhub_can('chat.moderate', team_id));

-- Reactions: the whole team sees them. People add and remove their own; moderators can remove anyone's.
create policy chat_reactions_read on chat_reactions for select to authenticated using (teamhub_in_team(team_id));
create policy chat_reactions_insert on chat_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and chat_can_react(message_id));
create policy chat_reactions_delete on chat_reactions for delete to authenticated
  using (user_id = (select auth.uid()) or teamhub_can('chat.moderate', team_id));

-- Typing: the team sees who is typing; people can only mark themselves, and only where they could post.
create policy chat_typing_read on chat_typing for select to authenticated using (teamhub_in_team(team_id));
create policy chat_typing_insert on chat_typing for insert to authenticated
  with check (user_id = (select auth.uid()) and chat_can_post(channel_id));
create policy chat_typing_update on chat_typing for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and chat_can_post(channel_id));
create policy chat_typing_delete on chat_typing for delete to authenticated using (user_id = (select auth.uid()));

-- Notification levels: each person manages their own, for channels they can read.
create policy chat_notify_read on chat_notify for select to authenticated using (user_id = (select auth.uid()));
create policy chat_notify_insert on chat_notify for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from chat_channels c where c.id = channel_id and teamhub_in_team(c.team_id))
);
create policy chat_notify_update on chat_notify for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy chat_notify_delete on chat_notify for delete to authenticated using (user_id = (select auth.uid()));

-- Chat pictures are part of the youth-protection record: nobody can delete them from the website, not even the person
-- who sent them (the generated bucket rules would otherwise let owners delete their own files). This restrictive
-- policy is ANDed with those rules. Only admins can remove them, from Admin > Storage, to free space.
drop policy if exists chat_st_keep on storage.objects;
create policy chat_st_keep on storage.objects as restrictive for delete to authenticated using (bucket_id <> 'chat' or teamhub_is_admin());

revoke execute on function chat_is_muted(uuid, uuid) from public, anon;
revoke execute on function chat_can_post(uuid) from public, anon;
revoke execute on function chat_can_react(uuid) from public, anon;
revoke execute on function chat_readers(uuid) from public, anon, authenticated;
revoke execute on function chat_notify_level(uuid, uuid) from public, anon, authenticated;
revoke execute on function chat_filter_match(text, uuid) from public, anon, authenticated;
revoke execute on function chat_delete_message(uuid), chat_set_pinned(uuid, boolean), chat_report_message(uuid, text),
  chat_resolve_report(uuid), chat_mute(uuid, uuid, int, text), chat_unmute(uuid, uuid) from public, anon;
revoke execute on function chat_set_viewing(uuid), chat_mark_read(uuid) from public, anon;
revoke execute on function chat_skip_if_viewing() from public, anon, authenticated;
do $$
begin
  if to_regclass('public.chat_voice_presence') is null then return; end if; -- voice (008) not applied yet
  revoke execute on function chat_is_adult(uuid), chat_voice_ticket(uuid) from public, anon;
end $$;

-- Read receipts and status (009). Guarded so a database still on 008 can be planned.
do $$
begin
  if to_regclass('public.chat_reads') is null then return; end if;
  alter table chat_reads enable row level security;
  alter table chat_presence enable row level security;
  -- Everyone who can see the channel sees how far others have read it.
  create policy chat_reads_read on chat_reads for select to authenticated using (teamhub_in_team(team_id));
  -- Your own status always; others' unless they're invisible. Program-wide, signed-in members only.
  create policy chat_presence_read on chat_presence for select to authenticated
    using (user_id = (select auth.uid()) or (status <> 'invisible' and teamhub_is_active()));
  revoke execute on function chat_set_read(uuid, timestamptz), chat_set_presence(text), chat_set_status(text) from public, anon;
end $$;

