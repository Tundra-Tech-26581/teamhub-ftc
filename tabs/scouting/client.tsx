import { lazy } from 'react';
import { ScanSearch } from 'lucide-react';
import { defineClient } from '@teamhub/sdk';

export default defineClient('teamhub-module:scouting', {
  icon: ScanSearch,
  Routes: lazy(() => import('./ui/Routes')),
  // Tundra Tech customization: the league rank tile on Home's Season standings card.
  slots: { 'core.home.league-rank': lazy(() => import('./widgets/LeagueRankTile')) },
  quickActions: [{ id: 'scout', label: 'Scout a match', icon: ScanSearch, perm: 'scouting.scout', href: '/scouting', keywords: 'scouting match pit pick list' }],
  // Sent by the every-minute job for our own teams' matches (minutes set in the setup wizard).
  notifications: {
    'scouting.soon': { text: 'says your match is coming up' },
    'scouting.queue': { text: 'says it’s time to queue for your match' },
    'scouting.rank': { text: 'says your team’s rank changed' },
    'scouting.league': { text: 'says your team’s league rank changed' },
  },
  entities: {
    // "26581.4.7.s": team, new league rank, previous (0 = none), s = scoreboard / f = FIRST.
    league: {
      label: 'League rank',
      icon: ScanSearch,
      fetch: async (_sb, id) => {
        const [team, rank] = id.split('.');
        return team && rank ? { title: `${team}: ${rank} in the league`, href: '/scouting' } : null;
      },
    },
    // "AKM2.26581": event code, our team.
    rank: {
      label: 'Rank',
      icon: ScanSearch,
      fetch: async (_sb, id) => {
        const [code, team] = id.split('.');
        return code && team ? { title: `${team} at ${code}`, href: '/scouting' } : null;
      },
    },
    // "AKM2.12.26581": event code, qualification match, our team.
    match: {
      label: 'Match',
      icon: ScanSearch,
      fetch: async (_sb, id) => {
        const [code, n, team] = id.split('.');
        return code && n ? { title: `Q${n} at ${code}${team ? ` (${team})` : ''}`, href: '/scouting' } : null;
      },
    },
  },
});
