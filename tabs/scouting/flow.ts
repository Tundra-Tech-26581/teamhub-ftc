/**
 * Match-day scouting logic with no React or network in it, so it can be tested on its own:
 * stations ("Red 1"), the next match to scout, coverage of every robot in every played match, and how to treat an
 * upload error from the offline queue.
 */
import type { FtcMatch, FtcMatchTeam } from '@teamhub/sdk/ftcscout';

export const STATIONS = ['Red 1', 'Red 2', 'Blue 1', 'Blue 2'] as const;
export type Station = (typeof STATIONS)[number];

const STATION_ORDER: Record<string, number> = { one: 1, two: 2, three: 3, '1': 1, '2': 2, '3': 3 };
/** FTCScout names stations "One"/"Two"; other sources use "Red1" or "1". */
const stationRank = (s: string) =>
  STATION_ORDER[s.toLowerCase().match(/(one|two|three|\d)$/)?.[1] ?? ''] ?? 9;

/** The match's teams as stations, in field order: Red 1, Red 2, Blue 1, Blue 2. */
export function stationsOf(m: Pick<FtcMatch, 'teams'>): { station: Station; team: FtcMatchTeam }[] {
  const out: { station: Station; team: FtcMatchTeam }[] = [];
  for (const side of ['Red', 'Blue'] as const) {
    const ts = m.teams
      .filter((t) => t.alliance === side)
      .sort((a, b) => stationRank(a.station) - stationRank(b.station) || a.station.localeCompare(b.station));
    ts.slice(0, 2).forEach((team, i) => out.push({ station: `${side} ${i + 1}` as Station, team }));
  }
  return out;
}

export function teamAt(m: Pick<FtcMatch, 'teams'> | undefined, station: Station | null): number | null {
  if (!m || !station) return null;
  return stationsOf(m).find((s) => s.station === station)?.team.teamNumber ?? null;
}

/** Matches a scout works through, in schedule order: every qualification match, plus playoff matches once scheduled. */
export function scoutableMatches(all: FtcMatch[]): FtcMatch[] {
  return all.filter((m) => m.tournamentLevel === 'Quals' || !m.hasBeenPlayed).sort((a, b) => a.id - b.id);
}

/** The match after `label` in schedule order (null at the end). */
export function nextMatch(
  list: FtcMatch[],
  label: string,
  labelOf: (m: FtcMatch) => string,
): FtcMatch | null {
  const i = list.findIndex((m) => labelOf(m) === label);
  return i >= 0 ? (list[i + 1] ?? null) : null;
}

/** How many matches the field has already played past the one being scouted (0 when caught up or ahead). */
export function matchesBehind(list: FtcMatch[], label: string, labelOf: (m: FtcMatch) => string): number {
  const i = list.findIndex((m) => labelOf(m) === label);
  if (i < 0) return 0;
  const firstUnplayed = list.findIndex((m) => !m.hasBeenPlayed);
  const live = firstUnplayed < 0 ? list.length : firstUnplayed;
  return Math.max(0, live - i - 1);
}

export type CellState = 'done' | 'waiting' | 'missing' | 'upcoming' | 'ours';
export interface CoverageRow {
  match: FtcMatch;
  label: string;
  cells: { station: Station; team: number; state: CellState }[];
}

/**
 * Every robot slot of every match: scouted, waiting to upload (in this phone's queue), missing (played, nobody
 * scouted it) or still to come. Our own teams are marked separately; nobody scouts them.
 */
export function coverage(
  matches: FtcMatch[],
  labelOf: (m: FtcMatch) => string,
  scouted: Set<string>,
  waiting: Set<string>,
  ours: number[],
): { rows: CoverageRow[]; done: number; missing: number; played: number } {
  let done = 0;
  let missing = 0;
  let played = 0;
  const rows = scoutableMatches(matches).map((m) => {
    const label = labelOf(m);
    const cells = stationsOf(m).map(({ station, team }) => {
      const key = slotKey(label, team.teamNumber);
      const state: CellState = ours.includes(team.teamNumber)
        ? 'ours'
        : scouted.has(key)
          ? 'done'
          : waiting.has(key)
            ? 'waiting'
            : m.hasBeenPlayed
              ? 'missing'
              : 'upcoming';
      if (m.hasBeenPlayed && state !== 'ours') {
        played++;
        if (state === 'missing') missing++;
        else done++;
      }
      return { station, team: team.teamNumber, state };
    });
    return { match: m, label, cells };
  });
  return { rows, done, missing, played };
}

export const slotKey = (matchLabel: string, team: number) => `${matchLabel.toUpperCase()}#${team}`;

/**
 * What to do with a queued entry after an upload attempt. A duplicate means an earlier attempt already got through
 * (the entry's id is made on the phone), so it counts as uploaded. Permission and validation errors won't fix
 * themselves, so the scout is asked; anything else (no signal, timeouts, server hiccups) is retried.
 */
export function uploadOutcome(
  error: { code?: string; message?: string } | null,
): 'uploaded' | 'retry' | 'needs-attention' {
  if (!error) return 'uploaded';
  if (error.code === '23505') return 'uploaded';
  if (
    error.code === '42501' ||
    error.code === '23514' ||
    error.code === '23502' ||
    error.code === '22P02' ||
    error.code === 'PGRST301'
  )
    return 'needs-attention';
  return 'retry';
}

/** A random UUID that also works on plain-http pages (a test server on the LAN), where crypto.randomUUID is missing. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface ParsedMatch {
  n: number;
  red: number[];
  blue: number[];
  /** Printed start time, minutes after midnight (10:30 AM = 630), when the schedule shows one. */
  time?: number;
}

/** A match where the photo text was missing or garbled a team number: null = fill it in from the paper. */
export interface IncompleteMatch {
  n: number;
  slots: (number | null)[];
  time?: number;
}

export interface ParsedSchedule {
  matches: ParsedMatch[];
  incomplete: IncompleteMatch[];
  skipped: string[];
}

const TIME = /\b\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?\b/gi;

/** "10:30AM", "12:01 PM", "1:05" → minutes after midnight. Without AM/PM, 1:00 to 6:59 is afternoon (events run by day). */
export function clockMinutes(s: string): number | null {
  const m = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  else if (ap === 'am' && h === 12) h = 0;
  else if (!ap && h >= 1 && h <= 6) h += 12;
  return h * 60 + min;
}

/** 630 → "10:30 AM". */
export function clockText(min: number): string {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const withTime = <T extends object>(m: T, time: number | null | undefined): T => (time == null ? m : { ...m, time });
// "Qualification 12", "Qual 12", "Q12", "Match 12"; only "Qualification" may stand alone (its number on the next line),
// since a table header says just "Match".
const ANCHOR = /^(?:(?:qualification|qual)\s*#?\s*(\d{1,3})?|(?:q|match)\s*#?\s*(\d{1,3}))$/i;

/**
 * Reads a match schedule pasted from a printout, a PDF or typed by hand. Two layouts:
 * - one match per line ("Q12  10:42 AM  Field 1  11111  22222*  33333  44444", or just four team numbers);
 * - one cell per line, as Google Lens copies a photo of the FTC schedule table ("Qualification 12", "1", "11111", …).
 */
export function parseSchedule(text: string): ParsedSchedule {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const anchors = lines.filter((l) => ANCHOR.test(l)).length;
  const rows = parseRows(lines);
  if (anchors >= 2) {
    const cols = parseCells(lines);
    if (cols.matches.length + cols.incomplete.length > rows.matches.length) return cols;
  }
  return rows;
}

/** "Q12 10:42 AM 1 11111 22222 33333 44444": the first number is the match, the last four the teams. */
function parseRows(lines: string[]): ParsedSchedule {
  const matches: ParsedMatch[] = [];
  const skipped: string[] = [];
  for (const line of lines) {
    // Times (10:42, 9:05 AM) and dates aren't team numbers.
    const cleaned = line.replace(TIME, ' ').replace(/\b\d{1,4}[/-]\d{1,2}([/-]\d{2,4})?\b/g, ' ');
    const nums = (cleaned.match(/\d+/g) ?? []).map(Number).filter((x) => x > 0);
    if (nums.length < 4 || nums.length > 7) {
      if (/\d/.test(line)) skipped.push(line);
      continue;
    }
    const teams = nums.slice(-4);
    const n = nums.length >= 5 ? nums[0] : (matches.at(-1)?.n ?? 0) + 1;
    // Headers like "Red 1 Red 2 Blue 1 Blue 2" have numbers too, but never four single digits as teams.
    if (n > 999 || teams.some((t) => t > 99999) || Math.max(...teams) < 10) {
      skipped.push(line);
      continue;
    }
    // A match that appears twice (two copies pasted) keeps the last one.
    const i = matches.findIndex((m) => m.n === n);
    const time = line.match(TIME)?.[0];
    const m = withTime({ n, red: teams.slice(0, 2), blue: teams.slice(2) }, time ? clockMinutes(time) : null);
    if (i >= 0) matches[i] = m;
    else matches.push(m);
  }
  return { matches: matches.sort((a, b) => a.n - b.n), incomplete: [], skipped };
}

/** A text-recognition misread of a number: O/o for 0, l/I/| for 1, S for 5 ("2O139" → 20139). */
function misreadNumber(token: string): number | null {
  if (!/^[\dOolI|S]{3,6}\*?$/.test(token) || (token.match(/\d/g) ?? []).length < 2) return null;
  return Number(token.replace(/\*$/, '').replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/S/g, '5'));
}

/**
 * One cell per line (Google Lens on a photo of the table). Each "Qualification N" starts a match and the next four
 * team numbers are its Red 1, Red 2, Blue 1, Blue 2. On a tilted photo Lens can read a row's Blue 2 cell before that
 * row's time and match name; such a number shows up as a fifth number at the end of the match before, so it is carried
 * forward and put back in the Blue 2 seat. A garbled cell (not a number) keeps its seat as a blank to fill in.
 */
function parseCells(lines: string[]): ParsedSchedule {
  type Seg = { n: number; cells: (number | null)[]; time?: number };
  const segs: Seg[] = [];
  const skipped: string[] = [];
  let before: (number | null)[] = [];
  let expectNumber = false;
  // Lens reads each row's start time just before its "Qualification N".
  let pendingTime: number | undefined;
  for (const line of lines) {
    const anchor = line.match(ANCHOR);
    if (anchor) {
      const num = anchor[1] ?? anchor[2];
      const n = num ? Number(num) : (segs.at(-1)?.n ?? 0) + 1;
      segs.push({ n, cells: [], time: pendingTime });
      pendingTime = undefined;
      expectNumber = !num;
      continue;
    }
    const cur = segs.at(-1);
    const clock = line.match(TIME)?.[0];
    if (clock) {
      const t = clockMinutes(clock) ?? undefined;
      // A time right after a match name with none yet ("Qualification 1", "10:30 AM") is that match's.
      if (cur && cur.time == null && !cur.cells.length && pendingTime == null) cur.time = t;
      else pendingTime = t;
    }
    const rest = line.replace(TIME, ' ').trim();
    if (!rest) continue;
    // "Qualification" alone, then its number on the next line.
    if (expectNumber && cur && /^\d{1,3}$/.test(rest) && Number(rest) === (segs.at(-2)?.n ?? 0) + 1) {
      cur.n = Number(rest);
      expectNumber = false;
      continue;
    }
    expectNumber = false;
    const tokens = rest.split(/\s+/);
    const cells: (number | null)[] = [];
    let words = false;
    for (const t of tokens) {
      const plain = /^\d+\*?$/.test(t) ? Number(t.replace('*', '')) : misreadNumber(t);
      if (plain != null) {
        // Field numbers (1, 2) and other single digits aren't teams.
        if (plain >= 10 && plain <= 99999) cells.push(plain);
      } else if (/^[A-Za-z]{1,2}$/.test(t)) {
        // "L" or "I" read for a field number.
      } else if (/[^ -~]/.test(t) || /\d/.test(t)) {
        // Garbled cell (other scripts, digits mixed with letters): a seat to fill in from the paper.
        cells.push(null);
      } else {
        words = true;
      }
    }
    // Headers and labels ("Red 1", "Teams: 19", "Meet 2") aren't schedule cells.
    if (words) {
      if (/\d/.test(line)) skipped.push(line);
      continue;
    }
    if (cur) cur.cells.push(...cells);
    else before.push(...cells);
  }

  const matches: ParsedMatch[] = [];
  const incomplete: IncompleteMatch[] = [];
  for (const seg of segs) {
    // Numbers read before this match's name belong to it, in the Blue 2 seat.
    const carried = before;
    const own = seg.cells;
    let slots: (number | null)[];
    if (carried.length + own.length >= 4 && own.length <= 4) {
      const fromOwn = own.slice(0, 4 - carried.length);
      slots = [...fromOwn, ...carried].slice(0, 4);
      before = own.slice(fromOwn.length);
    } else if (own.length > 4) {
      slots = own.slice(0, 4);
      before = own.slice(4);
    } else {
      slots = [...own, ...carried];
      before = [];
    }
    if (slots.length === 4 && slots.every((x) => x != null)) {
      const t = slots as number[];
      matches.push(withTime({ n: seg.n, red: t.slice(0, 2), blue: t.slice(2) }, seg.time));
    } else {
      incomplete.push(withTime({ n: seg.n, slots: [...slots, null, null, null, null].slice(0, 4) }, seg.time));
    }
  }
  const byN = new Map(matches.map((m) => [m.n, m]));
  return {
    matches: [...byN.values()].sort((a, b) => a.n - b.n),
    incomplete: incomplete.filter((m) => !byN.has(m.n)).sort((a, b) => a.n - b.n),
    skipped,
  };
}

/** "2026-12-12T19:30:00Z" in "America/Anchorage" → "2026-12-12T10:30:00-09:00" (the clock on the wall, with its offset). */
export function isoInZone(iso: string, timeZone: string | null | undefined): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: timeZone || undefined,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'longOffset',
      })
        .formatToParts(d)
        .map((p) => [p.type, p.value]),
    );
    const off = /GMT([+-]\d{2}:\d{2})/.exec(parts.timeZoneName)?.[1] ?? '+00:00';
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${off}`;
  } catch {
    return null;
  }
}

/**
 * FTCScout's qualification schedule as a saved schedule (with start times), so the server can send match notifications
 * when FTCScout has the schedule and nobody typed one in. Also the first match not yet played, or null.
 */
export function scheduleFromFtc(
  matches: FtcMatch[],
  timeZone: string | null | undefined,
): { schedule: { n: number; red: number[]; blue: number[]; at?: string }[]; nowPlaying: number | null } {
  const quals = matches.filter((m) => m.tournamentLevel === 'Quals').sort((a, b) => a.matchNum - b.matchNum);
  const seat = (m: FtcMatch, alliance: 'Red' | 'Blue') =>
    stationsOf(m)
      .filter((s) => s.station.startsWith(alliance))
      .map((s) => s.team.teamNumber);
  const schedule = quals.slice(0, 300).map((m) => {
    const at = m.scheduledStartTime ? isoInZone(m.scheduledStartTime, timeZone) : null;
    const row = { n: m.matchNum, red: seat(m, 'Red'), blue: seat(m, 'Blue') };
    return at ? { ...row, at } : row;
  });
  const next = quals.find((m) => !m.hasBeenPlayed);
  return { schedule, nowPlaying: quals.some((m) => m.hasBeenPlayed) ? (next?.matchNum ?? null) : null };
}

/**
 * Minutes the event is running late (negative: early), the same way the server judges it for notifications: when the
 * match now on the field was marked, compared with its printed time. Trusted for 12 hours, kept to −30…180.
 */
export function delayMinutes(
  matches: Pick<FtcMatch, 'matchNum' | 'tournamentLevel' | 'scheduledStartTime'>[],
  nowPlaying: number | null,
  nowPlayingAt: string | null | undefined,
  now = Date.now(),
): number {
  if (nowPlaying == null || !nowPlayingAt) return 0;
  const marked = Date.parse(nowPlayingAt);
  const at = matches.find((m) => m.tournamentLevel === 'Quals' && m.matchNum === nowPlaying)?.scheduledStartTime;
  if (!at || Number.isNaN(marked) || marked < now - 12 * 3600_000) return 0;
  return Math.max(-30, Math.min(180, Math.round((marked - Date.parse(at)) / 60_000)));
}
