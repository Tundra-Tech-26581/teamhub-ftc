-- Chat channels that receive new announcements. Added by Tundra Tech (see CUSTOMIZATIONS.md).
create table ix_annchat_feeds (
  channel_id uuid primary key references chat_channels (id) on delete cascade,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- When an announcement is posted, add a message to each feed channel whose readers could all see the announcement:
-- a program-wide announcement goes to any feed channel; a team announcement only to that team's channels (never to a
-- program-wide channel, which other teams can read). The message is posted as the announcement's author and links to
-- it. A problem in chat (a blocked word, a full channel) never stops the announcement itself from being posted.
create or replace function ix_annchat_on_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c record;
  body text;
begin
  body := '**New announcement: ' || replace(replace(left(new.title, 140), '*', ''), '<', '') || '**'
    || case when new.require_ack then ' (must read)' else '' end
    || E'\n<#announcements:post:' || new.id || '>';
  for c in
    select ch.id from ix_annchat_feeds f join chat_channels ch on ch.id = f.channel_id
    where not ch.archived and (new.team_id is null or ch.team_id = new.team_id)
  loop
    begin
      insert into chat_messages (channel_id, author, body) values (c.id, new.created_by, body);
    exception when others then
      raise warning 'Could not post announcement % to chat channel %: %', new.id, c.id, sqlerrm;
    end;
  end loop;
  return new;
end $$;
create trigger ix_annchat_post after insert on ann_posts for each row execute function ix_annchat_on_post();
