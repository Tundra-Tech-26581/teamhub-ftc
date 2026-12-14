import { lazy } from 'react';
import { BellRing } from 'lucide-react';
import { defineClient } from '@teamhub/sdk';

// The marker string lets the bundle check prove disabled tabs contribute 0 bytes.
export default defineClient('teamhub-module:push', {
  icon: BellRing,
  Routes: lazy(() => import('./ui/Routes')),
  notifications: { 'push.test': { text: 'sent you a test notification' } },
  // Shown at the top of the bell's Notifications panel, for everyone.
  // Loaded when the panel opens, so it isn't part of every page (CONTRIBUTING.md rule 6).
  slots: { 'core.notifications.settings': lazy(() => import('./ui/PushSettings').then((m) => ({ default: m.PushSettings }))) },
});
