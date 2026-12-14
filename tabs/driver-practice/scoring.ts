/**
 * Live practice scoring (Tundra Tech customization): the team's own scoring rules, the score they add up to, and
 * where a match clock is. No React or Supabase here, so it's easy to test (scoring.test.ts).
 *
 * A rule set is edited in the app (Driver Practice > Scoring rules) by anyone on the team, so every function here
 * must cope with half-finished or odd rules without throwing.
 */

export interface Period {
  id: string;
  name: string;
  /** Length in seconds. */
  seconds: number;
  /** Counts as the autonomous score (saved as the run's "Auto score"). */
  auto?: boolean;
  /** A break after this period (FTC's 8-second transition). Scoring still works during it. */
  breakAfter?: number;
  /**
   * Seconds left in this period when the display plays a warning sound and turns the clock amber. The last one plays a
   * whistle (FTC's "final 20 seconds"), earlier ones a chime (BIOBUZZ's "flower ownership unlocked" at 1:00).
   */
  cues?: number[];
  /** Beep once a second for this many seconds before the period ends (default 5; 0 = off). */
  countdown?: number;
}

/** How many countdown beeps a period plays (missing = the default of 5). */
export const countdownOf = (p: Period) =>
  typeof p.countdown === 'number' ? Math.max(0, Math.min(10, p.countdown)) : 5;

export type ElementKind = 'counter' | 'toggle' | 'choice' | 'penalty';

export interface ChoiceOption {
  id: string;
  label: string;
  points: number;
}

export interface Element {
  id: string;
  label: string;
  kind: ElementKind;
  /** counter / toggle: points per period id. A period missing here can't score this element. */
  points?: Record<string, number>;
  /** choice: the one period it's scored in, and its options (one is picked). */
  period?: string;
  options?: ChoiceOption[];
  /** penalty: points per foul. */
  value?: number;
  /** counter / penalty: most that can be counted (per period). */
  max?: number | null;
  /** Short hint shown under the name on the scoring screen. */
  hint?: string;
  /**
   * When scorers count it. "live" (default): tap as it happens. "end": once the period is over and robots and pieces
   * have come to rest (end of auto for auto points, after the buzzer for driver-controlled), like the referees do.
   */
  when?: 'live' | 'end';
}

/** Items counted after their period ends (robots and pieces at rest). */
export const isEndScored = (el: Element) => el.when === 'end' && el.kind !== 'penalty';

/** What happens to penalty points in a practice run (there's usually no other alliance). */
export type PenaltyMode = 'opponent' | 'subtract';

export interface Rules {
  periods: Period[];
  elements: Element[];
  penaltyMode: PenaltyMode;
}

/** Counter / penalty: a number. Toggle: 0 or 1. Choice: the option id. Keys come from `scoreKey`. */
export type Counts = Record<string, number | string>;

export const scoreKey = (element: string, period?: string | null) =>
  period ? `${element}@${period}` : element;

export interface Breakdown {
  total: number;
  /** Points earned before penalties. */
  earned: number;
  /** Points of penalties committed (whatever the penalty mode). */
  penalties: number;
  auto: number;
  byPeriod: Record<string, number>;
  byElement: Record<string, number>;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Periods that can score an element, in match order. */
export function elementPeriods(rules: Rules, el: Element): Period[] {
  if (el.kind === 'penalty') return [];
  if (el.kind === 'choice') return rules.periods.filter((p) => p.id === el.period);
  return rules.periods.filter((p) => el.points && typeof el.points[p.id] === 'number');
}

/** Adds up a match. Unknown keys and stale options are ignored. */
export function score(rules: Rules, counts: Counts): Breakdown {
  const byPeriod: Record<string, number> = Object.fromEntries(rules.periods.map((p) => [p.id, 0]));
  const byElement: Record<string, number> = {};
  let earned = 0;
  let penalties = 0;
  for (const el of rules.elements) {
    let pts = 0;
    if (el.kind === 'penalty') {
      pts = num(counts[scoreKey(el.id)]) * num(el.value);
      penalties += pts;
    } else if (el.kind === 'choice') {
      const picked = el.options?.find((o) => o.id === counts[scoreKey(el.id, el.period)]);
      pts = picked ? num(picked.points) : 0;
      if (el.period && el.period in byPeriod) byPeriod[el.period] += pts;
      earned += pts;
    } else {
      for (const p of elementPeriods(rules, el)) {
        const n = num(counts[scoreKey(el.id, p.id)]);
        const got = (el.kind === 'toggle' ? Math.min(1, Math.max(0, n)) : n) * num(el.points?.[p.id]);
        pts += got;
        byPeriod[p.id] += got;
      }
      earned += pts;
    }
    byElement[el.id] = pts;
  }
  const auto = rules.periods.filter((p) => p.auto).reduce((s, p) => s + byPeriod[p.id], 0);
  return {
    total: rules.penaltyMode === 'subtract' ? earned - penalties : earned,
    earned,
    penalties,
    auto,
    byPeriod,
    byElement,
  };
}

// ── Alliances ───────────────────────────────────────────────────────────────

/** A practice match is our robot alone ("red" only) or two alliances when another team practices with us. */
export type Alliance = 'red' | 'blue';
export const ALLIANCES: Alliance[] = ['red', 'blue'];

/** Stored counts are per alliance: `red|tip@auto`. */
export const allianceKey = (a: Alliance, key: string) => `${a}|${key}`;

export function countsFor(counts: Counts, a: Alliance): Counts {
  const out: Counts = {};
  const pre = `${a}|`;
  for (const [k, v] of Object.entries(counts ?? {})) if (k.startsWith(pre)) out[k.slice(pre.length)] = v;
  return out;
}

export interface AllianceScore extends Breakdown {
  /** Penalty points the other alliance committed, credited to this one (penalty mode "opponent", two alliances). */
  fromFouls: number;
}

/**
 * Each alliance's score. With two alliances and penalties going to the opponent (real FTC), an alliance's total is
 * what it earned plus the other alliance's fouls. Alone, fouls are shown but (in "opponent" mode) not added anywhere.
 */
export function matchScores(rules: Rules, counts: Counts, two: boolean): Record<Alliance, AllianceScore> {
  const red = score(rules, countsFor(counts, 'red'));
  const blue = score(rules, countsFor(counts, 'blue'));
  const credit = two && rules.penaltyMode === 'opponent';
  return {
    red: { ...red, fromFouls: credit ? blue.penalties : 0, total: red.total + (credit ? blue.penalties : 0) },
    blue: {
      ...blue,
      fromFouls: credit ? red.penalties : 0,
      total: blue.total + (credit ? red.penalties : 0),
    },
  };
}

/** Applies a +/- tap, keeping counts between 0 and the element's max (toggles flip between 0 and 1). */
export function tap(rules: Rules, counts: Counts, key: string, delta: number): number {
  const [id] = key.split('@');
  const el = rules.elements.find((e) => e.id === id);
  const now = num(counts[key]);
  if (el?.kind === 'toggle') return delta > 0 ? 1 : 0;
  const max = el?.max != null && el.max > 0 ? el.max : Infinity;
  return Math.min(max, Math.max(0, now + delta));
}

/** One entry of a match's tap log (drv_matches.log): [ms into the match, key, change or value]. */
export type LogEntry = [number, string, number | string | null];

/**
 * The counts as they stood `cutoffMs` into the match, replayed from the tap log: counters and fouls add their change
 * (kept between 0 and the item's most), toggles and picks take their value. Used to freeze the TV's score at the buzzer.
 */
export function countsAt(rules: Rules, log: unknown, cutoffMs: number): Counts {
  const out: Counts = {};
  if (!Array.isArray(log)) return out;
  for (const e of log as LogEntry[]) {
    if (!Array.isArray(e) || typeof e[0] !== 'number' || typeof e[1] !== 'string' || e[0] >= cutoffMs)
      continue;
    const [, key, change] = e;
    const id = key.split('|')[1]?.split('@')[0];
    const el = rules.elements.find((x) => x.id === id);
    if (!el) continue;
    if (el.kind === 'counter' || el.kind === 'penalty') {
      const max = el.max != null && el.max > 0 ? el.max : 999;
      out[key] = Math.min(max, Math.max(0, num(out[key]) + num(change)));
    } else if (change == null) delete out[key];
    else out[key] = change;
  }
  return out;
}

// ── The match clock ─────────────────────────────────────────────────────────

export type MatchState = 'ready' | 'running' | 'paused' | 'done' | 'saved' | 'aborted';

export interface ClockInput {
  state: MatchState;
  started_at: string | null;
  paused_at: string | null;
  /** Milliseconds spent paused so far (not counting a pause in progress). */
  paused_ms: number;
}

export interface Segment {
  period: Period;
  /** A break after `period` rather than the period itself. */
  isBreak: boolean;
  startMs: number;
  endMs: number;
}

export interface ClockView {
  /** "countdown": Start was pressed with the announcer ("This match begins in 3, 2, 1, GO"); the clock hasn't run yet. */
  phase: 'ready' | 'countdown' | 'running' | 'paused' | 'over';
  /** The period (or the break after it) the match is in. Null before the start. */
  segment: Segment | null;
  /** Milliseconds left in the current segment (counts down). */
  leftMs: number;
  elapsedMs: number;
  totalMs: number;
  /** A warning cue of this period has been reached. */
  warning: boolean;
}

/** The timeline of periods and breaks. The break after the last period is ignored. */
export function segments(periods: Period[]): Segment[] {
  const out: Segment[] = [];
  let t = 0;
  periods.forEach((p, i) => {
    const len = Math.max(0, num(p.seconds)) * 1000;
    out.push({ period: p, isBreak: false, startMs: t, endMs: t + len });
    t += len;
    const gap = i < periods.length - 1 ? Math.max(0, num(p.breakAfter)) * 1000 : 0;
    if (gap) {
      out.push({ period: p, isBreak: true, startMs: t, endMs: t + gap });
      t += gap;
    }
  });
  return out;
}

/** Elapsed match time in ms, from server times (`nowMs` should already include the server clock offset). */
export function elapsed(m: ClockInput, nowMs: number): number {
  if (!m.started_at) return 0;
  const end = m.paused_at ? Date.parse(m.paused_at) : nowMs;
  // Negative during the announcer's countdown: the match "starts" a few seconds after Start is pressed.
  return end - Date.parse(m.started_at) - num(m.paused_ms);
}

export function clock(periods: Period[], m: ClockInput, nowMs: number): ClockView {
  const segs = segments(periods);
  const totalMs = segs.length ? segs[segs.length - 1].endMs : 0;
  if (!m.started_at || m.state === 'ready') {
    return {
      phase: 'ready',
      segment: segs[0] ?? null,
      leftMs: segs[0] ? segs[0].endMs : 0,
      elapsedMs: 0,
      totalMs,
      warning: false,
    };
  }
  const e = elapsed(m, nowMs);
  if (e < 0 && m.state !== 'aborted' && m.state !== 'done' && m.state !== 'saved') {
    return {
      phase: m.state === 'paused' ? 'paused' : 'countdown',
      segment: segs[0] ?? null,
      leftMs: segs[0] ? segs[0].endMs : 0,
      elapsedMs: e,
      totalMs,
      warning: false,
    };
  }
  if (e >= totalMs || m.state === 'done' || m.state === 'saved' || m.state === 'aborted') {
    return {
      phase: 'over',
      segment: segs[segs.length - 1] ?? null,
      leftMs: 0,
      elapsedMs: Math.min(e, totalMs),
      totalMs,
      warning: false,
    };
  }
  const seg = segs.find((s) => e < s.endMs) ?? segs[segs.length - 1];
  const leftMs = seg.endMs - e;
  const warning = !seg.isBreak && (seg.period.cues ?? []).some((c) => c > 0 && leftMs <= c * 1000);
  return {
    phase: m.state === 'paused' ? 'paused' : 'running',
    segment: seg,
    leftMs,
    elapsedMs: e,
    totalMs,
    warning,
  };
}

/** "2:00", "0:07". Rounds up so the clock shows 0:30 for the whole first second, like the field timer. */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The announcer before the start ("This match begins in 3, 2, 1, GO"): Start puts the match start this far ahead, so
 * the clock starts as the announcer says "GO" (5.01 s into sounds/announce-countdown.mp3). The charge follows half a
 * second before the clip ends (`chargeMs` after the start). The words' times (ms relative to the start) drive the big
 * 3, 2, 1 on the TV; "GO!" shows for the first `goMs` of every match.
 */
export const ANNOUNCE = {
  leadMs: 5010,
  chargeMs: 670,
  goMs: 900,
  words: [
    { text: '3', at: -3010 },
    { text: '2', at: -2010 },
    { text: '1', at: -1010 },
  ],
};
/** "Drivers, pick up your controllers" waits for the end-of-auto buzzer (2 s); the "3-2-1" clip ends on the start. */
export const PICK_UP_AFTER_MS = 2000;
export const READY_321_MS = 3000;

/**
 * Sounds between two moments of match time (`from` exclusive, `to` inclusive, in ms), after the field's audio cues
 * (Competition Manual Table 9-1): the announcer countdown, the charge at the start, a beep for each of the last seconds
 * of every period, a triple buzzer when auto ends, "Drivers, pick up your controllers" and "3-2-1" in the transition,
 * bells when driver-controlled starts, chimes and a whistle at warning times, and the end-of-match buzzer.
 * Not on the timeline: "stop" (foghorn, a cancelled match), "results" (the saved score) and "unmute" (sound turned on).
 */
export type Cue =
  | 'announce'
  | 'start'
  | 'tick'
  | 'chime'
  | 'whistle'
  | 'periodEnd'
  | 'pickUp'
  | 'ready321'
  | 'periodStart'
  | 'end'
  | 'stop'
  | 'results'
  | 'unmute';

export interface TimedCue {
  cue: Cue;
  /** When it should start, in ms of match time. */
  at: number;
}

export function timedCues(periods: Period[], from: number, to: number): TimedCue[] {
  if (to <= from) return [];
  const segs = segments(periods);
  const total = segs.length ? segs[segs.length - 1].endMs : 0;
  // One cue per moment; a later entry in RANK wins when two land together.
  const RANK: Cue[] = [
    'tick',
    'chime',
    'whistle',
    'pickUp',
    'ready321',
    'announce',
    'start',
    'periodEnd',
    'periodStart',
    'end',
  ];
  const at = new Map<number, Cue>();
  const put = (t: number, c: Cue) => {
    const was = at.get(t);
    if (!was || RANK.indexOf(c) > RANK.indexOf(was)) at.set(t, c);
  };
  put(-ANNOUNCE.leadMs, 'announce');
  put(0, 'start');
  for (const s of segs) {
    const len = s.endMs - s.startMs;
    if (s.isBreak) {
      // The transition: the announcer once the buzzer is done, then "3-2-1" ending on the next period's bells.
      if (len >= PICK_UP_AFTER_MS + 2300) put(s.startMs + PICK_UP_AFTER_MS, 'pickUp');
      if (len >= READY_321_MS) put(s.endMs - READY_321_MS, 'ready321');
      continue;
    }
    for (let k = 1; k <= countdownOf(s.period) && k * 1000 < len; k++) put(s.endMs - k * 1000, 'tick');
    if (s.startMs > 0) put(s.startMs, 'periodStart');
    if (s.endMs < total) put(s.endMs, 'periodEnd');
    const warn = [...new Set((s.period.cues ?? []).filter((c) => c > 0 && c * 1000 < len))].sort(
      (a, b) => b - a,
    );
    warn.forEach((c, i) => put(s.endMs - c * 1000, i === warn.length - 1 ? 'whistle' : 'chime'));
  }
  if (total > 0) put(total, 'end');
  return [...at.entries()]
    .filter(([t]) => t > from && t <= to)
    .sort((a, b) => a[0] - b[0])
    .map(([t, cue]) => ({ cue, at: t }));
}

export function cuesBetween(periods: Period[], from: number, to: number): Cue[] {
  return timedCues(periods, from, to).map((c) => c.cue);
}

/** The big word on the TV: "3", "2", "1" during the announcer's countdown, "GO!" as the clock starts, else null. */
export function countdownWord(elapsedMs: number): string | null {
  if (elapsedMs >= 0) return elapsedMs < ANNOUNCE.goMs ? 'GO!' : null;
  let word: string | null = null;
  for (const w of ANNOUNCE.words) if (elapsedMs >= w.at) word = w.text;
  return word;
}

/** Which periods to play for a run type ("auto" plays only autonomous periods, "teleop" only the others). */
export function periodsFor(rules: Rules, kind: string): Period[] {
  if (kind === 'auto') return rules.periods.filter((p) => p.auto);
  if (kind === 'teleop') return rules.periods.filter((p) => !p.auto);
  return rules.periods;
}

// ── Editing helpers ─────────────────────────────────────────────────────────

/** A short id that stays the same when the name changes. */
export function newId(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`;
}

/** Problems that stop a rule set from being used. Empty = fine. */
export function problems(rules: Rules): string[] {
  const out: string[] = [];
  if (!rules.periods.length) out.push('Add at least one match period.');
  for (const p of rules.periods) {
    if (!p.name.trim()) out.push('Every period needs a name.');
    if (!(p.seconds > 0)) out.push(`${p.name || 'A period'} needs a length.`);
  }
  if (!rules.elements.some((e) => e.kind !== 'penalty')) out.push('Add at least one way to score.');
  for (const e of rules.elements) {
    if (!e.label.trim()) out.push('Every scoring item needs a name.');
    else if (e.kind === 'choice' && !(e.options ?? []).length)
      out.push(`${e.label}: add the options to pick from.`);
    else if (e.kind === 'choice' && !rules.periods.some((p) => p.id === e.period))
      out.push(`${e.label}: pick the period it's scored in.`);
    else if ((e.kind === 'counter' || e.kind === 'toggle') && !elementPeriods(rules, e).length)
      out.push(`${e.label}: give it points in at least one period.`);
  }
  return [...new Set(out)];
}

/** Turns whatever is stored (possibly from an older version) into valid Rules. */
export function normalize(raw: {
  periods?: unknown;
  elements?: unknown;
  penalty_mode?: unknown;
  penaltyMode?: unknown;
}): Rules {
  const periods = Array.isArray(raw.periods)
    ? (raw.periods as Period[]).filter((p) => p && typeof p.id === 'string')
    : [];
  const elements = Array.isArray(raw.elements)
    ? (raw.elements as Element[]).filter((e) => e && typeof e.id === 'string')
    : [];
  const mode = raw.penaltyMode ?? raw.penalty_mode;
  return { periods, elements, penaltyMode: mode === 'subtract' ? 'subtract' : 'opponent' };
}

/** A blank FTC-shaped start: 30 s auto, 8 s transition, 2:00 driver-controlled. */
export function blankRules(): Rules {
  return {
    periods: [
      { id: 'auto', name: 'Autonomous', seconds: 30, auto: true, breakAfter: 8 },
      { id: 'teleop', name: 'Driver-controlled', seconds: 120, cues: [20] },
    ],
    elements: [],
    penaltyMode: 'opponent',
  };
}

/**
 * BIOBUZZ (2026-2027) from the Competition Manual's match point table (Table 10-2) and fouls (Table 10-4).
 * Checked against Competition Manual TU13 (sections 9.11, 10.4, 10.5). One robot's view: alliance-wide items count what
 * this robot did. Check it again when new team updates come out.
 */
export function biobuzzRules(): Rules {
  // When things are counted follows section 10.5: tips are seen as they happen; LEAVE and AUTO PARK at the end of auto;
  // pieces in cells, flowers and gardens, and TELEOP PARK, once everything has come to rest after the match.
  return {
    periods: [
      { id: 'auto', name: 'Autonomous', seconds: 30, auto: true, breakAfter: 8, countdown: 5 },
      { id: 'teleop', name: 'Driver-controlled', seconds: 120, cues: [60, 20], countdown: 5 },
    ],
    elements: [
      {
        id: 'tip',
        label: 'Hive tip',
        kind: 'counter',
        points: { auto: 20, teleop: 20 },
        hint: 'Tips done before driver-controlled starts count in auto',
      },
      {
        id: 'leave',
        label: 'Leave',
        kind: 'toggle',
        points: { auto: 3 },
        when: 'end',
        hint: 'Not touching the wall',
      },
      {
        id: 'park',
        label: 'Park',
        kind: 'toggle',
        points: { auto: 5, teleop: 5 },
        when: 'end',
        hint: 'At least partly in the loading zone',
      },
      {
        id: 'cell',
        label: 'Pollen/nectar in a cell',
        kind: 'counter',
        points: { teleop: 2 },
        when: 'end',
        hint: 'Left in an upward-facing cell',
      },
      {
        id: 'flower',
        label: 'Pollen/nectar in an owned flower',
        kind: 'counter',
        points: { teleop: 2 },
        when: 'end',
        hint: 'Flowers where our nectar is on top',
      },
      {
        id: 'bottom',
        label: 'Flower bottom nectar bonus',
        kind: 'counter',
        points: { teleop: 5 },
        when: 'end',
        hint: 'Flowers where our nectar is lowest',
        max: null,
      },
      {
        id: 'garden',
        label: 'Pollen/nectar in our garden',
        kind: 'counter',
        points: { teleop: 1 },
        when: 'end',
        hint: 'At least partly in the zone',
      },
      { id: 'minor', label: 'Minor foul', kind: 'penalty', value: 5 },
      { id: 'major', label: 'Major foul', kind: 'penalty', value: 20 },
    ],
    penaltyMode: 'opponent',
  };
}
