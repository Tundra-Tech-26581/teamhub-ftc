import { lazy } from 'react';
import { BellRing } from 'lucide-react';
import { defineClient } from '@teamhub/sdk';
import { PushSettings } from './ui/PushSettings';

// The marker string lets the bundle check prove disabled tabs contribute 0 bytes.
export default defineClient('teamhub-module:push', {
  icon: BellRing,
  Routes: lazy(() => import('./ui/Routes')),
  notifications: { 'push.test': { text: 'sent you a test notification' } },
  // Shown at the top of the bell's Notifications panel, for everyone.
  slots: { 'core.notifications.settings': PushSettings },
});
