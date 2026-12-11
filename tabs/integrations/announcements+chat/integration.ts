import { defineIntegration } from '@teamhub/sdk/define';

export default defineIntegration({
  id: 'announcements+chat',
  requires: ['announcements', 'chat'],
  prefix: 'ix_annchat_',
  summary:
    'New announcements are posted into chosen chat channels (for example #announcements), so people can talk about them there.',
  down: '',
});
