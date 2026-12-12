import { defineIntegration } from '@teamhub/sdk/define';

export default defineIntegration({
  id: 'competition-day+scouting',
  requires: ['competition-day', 'scouting'],
  prefix: 'ix_compsct_',
  summary: '“Scout this match” on Competition Day opens Scouting on the right event and match; when FTCScout has nothing for the event, Competition Day shows our matches from the paper schedule typed into Scouting.',
  down: '',
});
