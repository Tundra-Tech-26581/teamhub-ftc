/** A realistic scouting event for screenshots and layout checks: FTCScout data, a long-worded form, entries. */
import type { Page } from '@playwright/test';
import { ME, mockSupabase } from './mock';

const SEASON = '2026–27';
const YEAR = 2026;
const CODE = 'USAKFIX';
export const TEAMS = [26581, 12345, 22323, 29707, 27970, 3825, 38152, 18848, 20130, 29659, 12656, 16660];
const NAMES = ['Tundra Tech', 'Alpha', 'Northern Lights Robotics', 'Glacier Gearheads', 'Midnight Sun', 'Moose', 'Aurora Borealis Engineering Collective', 'Iditarod', 'Permafrost', 'Kenai Krew', 'Denali Droids', 'Sitka Sparks'];
const TEMPLATE = '11111111-1111-4111-8111-111111111111';
const PIT = '22222222-2222-4222-8222-222222222222';

export const FIELDS = [
  { id: 'auto', label: 'Samples scored in autonomous', type: 'counter', section: 'Autonomous' },
  { id: 'park', label: 'Parked or touching the low rung at the end of autonomous', type: 'checkbox', section: 'Autonomous' },
  { id: 'high', label: 'Specimens hung on the high chamber during teleop', type: 'counter', section: 'Teleop' },
  { id: 'basket', label: 'Samples in the high basket', type: 'counter', section: 'Teleop' },
  { id: 'cycle', label: 'Average cycle time (seconds)', type: 'timer', section: 'Teleop' },
  { id: 'ascent', label: 'End game ascent level reached', type: 'select', options: ['None', 'Level 1', 'Level 2', 'Level 3'], section: 'End game' },
  { id: 'defense', label: 'How good was their defense?', type: 'rating', section: 'Driving' },
  { id: 'notes', label: 'Anything else the drive team should know about this robot (breakdowns, penalties, strengths)?', type: 'text', section: 'Notes' },
];
const PIT_FIELDS = [
  { id: 'drive', label: 'Drivetrain', type: 'select', options: ['Mecanum', 'Tank', 'Swerve'] },
  { id: 'weight', label: 'Approximate robot weight in pounds', type: 'number' },
  { id: 'pnotes', label: 'What does their team say their robot does best, and what are they still working on?', type: 'text' },
];

function rnd(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

export function fixtureData() {
  const r = rnd(7);
  const matches = Array.from({ length: 18 }, (_, i) => {
    const n = i + 1;
    const pick = [...TEAMS].sort(() => r() - 0.5).slice(0, 4);
    const played = n <= 10;
    return {
      id: n, matchNum: n, series: 0, tournamentLevel: 'Quals', description: null, hasBeenPlayed: played,
      scheduledStartTime: null, actualStartTime: null,
      teams: [
        { teamNumber: pick[0], alliance: 'Red', station: 'One', surrogate: false },
        { teamNumber: pick[1], alliance: 'Red', station: 'Two', surrogate: false },
        { teamNumber: pick[2], alliance: 'Blue', station: 'One', surrogate: false },
        { teamNumber: pick[3], alliance: 'Blue', station: 'Two', surrogate: false },
      ],
      scores: played ? { red: { totalPoints: 40 + Math.round(r() * 80), totalPointsNp: 35 + Math.round(r() * 70) }, blue: { totalPoints: 40 + Math.round(r() * 80), totalPointsNp: 35 + Math.round(r() * 70) } } : null,
    };
  });
  const event = {
    code: CODE, name: 'Southcentral League Meet 2 at Palmer High School', start: '2026-12-12', end: '2026-12-12', type: 'LeagueMeet', timezone: 'America/Anchorage', finished: false, ongoing: true,
    location: { venue: 'Palmer High School', city: 'Palmer', state: 'AK', country: 'USA' },
    teams: TEAMS.map((n, i) => ({
      teamNumber: n, team: { name: NAMES[i] },
      stats: { __typename: `TeamEventStats${YEAR}`, rank: i + 1, rp: 3 - i * 0.2, wins: 5 - (i % 4), losses: i % 4, ties: 0, qualMatchesPlayed: 5, opr: { totalPointsNp: 60 - i * 3.7 }, avg: { totalPointsNp: 70 - i * 2 } },
    })),
    matches,
    awards: [{ type: 'Inspire', placement: 1, teamNumber: 22323 }],
  };
  const entries: unknown[] = [];
  let id = 0;
  for (const m of matches.filter((x) => x.hasBeenPlayed)) {
    for (const t of m.teams.slice(0, 3)) {
      id++;
      entries.push({
        id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, template_id: TEMPLATE, template_version: 1, kind: 'match', season: SEASON, event_code: CODE,
        match_label: `Q${m.matchNum}`, team_number: t.teamNumber, scout: ME, created_at: new Date(Date.now() - (20 - m.matchNum) * 7 * 60_000).toISOString(),
        data: { auto: Math.round(r() * 4), park: r() > 0.4, high: Math.round(r() * 6), basket: Math.round(r() * 5), cycle: Math.round(12 + r() * 15), ascent: ['None', 'Level 1', 'Level 2', 'Level 3'][Math.floor(r() * 4)], defense: 1 + Math.floor(r() * 5), notes: r() > 0.5 ? 'Arm got stuck twice in teleop, drivers recovered by resetting. Very fast to the submersible.' : '' },
      });
    }
  }
  entries.push({
    id: '00000000-0000-4000-8000-999999999999', template_id: PIT, template_version: 1, kind: 'pit', season: SEASON, event_code: CODE, match_label: null, team_number: 22323, scout: ME, created_at: new Date().toISOString(),
    data: { drive: 'Mecanum', weight: 38, pnotes: 'Says their specimen claw is the most reliable part; still tuning the hang because the hook slips on Level 3.' },
  });
  return { event, entries };
}

export async function mockScoutingEvent(page: Page, tab: string, rpc: Record<string, unknown> = {}) {
  const { event, entries } = fixtureData();
  await mockSupabase(page, {
    tables: {
      sct_templates: [
        { id: TEMPLATE, kind: 'match', season: SEASON, fields: FIELDS, version: 1 },
        { id: PIT, kind: 'pit', season: SEASON, fields: PIT_FIELDS, version: 1 },
      ],
      sct_entries: entries,
      sct_events: [],
      sct_picklist: [],
    },
    rpc,
  });
  await page.route('https://api.ftcscout.org/**', async (route) => {
    const q = String(route.request().postDataJSON()?.query ?? '');
    if (q.includes('__type')) return route.fulfill({ json: { data: { __type: { possibleTypes: [{ name: `TeamEventStats${YEAR}` }, { name: `MatchScores${YEAR}` }] } } } });
    if (q.includes('eventByCode')) return route.fulfill({ json: { data: { eventByCode: event } } });
    return route.fulfill({ json: { data: {} } });
  });
  await page.addInitScript(([code, t]) => {
    localStorage.setItem('teamhub-scouting-event', JSON.stringify(code));
    localStorage.setItem('teamhub-scouting-tab', JSON.stringify(t));
    localStorage.setItem('teamhub-scouting-guide-seen', 'true');
  }, [CODE, tab]);
}
