/** Data, clock and sound helpers shared by the live scoring screens (Tundra Tech customization). */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { friendlyError, teamById, useRealtime, useRows, useSupabase } from '@teamhub/sdk';
import { toast } from '@teamhub/ui';
import announceUrl from '../sounds/announce-countdown.mp3';
import autoEndUrl from '../sounds/auto-end.mp3';
import chargeUrl from '../sounds/charge.mp3';
import chimesUrl from '../sounds/chimes.mp3';
import foghornUrl from '../sounds/foghorn.mp3';
import matchEndUrl from '../sounds/match-end.mp3';
import pickUpUrl from '../sounds/pick-up-controllers.mp3';
import resultsUrl from '../sounds/results.mp3';
import ready321Url from '../sounds/teleop-321.mp3';
import teleopStartUrl from '../sounds/teleop-start.mp3';
import unmuteUrl from '../sounds/unmute.mp3';
import whistleUrl from '../sounds/whistle.mp3';
import {
  ANNOUNCE,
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
    /** `leadMs`: start the clock this much later (the announcer's countdown). Uses migration 003's version. */
    control: (id: string, action: 'start' | 'pause' | 'resume' | 'finish' | 'reset' | 'abort', leadMs = 0) =>
      run('drv_match_control', { p_match: id, p_action: action, p_lead_ms: leadMs }),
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
// The team's recorded field sounds (sounds/, see sounds/README.md), with tones made in the browser as a fallback for
// any that can't load. Browsers only allow sound after a tap on the page.

/** The recording for each cue ("tick", the countdown beep, has none: it's always a tone). */
const FILES: Partial<Record<Cue, string>> = {
  announce: announceUrl,
  start: chargeUrl,
  periodEnd: autoEndUrl,
  pickUp: pickUpUrl,
  ready321: ready321Url,
  periodStart: teleopStartUrl,
  chime: chimesUrl,
  whistle: whistleUrl,
  end: matchEndUrl,
  results: resultsUrl,
  stop: foghornUrl,
  unmute: unmuteUrl,
};
/** Loudness per cue, so the quieter recordings (the chimes) match the rest. */
const GAIN: Partial<Record<Cue, number>> = { chime: 2.2, announce: 1.1, pickUp: 1.1, ready321: 1.1 };
const buffers = new Map<Cue, AudioBuffer>();
let loading: Promise<void> | null = null;

/** Downloads and decodes the recordings once (about 0.5 MB), the first time sound is turned on. */
function loadSounds() {
  if (loading || !audio) return loading;
  const ctx = audio;
  loading = Promise.all(
    Object.entries(FILES).map(async ([cue, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        buffers.set(cue as Cue, await ctx.decodeAudioData(await res.arrayBuffer()));
      } catch {
        /* this cue falls back to its tone */
      }
    }),
  ).then(() => {});
  return loading;
}

let audio: AudioContext | null = null;
export function unlockAudio(): boolean {
  try {
    audio ??= new AudioContext();
    void loadSounds();
    void audio.resume();
    return audio.state !== 'suspended';
  } catch {
    return false;
  }
}
export const audioReady = () => !!audio && audio.state === 'running';

interface Voice {
  freq: number;
  at?: number;
  length: number;
  type?: OscillatorType;
  volume?: number;
  /** Fade out over the whole note (bells, chimes) instead of holding it (buzzers). */
  decay?: boolean;
  /** Wobble in Hz (whistle). */
  vibrato?: number;
  /** Low-pass filter cutoff in Hz (foghorn, buzzer). */
  lowpass?: number;
}

function voice({ freq, at = 0, length, type = 'square', volume = 0.16, decay, vibrato, lowpass }: Voice) {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t = audio.currentTime + at;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume, t + 0.012);
  if (decay) g.gain.exponentialRampToValueAtTime(0.0008, t + length);
  else {
    g.gain.setValueAtTime(volume, t + Math.max(0.02, length - 0.04));
    g.gain.linearRampToValueAtTime(0, t + length);
  }
  let out: AudioNode = g;
  if (lowpass) {
    const f = audio.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lowpass;
    g.connect(f);
    out = f;
  }
  if (vibrato) {
    const lfo = audio.createOscillator();
    const depth = audio.createGain();
    lfo.frequency.value = 5.5;
    depth.gain.value = vibrato;
    lfo.connect(depth).connect(o.frequency);
    lfo.start(t);
    lfo.stop(t + length + 0.05);
  }
  o.connect(g);
  out.connect(audio.destination);
  o.start(t);
  o.stop(t + length + 0.05);
}

/**
 * Plays a cue. `lateMs`: how long ago it should have started (the TV heard about the match late, or the page woke up),
 * so a recording joins in at the right point and stays in time with the clock; a cue already over is skipped.
 */
export function playCue(cue: Cue, lateMs = 0) {
  if (!audioReady() || !audio) return;
  const late = Math.max(0, lateMs) / 1000;
  if (cue === 'announce') {
    // The announcer and, half a second before it ends, the charge (the clock started on "GO" in between).
    const charge = (ANNOUNCE.leadMs + ANNOUNCE.chargeMs) / 1000 - late;
    if (buffers.has('announce')) playBuffer('announce', -late);
    else announceTones(late);
    if (buffers.has('start')) playBuffer('start', charge);
    else if (charge >= 0) setTimeout(() => synth('start'), charge * 1000);
    return;
  }
  if (buffers.has(cue)) return playBuffer(cue, -late);
  if (late > 0.4) return;
  synth(cue);
}

/** Plays a recording `at` seconds from now; a negative `at` joins it that far in (skipped if it's already over). */
function playBuffer(cue: Cue, at: number) {
  const buf = buffers.get(cue);
  if (!buf || !audio || -at >= buf.duration - 0.1) return;
  const src = audio.createBufferSource();
  const g = audio.createGain();
  src.buffer = buf;
  g.gain.value = GAIN[cue] ?? 1;
  src.connect(g).connect(audio.destination);
  src.start(audio.currentTime + Math.max(0, at), Math.max(0, -at));
}

/** Without the recording: a beep for each of 3, 2, 1 and a high one on GO. */
function announceTones(late: number) {
  for (const w of [...ANNOUNCE.words, { text: 'GO!', at: 0 }]) {
    const t = (w.at + ANNOUNCE.leadMs) / 1000 - late;
    if (t >= 0)
      voice({
        freq: w.text === 'GO!' ? 1568 : 784,
        at: t,
        length: w.text === 'GO!' ? 0.5 : 0.2,
        type: 'sine',
        volume: 0.3,
      });
  }
}

/** The fallback tones, shaped like the field's cues (Competition Manual Table 9-1). */
function synth(cue: Cue) {
  switch (cue) {
    case 'start': // "Cavalry charge"
      [392, 523, 659, 784].forEach((f, i) =>
        voice({ freq: f, at: i * 0.15, length: 0.13, type: 'triangle', volume: 0.22 }),
      );
      voice({ freq: 659, at: 0.66, length: 0.16, type: 'triangle', volume: 0.22 });
      voice({ freq: 784, at: 0.84, length: 0.7, type: 'triangle', volume: 0.24 });
      break;
    case 'tick': // countdown beep, one per second
      voice({ freq: 1046, length: 0.11, type: 'sine', volume: 0.28 });
      break;
    case 'chime':
      voice({ freq: 1319, length: 1.4, type: 'sine', volume: 0.25, decay: true });
      voice({ freq: 988, at: 0.22, length: 1.6, type: 'sine', volume: 0.25, decay: true });
      break;
    case 'whistle': // "Train whistle"
      for (const f of [587, 740, 880])
        voice({ freq: f, length: 1.3, type: 'sawtooth', volume: 0.06, vibrato: 6, lowpass: 2400 });
      break;
    case 'periodEnd': // "Buzzer x 3"
      for (let i = 0; i < 3; i++)
        voice({ freq: 155, at: i * 0.38, length: 0.28, type: 'sawtooth', volume: 0.22, lowpass: 1400 });
      break;
    case 'periodStart': // "3 Bells"
      for (let i = 0; i < 3; i++) {
        voice({ freq: 1568, at: i * 0.32, length: 0.9, type: 'sine', volume: 0.22, decay: true });
        voice({ freq: 3136, at: i * 0.32, length: 0.5, type: 'sine', volume: 0.06, decay: true });
      }
      break;
    case 'end': // "3-second buzzer"
      voice({ freq: 130, length: 3, type: 'sawtooth', volume: 0.22, lowpass: 1500 });
      voice({ freq: 134, length: 3, type: 'square', volume: 0.08, lowpass: 1500 });
      break;
    case 'stop': // "Foghorn": match stopped
      voice({ freq: 87, length: 2.2, type: 'sawtooth', volume: 0.3, lowpass: 500 });
      voice({ freq: 110, length: 2.2, type: 'sawtooth', volume: 0.18, lowpass: 500 });
      break;
    case 'ready321':
      for (let i = 0; i < 3; i++) voice({ freq: 784, at: i, length: 0.2, type: 'sine', volume: 0.3 });
      break;
    case 'results':
      [523, 659, 784, 1046].forEach((f, i) =>
        voice({ freq: f, at: i * 0.12, length: i === 3 ? 0.8 : 0.12, type: 'triangle', volume: 0.2 }),
      );
      break;
    case 'unmute':
      voice({ freq: 880, length: 0.15, type: 'sine', volume: 0.25 });
      break;
    case 'pickUp':
      break;
  }
}
