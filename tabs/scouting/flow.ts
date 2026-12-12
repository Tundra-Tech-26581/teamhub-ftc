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
