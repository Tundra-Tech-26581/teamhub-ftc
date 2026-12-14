/** Data, clock and sound helpers shared by the live scoring screens (Tundra Tech customization). */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { friendlyError, teamById, useRealtime, useRows, useSupabase } from '@teamhub/sdk';
import { toast } from '@teamhub/ui';
import {
  normalize,
  periodsFor,
  type Alliance,
  type Counts,
  type Cue,
  type MatchState,
  type Rules,
} from '../scoring';

export interface DrvRuleset {
  id: string;
  name: string;
  season: string;
  periods: unknown;
  elements: unknown;
  penalty_mode: 'opponent' | 'subtract';
  archived: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface DrvMatch {
  id: string;
  team_id: string | null;
  ruleset_id: string | null;
  rules: { periods?: unknown; elements?: unknown; penaltyMode?: unknown };
  kind: 'full' | 'auto' | 'teleop';
  two_alliances: boolean;
  our_alliance: Alliance;
  red_label: string | null;
  blue_label: string | null;
  state: MatchState;
  started_at: string | null;
  paused_at: string | null;
  paused_ms: number;
  counts: Counts;
  driver: string | null;
  operator: string | null;
  run_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Everything but the tap log (which can be long), for screens that only show the match. */
export const MATCH_COLS =
  'id, team_id, ruleset_id, rules, kind, two_alliances, our_alliance, red_label, blue_label, state, started_at, paused_at, paused_ms, counts, driver, operator, run_id, created_by, created_at, updated_at';

export const rulesOfSet = (r: DrvRuleset): Rules => normalize(r);

/** The rules a match plays by: its copy once started, otherwise the rule set as it is now. */
export function rulesOfMatch(m: DrvMatch, sets: DrvRuleset[] | undefined): Rules {
  const own = normalize(m.rules ?? {});
  if (m.state !== 'ready' && own.periods.length) return own;
  const set = sets?.find((s) => s.id === m.ruleset_id);
  return set ? rulesOfSet(set) : own;
}

/** The rules a match plays by, limited to the periods its run type plays. */
export function playRules(m: DrvMatch, sets: DrvRuleset[] | undefined): Rules {
  const r = rulesOfMatch(m, sets);
  return { ...r, periods: periodsFor(r, m.kind) };
}

export function useRulesets() {
  return useRows<DrvRuleset>(['driver-practice', 'rulesets'], (sb) =>
    sb.from('drv_rulesets').select('*').order('updated_at', { ascending: false }),
  );
}

export function allianceLabel(
  m: Pick<DrvMatch, 'red_label' | 'blue_label' | 'team_id' | 'our_alliance'>,
  a: Alliance,
): string {
  const own = a === 'red' ? m.red_label : m.blue_label;
  if (own) return own;
  if (a === m.our_alliance) {
    const t = teamById(m.team_id);
    if (t) return `${t.number} ${t.name}`;
  }
  return a === 'red' ? 'Red' : 'Blue';
}

/** One match, kept live: realtime pushes, plus `apply` for the row an RPC returned. */
export function useMatch(id: string | undefined) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const key = ['driver-practice', 'match', id];
  const q = useQuery({
    queryKey: key,
    enabled: !!id,
    meta: { persist: false },
    queryFn: async () => {
      const { data, error } = await sb.from('drv_matches').select(MATCH_COLS).eq('id', id!).maybeSingle();
      if (error) throw error;
      return data as DrvMatch | null;
    },
  });
  // Ignore pushes while our own taps are in flight; the last tap's reply brings everything.
  const inFlight = useRef(0);
  useRealtime(
    'drv_matches',
    id ? `id=eq.${id}` : null,
    () => {
      if (!inFlight.current) qc.invalidateQueries({ queryKey: key });
    },
    !!id,
  );
  return { ...q, inFlight, key };
}

/** Sends one action/tap to the server with an optimistic update; replies that arrive out of order are skipped. */
export function useMatchActions(match: ReturnType<typeof useMatch>) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const seq = useRef(0);
  const run = async (fn: string, args: Record<string, unknown>, optimistic?: (m: DrvMatch) => DrvMatch) => {
    const mine = ++seq.current;
    match.inFlight.current++;
    if (optimistic) qc.setQueryData<DrvMatch | null>(match.key, (m) => (m ? optimistic(m) : m));
    const { data, error } = await sb.rpc(fn, args);
    match.inFlight.current--;
    if (error) {
      toast.error(friendlyError(error));
      qc.invalidateQueries({ queryKey: match.key });
      return null;
    }
    const row = data as DrvMatch;
    if (mine === seq.current) qc.setQueryData(match.key, { ...row });
    return row;
  };
  return {
    control: (id: string, action: 'start' | 'pause' | 'resume' | 'finish' | 'reset' | 'abort') =>
      run('drv_match_control', { p_match: id, p_action: action }),
    score: (
      id: string,
      key: string,
      delta: number,
      max: number | null,
      value: unknown,
      optimistic: (m: DrvMatch) => DrvMatch,
    ) =>
      run(
        'drv_match_score',
        { p_match: id, p_key: key, p_delta: delta, p_max: max, p_value: value === undefined ? null : value },
        optimistic,
      ),
  };
}

/** Server time minus this device's time, measured once per screen. */
export function useServerOffset(): number {
  const sb = useSupabase();
  const q = useQuery({
    queryKey: ['driver-practice', 'server-offset'],
    meta: { persist: false },
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const t0 = Date.now();
      const { data, error } = await sb.rpc('drv_now');
      const t1 = Date.now();
      if (error || !data) return 0;
      return Date.parse(data as string) - (t0 + t1) / 2;
    },
  });
  return q.data ?? 0;
}

/** Server-time "now", refreshed several times a second while `on`. */
export function useNow(on: boolean, every = 100): number {
  const offset = useServerOffset();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [on, every]);
  return now + offset;
}

/** Keeps the screen awake while mounted (where the browser allows it). */
export function useWakeLock(on = true) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let gone = false;
    const get = () =>
      (
        navigator as unknown as {
          wakeLock: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
        }
      ).wakeLock
        .request('screen')
        .then((l) => {
          if (gone) void l.release();
          else lock = l;
        })
        .catch(() => {});
    void get();
    const vis = () => document.visibilityState === 'visible' && void get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', vis);
      void lock?.release();
    };
  }, [on]);
}

// ── Sounds ──────────────────────────────────────────────────────────────────
// Made in the browser (no files to download). Browsers only allow sound after a tap on the page.

let audio: AudioContext | null = null;
export function unlockAudio(): boolean {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    return audio.state !== 'suspended';
  } catch {
    return false;
  }
}
export const audioReady = () => !!audio && audio.state === 'running';

function tone(freq: number, start: number, length: number, type: OscillatorType = 'square', volume = 0.18) {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t = audio.currentTime + start;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume, t + 0.01);
  g.gain.setValueAtTime(volume, t + length - 0.03);
  g.gain.linearRampToValueAtTime(0, t + length);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + length + 0.02);
}

export function playCue(cue: Cue) {
  if (!audioReady()) return;
  if (cue === 'start') {
    tone(523, 0, 0.18);
    tone(659, 0.2, 0.18);
    tone(784, 0.4, 0.5);
  } else if (cue === 'period') {
    tone(440, 0, 0.6, 'sawtooth', 0.14);
  } else if (cue === 'warning') {
    tone(880, 0, 0.12);
    tone(880, 0.2, 0.12);
    tone(880, 0.4, 0.12);
  } else {
    tone(196, 0, 1.2, 'sawtooth', 0.2);
  }
}
