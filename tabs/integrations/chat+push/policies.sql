-- Do not disturb pauses phone notifications (Tundra Tech customization, see CUSTOMIZATIONS.md). Uses its own pause
-- ('chat-status'), so a pause someone set in the Notifications panel stays as it is. Re-applied on every update, after
-- both tabs' tables exist (guarded for a database that hasn't got them yet).
create or replace function ix_chatpush_on_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'dnd' then
    insert into push_quiet (user_id, source, until) values (new.user_id, 'chat-status', null)
    on conflict (user_id, source) do update set until = null;
  else
    delete from push_quiet where user_id = new.user_id and source = 'chat-status';
  end if;
  return null;
end $$;
do $$
begin
  if to_regclass('public.chat_presence') is null or to_regclass('public.push_quiet') is null then return; end if;
  drop trigger if exists ix_chatpush_status on chat_presence;
  create trigger ix_chatpush_status after insert or update of status on chat_presence
    for each row execute function ix_chatpush_on_status();
end $$;
revoke execute on function ix_chatpush_on_status() from public, anon, authenticated;
