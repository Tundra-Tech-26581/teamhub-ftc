import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTeamEvents } from './ftcscout';
import { initRuntime, setSupabase } from './runtime';

// Tundra Tech customization: events the team signed up for are added to FTCScout's list until FIRST lists the team.
const ev = (code: string, start: string) => ({
  code,
  name: `Event ${code}`,
  start,
  end: start,
  type: 'Qualifier',
  timezone: 'America/Anchorage',
  finished: false,
  ongoing: false,
  location: { venue: null, city: 'Glennallen', state: 'AK', country: 'USA' },
});

function fakeFtcScout() {
  return vi.fn(async (_url: string, init: { body: string }) => {
    const { query } = JSON.parse(init.body) as { query: string };
    let data: unknown;
    if (query.includes('__type(')) data = { __type: { possibleTypes: [] } };
    else if (query.includes('teamByNumber'))
      data = {
        teamByNumber: {
          events: [{ eventCode: 'LISTED', event: ev('LISTED', '2026-12-05'), stats: null, awards: [] }],
        },
      };
    else data = { e0: ev('USAKQ1', '2026-11-14'), e1: null };
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function setup(signups: string[], modules = ['events']) {
  initRuntime({
    config: { teams: [{ id: 'team-a', name: 'Tundra Tech', number: 25681 }] },
    modules: modules.map((id) => ({ manifest: { id } })),
  } as never);
  setSupabase({
    from: () => ({
      select: () => ({
        eq: () => ({ eq: async () => ({ data: signups.map((event_code) => ({ event_code })) }) }),
      }),
    }),
  } as never);
}

describe('getTeamEvents with signed-up events', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('adds signed-up events FTCScout doesn’t list yet, sorted by date, and skips unknown codes', async () => {
    vi.stubGlobal('fetch', fakeFtcScout());
    setup(['USAKQ1', 'NOSUCH', 'LISTED']);
    const list = await getTeamEvents(25681, 2026);
    expect(list.map((e) => [e.eventCode, !!e.signedUp])).toEqual([
      ['USAKQ1', true],
      ['LISTED', false],
    ]);
  });

  it('is just FTCScout’s list when the Events tab is off', async () => {
    vi.stubGlobal('fetch', fakeFtcScout());
    setup(['USAKQ1'], []);
    expect((await getTeamEvents(25681, 2026)).map((e) => e.eventCode)).toEqual(['LISTED']);
  });
});
