import { z } from 'zod';
import { defineModule, definePermissions } from '@teamhub/sdk/define';

export const permissions = definePermissions('push', {
  manage: {
    label: 'See phone-notification setup and send test notifications',
    default: ['mentor'],
    simple: true,
  },
});

export default defineModule({
  id: 'push',
  prefix: 'push_',
  name: 'Phone Notifications',
  category: 'team',
  icon: 'BellRing',
  summary:
    'Sends TeamHub notifications (mentions, must-read announcements, assignments) to phones and computers.',
  purpose:
    'Deliver the notifications from the bell as phone and computer notifications, for people who turn them on.',
  notFor: [{ text: 'Messages to the whole team', goTo: 'announcements' }],
  footprint: 'Tiny (one row per device)',
  stores:
    'For each device someone turns notifications on for: the browser’s push address and keys. Nothing else.',
  settings: z.object({}),
  permissions,
  suggestedPositions: [],
  entities: [],
  buckets: [],
  toolLinkSlots: [],
  viewPerm: 'push.manage',
  widgets: [],
  functions: ['push'],
  exportTables: [],
});
