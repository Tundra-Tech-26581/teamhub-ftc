import { defineIntegration } from '@teamhub/sdk/define';

// Tundra Tech customization (CUSTOMIZATIONS.md): the practice TV's team board counts down to the next competition.
export default defineIntegration({
  id: 'calendar+driver-practice',
  requires: ['calendar', 'driver-practice'],
  prefix: 'ix_caldrv_',
  summary: 'The practice TV’s team board counts down to the next competition on the calendar.',
  down: '',
});
