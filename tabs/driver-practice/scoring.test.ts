import { describe, expect, it } from 'vitest';
import {
  biobuzzRules,
  isEndScored,
  countdownWord,
  countsAt,
  timedCues,
  blankRules,
  clock,
  cuesBetween,
  formatClock,
  matchScores,
  normalize,
  periodsFor,
  problems,
  score,
  scoreKey,
  segments,
  tap,
  type Rules,
} from './scoring';

const T0 = Date.parse('2026-12-13T20:00:00Z');
const at = (s: number) => new Date(T0 + s * 1000).toISOString();

describe('score', () => {
  const rules = biobuzzRules();
  it('adds points per period, auto, and keeps penalties apart', () => {
    const b = score(rules, {
      [scoreKey('leave', 'auto')]: 1,
      [scoreKey('tip', 'auto')]: 1,
      [scoreKey('tip', 'teleop')]: 2,
      [scoreKey('cell', 'teleop')]: 10,
      [scoreKey('park', 'teleop')]: 1,
      [scoreKey('minor')]: 2,
    });
    expect(b.byPeriod).toEqual({ auto: 23, teleop: 40 + 20 + 5 });
    expect(b.auto).toBe(23);
    expect(b.earned).toBe(88);
    expect(b.penalties).toBe(10);
    expect(b.total).toBe(88);
    expect(
      score(
        { ...rules, penaltyMode: 'subtract' },
        { [scoreKey('cell', 'teleop')]: 3, [scoreKey('major')]: 1 },
      ).total,
    ).toBe(-14);
  });

  it('choice options, toggles capped at 1, and junk ignored', () => {
    const r: Rules = {
      ...blankRules(),
      elements: [
        {
          id: 'end',
          label: 'Endgame',
          kind: 'choice',
          period: 'teleop',
          options: [
            { id: 'low', label: 'Low', points: 5 },
            { id: 'high', label: 'High', points: 15 },
          ],
        },
        { id: 'flag', label: 'Flag', kind: 'toggle', points: { teleop: 4 } },
      ],
    };
    expect(
      score(r, {
        [scoreKey('end', 'teleop')]: 'high',
        [scoreKey('flag', 'teleop')]: 7,
        nope: 3,
        [scoreKey('flag', 'auto')]: 1,
      }).total,
    ).toBe(19);
    expect(score(r, { [scoreKey('end', 'teleop')]: 'deleted-option' }).total).toBe(0);
    expect(score(normalize({ periods: 'x', elements: [null, 3] }), {}).total).toBe(0);
  });

  it('two alliances: fouls go to the other side; alone they are only shown', () => {
    const counts = { 'red|cell@teleop': 5, 'red|minor': 1, 'blue|garden@teleop': 4, 'blue|major': 1 };
    const two = matchScores(rules, counts, true);
    expect([two.red.total, two.red.fromFouls, two.blue.total, two.blue.fromFouls]).toEqual([30, 20, 9, 5]);
    const solo = matchScores(rules, counts, false);
    expect([solo.red.total, solo.red.penalties]).toEqual([10, 5]);
    expect(matchScores({ ...rules, penaltyMode: 'subtract' }, counts, true).blue.total).toBe(-16);
  });

  it('tap stays within 0..max and flips toggles', () => {
    const r: Rules = {
      ...blankRules(),
      elements: [
        { id: 'c', label: 'C', kind: 'counter', points: { teleop: 1 }, max: 2 },
        { id: 't', label: 'T', kind: 'toggle', points: { teleop: 1 } },
      ],
    };
    expect(tap(r, {}, 'c@teleop', -1)).toBe(0);
    expect(tap(r, { 'c@teleop': 2 }, 'c@teleop', 1)).toBe(2);
    expect(tap(r, {}, 't@teleop', 1)).toBe(1);
    expect(tap(r, { 't@teleop': 1 }, 't@teleop', -1)).toBe(0);
  });
});

describe('clock', () => {
  const p = biobuzzRules().periods;
  const run = (
    startS: number | null,
    state = 'running' as const,
    paused_ms = 0,
    paused_at: string | null = null,
  ) => ({ state, started_at: startS == null ? null : at(startS), paused_at, paused_ms });

  it('walks auto, the transition, then driver-controlled', () => {
    expect(segments(p).map((s) => [s.period.id, s.isBreak, s.endMs / 1000])).toEqual([
      ['auto', false, 30],
      ['auto', true, 38],
      ['teleop', false, 158],
    ]);
    expect(clock(p, run(null, 'ready' as never), T0).phase).toBe('ready');
    const a = clock(p, run(0), T0 + 10_000);
    expect([a.segment?.period.id, a.segment?.isBreak, formatClock(a.leftMs)]).toEqual([
      'auto',
      false,
      '0:20',
    ]);
    const b = clock(p, run(0), T0 + 33_000);
    expect([b.segment?.isBreak, formatClock(b.leftMs)]).toEqual([true, '0:05']);
    const c = clock(p, run(0), T0 + 140_000);
    expect([c.segment?.period.id, formatClock(c.leftMs), c.warning]).toEqual(['teleop', '0:18', true]);
    expect(clock(p, run(0), T0 + 200_000).phase).toBe('over');
  });

  it('pauses: time stops at the pause and resumes minus the paused time', () => {
    const paused = clock(p, run(0, 'paused' as never, 0, at(10)), T0 + 99_000);
    expect([paused.phase, formatClock(paused.leftMs)]).toEqual(['paused', '0:20']);
    expect(formatClock(clock(p, run(0, 'running', 50_000), T0 + 60_000).leftMs)).toBe('0:20');
  });

  it('formats like the field timer', () => {
    expect(formatClock(120_000)).toBe('2:00');
    expect(formatClock(29_001)).toBe('0:30');
    expect(formatClock(-5)).toBe('0:00');
  });

  it('cues follow the field: announcer, charge, countdown beeps, auto buzzer, transition voice, bells, chime, whistle, end', () => {
    // The announcer starts 5.68 s before the clock runs; the charge on the clock's start.
    expect(timedCues(p, -6000, 0)).toEqual([
      { cue: 'announce', at: -5010 },
      { cue: 'start', at: 0 },
    ]);
    // Started without the announcer: from just below 0, so only the charge.
    expect(cuesBetween(p, -1, 0)).toEqual(['start']);
    // Last 5 seconds of auto beep, then the end-of-auto buzzer.
    expect(cuesBetween(p, 24_500, 30_000)).toEqual(['tick', 'tick', 'tick', 'tick', 'tick', 'periodEnd']);
    // The transition: "Drivers, pick up your controllers" after the buzzer, "3-2-1", then driver-controlled bells.
    expect(timedCues(p, 30_000, 38_000)).toEqual([
      { cue: 'pickUp', at: 32_000 },
      { cue: 'ready321', at: 35_000 },
      { cue: 'periodStart', at: 38_000 },
    ]);
    // 1:00 left: chime (flowers unlock); 0:20 left: whistle.
    expect(cuesBetween(p, 90_000, 140_000)).toEqual(['chime', 'whistle']);
    expect(cuesBetween(p, 152_500, 158_000)).toEqual(['tick', 'tick', 'tick', 'tick', 'tick', 'end']);
    expect(cuesBetween(p, 5_000, 5_000)).toEqual([]);
    // Countdown beeps can be turned off per period.
    expect(cuesBetween([{ ...p[0], countdown: 0, breakAfter: 0 }, p[1]], 24_500, 30_000)).toEqual([
      'periodStart',
    ]);
  });

  it('announcer countdown: negative time, big words', () => {
    const c = clock(p, { state: 'running', started_at: at(5.01), paused_at: null, paused_ms: 0 }, T0);
    expect([c.phase, formatClock(c.leftMs), c.elapsedMs]).toEqual(['countdown', '0:30', -5010]);
    // "3" at 2.0 s into the clip, "2" at 3.0, "1" at 4.0; the clock starts on "GO" (5.01 s) and shows GO! briefly.
    expect([-5000, -3000, -2000, -1000, -100, 0, 500, 1000].map(countdownWord)).toEqual([
      null,
      '3',
      '2',
      '1',
      '1',
      'GO!',
      'GO!',
      null,
    ]);
  });

  it('run types pick periods', () => {
    const r = biobuzzRules();
    expect(periodsFor(r, 'auto').map((x) => x.id)).toEqual(['auto']);
    expect(periodsFor(r, 'teleop').map((x) => x.id)).toEqual(['teleop']);
    expect(periodsFor(r, 'full')).toHaveLength(2);
  });
});

describe('BIOBUZZ follows the manual', () => {
  it('counts pieces at rest and parking after the period; tips live', () => {
    const r = biobuzzRules();
    expect(r.elements.filter(isEndScored).map((e) => e.id)).toEqual([
      'leave',
      'park',
      'cell',
      'flower',
      'bottom',
      'garden',
    ]);
    expect(
      score(r, {
        'tip@auto': 1,
        'leave@auto': 1,
        'park@auto': 1,
        'park@teleop': 1,
        'cell@teleop': 3,
        'garden@teleop': 2,
      }).total,
    ).toBe(20 + 3 + 5 + 5 + 6 + 2);
  });
});

describe('countsAt (freezing the TV at the buzzer)', () => {
  it('replays taps before the cutoff: counters add (clamped), toggles and picks set', () => {
    const r: Rules = {
      ...biobuzzRules(),
      elements: [
        ...biobuzzRules().elements,
        {
          id: 'end',
          label: 'End',
          kind: 'choice',
          period: 'teleop',
          options: [{ id: 'hi', label: 'Hi', points: 9 }],
        },
      ],
    };
    const log = [
      [1000, 'red|tip@auto', 1],
      [2000, 'red|tip@auto', 1],
      [3000, 'red|tip@auto', -1],
      [3500, 'red|park@auto', 1],
      [4000, 'blue|minor', 1],
      [5000, 'red|end@teleop', 'hi'],
      [6000, 'red|cell@teleop', -5],
      [7000, 'red|end@teleop', null],
      [158_000, 'red|cell@teleop', 7], // counted after the buzzer
      'junk',
    ];
    expect(countsAt(r, log, 158_000)).toEqual({
      'red|tip@auto': 1,
      'red|park@auto': 1,
      'blue|minor': 1,
      'red|cell@teleop': 0,
    });
    expect(countsAt(r, log, 6500)['red|end@teleop']).toBe('hi');
    expect(countsAt(r, 'not a log', 1)).toEqual({});
  });
});

describe('problems', () => {
  it('lists what to fix in plain words', () => {
    expect(problems(biobuzzRules())).toEqual([]);
    expect(problems(blankRules())).toEqual(['Add at least one way to score.']);
    const r = {
      ...blankRules(),
      elements: [{ id: 'x', label: 'Cones', kind: 'counter' as const, points: {} }],
    };
    expect(problems(r)).toEqual(['Cones: give it points in at least one period.']);
  });
});
