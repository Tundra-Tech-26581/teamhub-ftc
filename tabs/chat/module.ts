import { z } from 'zod';
import { defineModule, definePermissions } from '@teamhub/sdk/define';

export const permissions = definePermissions('chat', {
  post: { label: 'Send messages in team channels', default: ['member', 'captain', 'mentor'], simple: true },
  moderate: {
    label: "Delete anyone's messages, pin messages, handle reports and mute people",
    default: ['captain', 'mentor'],
    simple: true,
  },
  manage_channels: {
    label: 'Create, edit and archive channels',
    default: ['captain', 'mentor'],
    simple: true,
  },
  review: {
    label: 'See deleted and edited messages (youth protection record)',
    default: ['mentor'],
    simple: true,
  },
});

export const settings = z.object({
  maxPerMinute: z.number().int().min(3).max(60).default(10).meta({
    title: 'Max messages per person per minute',
    description: 'Stops message floods. Moderators have no limit.',
  }),
  blockRepeats: z.boolean().default(true).meta({
    title: 'Block repeated messages',
    description: 'Stops the same person sending the same text again within 2 minutes.',
  }),
});

export default defineModule({
  id: 'chat',
  prefix: 'chat_',
  name: 'Chat',
  category: 'team',
  icon: 'MessagesSquare',
  summary: 'Team channels for everyday discussion, with moderation. No private messages.',
  purpose: 'Open team discussion in shared channels that every mentor can see.',
  notFor: [
    { text: 'Messages everyone must read', goTo: 'announcements' },
    { text: 'Decisions that need a vote', goTo: 'polls' },
    { text: 'Things someone has to do', goTo: 'tasks' },
  ],
  footprint: 'Small text, plus pictures compressed to 400 KB or less',
  usesFiles: true,
  stores:
    'Channels, messages, word filters, a copy of every deleted or edited message for mentors, reports and mutes.',
  settings,
  permissions,
  suggestedPositions: [],
  entities: ['message'],
  buckets: [
    {
      id: 'chat',
      public: false,
      maxFileMB: 0.4,
      mime: ['image/webp', 'image/jpeg', 'image/png'],
      uploadPerm: 'chat.post',
      deleteAnyPerm: 'chat.moderate',
    },
  ],
  toolLinkSlots: [],
  widgets: [],
  refVisibility: {
    message:
      'exists (select 1 from chat_messages m join chat_channels c on c.id = m.channel_id where m.id::text = {id} and teamhub_in_team(c.team_id))',
  },
  exportTables: [
    'chat_channels',
    'chat_messages',
    'chat_history',
    'chat_reports',
    'chat_mutes',
    'chat_filters',
  ],
});
