-- Pictures in messages (screenshots, photos of the robot). Up to 4 per message, compressed in the browser and stored in
-- the private "chat" bucket at <team id or "program">/<message id>/<file>. Expand-only: new columns and replaced functions.
alter table chat_messages add column if not exists images text[] not null default '{}';
alter table chat_messages add constraint chat_messages_images_max check (cardinality(images) <= 4);
alter table chat_history add column if not exists images text[] not null default '{}';

-- Same rules as before, plus: a message needs text or a picture, pictures must be stored under the message's own
-- folder (so nobody can point at someone else's file), and pictures can't be swapped when editing.
create or replace function chat_messages_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  p text;
begin
  if tg_op = 'INSERT' then
    new.team_id := (select team_id from chat_channels where id = new.channel_id);
    if current_user in ('authenticated', 'anon') then
      new.pinned := false;
      new.edited_at := null;
      new.deleted_at := null;
      new.deleted_by := null;
      new.created_at := now();
      foreach p in array coalesce(new.images, '{}') loop
        if not starts_with(p, coalesce(new.team_id::text, 'program') || '/' || new.id || '/') or p like '%..%' then
          raise exception 'That picture wasn''t uploaded for this message';
        end if;
      end loop;
    end if;
    if char_length(btrim(new.body)) = 0 and cardinality(coalesce(new.images, '{}')) = 0 then raise exception 'Type a message first'; end if;
    return new;
  end if;
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if old.deleted_at is not null then raise exception 'This message was deleted'; end if;
  new.images := old.images;
  if char_length(btrim(new.body)) = 0 and cardinality(new.images) = 0 then raise exception 'Type a message first'; end if;
  new.channel_id := old.channel_id;
  new.team_id := old.team_id;
  new.reply_to := old.reply_to;
  new.pinned := old.pinned;
  new.created_at := old.created_at;
  new.deleted_at := old.deleted_at;
  new.deleted_by := old.deleted_by;
  new.edited_at := case when new.body is distinct from old.body then now() else old.edited_at end;
  return new;
end $$;

-- Deleting also hides the pictures. The files are kept, and their paths go into the mentors' record with the text.
create or replace function chat_delete_message(p_message uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  m chat_messages;
begin
  select * into m from chat_messages where id = p_message;
  if not found or m.deleted_at is not null then return; end if;
  if not teamhub_in_team(m.team_id) then raise exception 'Not allowed'; end if;
  if not (
    (m.author = auth.uid() and teamhub_can('chat.post', m.team_id))
    or teamhub_can('chat.moderate', m.team_id)
  ) then
    raise exception 'Only the author or a moderator can delete this message';
  end if;
  insert into chat_history (message_id, team_id, action, body, images, done_by) values (m.id, m.team_id, 'deleted', m.body, m.images, auth.uid());
  update chat_messages set body = '', images = '{}', pinned = false, deleted_at = now(), deleted_by = auth.uid() where id = m.id;
  update chat_reports set resolved_by = auth.uid(), resolved_at = now() where message_id = m.id and resolved_at is null;
end $$;
