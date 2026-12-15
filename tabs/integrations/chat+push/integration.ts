import { defineIntegration } from '@teamhub/sdk/define';

// Tundra Tech customization (CUSTOMIZATIONS.md).
export default defineIntegration({
  id: 'chat+push',
  requires: ['chat', 'push'],
  prefix: 'ix_chatpush_',
  summary: 'Setting your chat status to Do not disturb pauses phone notifications until you change it back.',
  down: `do $$
begin
  if to_regclass('public.chat_presence') is not null then drop trigger if exists ix_chatpush_status on chat_presence; end if;
  if to_regclass('public.push_quiet') is not null then delete from push_quiet where source = 'chat-status'; end if;
end $$;
drop function if exists ix_chatpush_on_status();`,
});
