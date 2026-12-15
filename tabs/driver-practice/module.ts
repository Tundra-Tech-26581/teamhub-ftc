import { z } from 'zod';
import { defineModule, definePermissions } from '@teamhub/sdk/define';

export const permissions = definePermissions('driver-practice', {
  log: { label: 'Log practice runs', default: ['member', 'captain', 'mentor'] },
  manage_fields: { label: 'Choose what to measure (custom metrics)', default: ['captain', 'mentor'], simple: true },
  // Tundra Tech customization: live scoring rules are the team's to shape, so everyone can edit them by default.
  edit_rules: { label: 'Edit live scoring rules (points, match periods)', default: ['member', 'captain', 'mentor'], simple: true },
});

export default defineModule({
  id: 'driver-practice',
  prefix: 'drv_',
  name: 'Driver Practice',
  category: 'engineering',
  icon: 'Gamepad2',
  summary: 'Log practice runs and watch each driver pair improve.',
  purpose: 'Track our own practice driving performance.',
  notFor: [{ text: 'Scouting other teams', goTo: 'scouting' }],
  footprint: 'Tiny (~0.2 MB per season)',
  stores: 'Practice runs: drivers, scores and the metrics your team chooses.',
  settings: z.object({}),
  permissions,
  suggestedPositions: ['Drive Coach', 'Driver 1', 'Driver 2'],
  entities: ['run'],
  buckets: [],
  toolLinkSlots: [],
  widgets: [{ id: 'week', title: "This week's practice", defaultFor: [] }],
  exportTables: ['drv_fields', 'drv_runs', 'drv_rulesets', 'drv_ruleset_history', 'drv_matches'],
});
