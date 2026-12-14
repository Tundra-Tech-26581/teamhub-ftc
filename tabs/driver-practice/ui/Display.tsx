import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Maximize, Minimize, Volume2, VolumeX, X } from 'lucide-react';
import { IconButton, QRCode, cn } from '@teamhub/ui';
import { runtime, useRealtime, useSupabase, useTeamScope } from '@teamhub/sdk';
import {
  clock,
  cuesBetween,
  formatClock,
  matchScores,
  type Alliance,
  type AllianceScore,
  type Period,
  type Rules,
} from '../scoring';
import {
  MATCH_COLS,
  allianceLabel,
  audioReady,
  playCue,
  playRules,
  unlockAudio,
  useNow,
  useRulesets,
  useWakeLock,
  type DrvMatch,
} from './live';

/** Plays the field sounds as the clock passes them (start, end of auto, teleop start, warnings, end). */
export function useCueSounds(periods: Period[], m: DrvMatch | null, now: number, on: boolean) {
  const last = useRef<{ id: string; t: number; over: boolean } | null>(null);
  const view = m ? clock(periods, m, now) : null;
  const t = !m || !view || view.phase === 'ready' ? -1 : view.elapsedMs;
  const over = view?.phase === 'over' && m?.state !== 'aborted';
  useEffect(() => {
    if (!m) return;
    const prev = last.current;
    last.current = { id: m.id, t, over: !!over };
    // A different match, or the page just opened: start listening from here, don't replay old cues.
    if (!prev || prev.id !== m.id || !on) return;
    const cues = cuesBetween(periods, prev.t, t);
    // Ended early with the End button: still sound the buzzer.
    if (over && !prev.over && !cues.includes('end')) cues.push('end');
    for (const c of cues.slice(-2)) playCue(c);
  }, [m, t, over, on, periods]);
}

/**
 * The big screen: clock and live score of the newest match, for a TV or projector. It follows each new match on its
 * own, so it can stay open all practice. `?team=<id>` pins it to one team.
 */
export function Display() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const scopeHere = useTeamScope();
  const scope = params.get('team') ?? scopeHere;
  const key = ['driver-practice', 'display', scope];
  const latest = useQuery({
    queryKey: key,
    meta: { persist: false },
    refetchInterval: 60_000,
    queryFn: async () => {
      let q = sb
        .from('drv_matches')
        .select(MATCH_COLS)
        .neq('state', 'aborted')
        .order('created_at', { ascending: false })
        .limit(1);
      if (scope) q = q.eq('team_id', scope);
      const { data, error } = await q;
      if (error) throw error;
      return ((data ?? [])[0] as DrvMatch | undefined) ?? null;
    },
  });
  useRealtime('drv_matches', scope ? `team_id=eq.${scope}` : null, () =>
    qc.invalidateQueries({ queryKey: key }),
  );
  const sets = useRulesets();
  const m = latest.data ?? null;
  const rules = useMemo<Rules | null>(() => (m ? playRules(m, sets.data) : null), [m, sets.data]);
  const now = useNow(!!m && (m.state === 'running' || m.state === 'paused'), 100);
  const [sound, setSound] = useState(audioReady());
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [idle, setIdle] = useState(false);
  useWakeLock(true);
  useCueSounds(rules?.periods ?? [], m, now, sound);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    let t = setTimeout(() => setIdle(true), 3000);
    const move = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 3000);
    };
    window.addEventListener('pointermove', move);
    return () => {
      document.removeEventListener('fullscreenchange', f);
      window.removeEventListener('pointermove', move);
      clearTimeout(t);
    };
  }, []);

  const view = m && rules ? clock(rules.periods, m, now) : null;
  const scores = m && rules ? matchScores(rules, m.counts, m.two_alliances) : null;
  const seg = view?.segment;
  const label = !view
    ? ''
    : view.phase === 'ready'
      ? 'Get ready'
      : view.phase === 'over'
        ? m?.state === 'saved'
          ? 'Final score'
          : 'Match over'
        : seg?.isBreak
          ? 'Transition'
          : seg?.period.name;
  const liveUrl = `${location.origin}${import.meta.env.BASE_URL}driver-practice/live`;

  return (
    <div className={cn('fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white', idle && 'cursor-none')}>
      <div
        className={cn('flex items-center gap-2 px-5 py-3 transition-opacity', idle && full && 'opacity-0')}
      >
        <p className="flex-1 truncate text-[16px] text-white/70">
          {runtime().config.program.name} · Practice
          {m && sets.data?.find((s) => s.id === m.ruleset_id)
            ? ` · ${sets.data.find((s) => s.id === m.ruleset_id)!.name}`
            : ''}
        </p>
        <IconButton
          label={sound ? 'Turn sounds off' : 'Turn sounds on'}
          className="text-white hover:bg-white/10"
          onClick={() => {
            if (sound) setSound(false);
            else setSound(unlockAudio() || true);
          }}
        >
          {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
        </IconButton>
        <IconButton
          label={full ? 'Leave full screen' : 'Full screen'}
          className="text-white hover:bg-white/10"
          onClick={() => {
            const p = document.fullscreenElement
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen?.();
            // Older tablet browsers have no full screen: the page already fills the window.
            p?.catch(() => {});
          }}
        >
          {full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
        </IconButton>
        <IconButton
          label="Close"
          className="text-white hover:bg-white/10"
          onClick={() => nav('/driver-practice')}
        >
          <X className="size-5" />
        </IconButton>
      </div>

      {!m || !view || !scores || !rules ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
          <p className="text-[min(6vw,48px)] font-semibold">Waiting for a practice match</p>
          <p className="max-w-xl text-[18px] text-white/70">
            On a tablet or phone, open Driver Practice &gt; Score live. This screen follows each match by
            itself.
          </p>
          <div className="rounded-lg bg-white p-3">
            <QRCode value={liveUrl} size={180} label="Open live scoring" />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-[3vh] px-6 pb-6">
          <p
            className={cn(
              'text-[min(5vw,7vh)] font-semibold uppercase tracking-wide',
              view.warning ? 'text-amber-400' : 'text-white/80',
            )}
          >
            {label}
            {view.phase === 'paused' && <span className="ml-4 text-white/50">Paused</span>}
          </p>
          <p
            className={cn(
              'tabular font-bold leading-none',
              view.warning ? 'text-amber-400' : seg?.isBreak ? 'text-white/60' : 'text-white',
            )}
            style={{ fontSize: m.two_alliances ? 'min(22vw, 30vh)' : 'min(26vw, 34vh)' }}
            aria-live="off"
          >
            {formatClock(view.leftMs)}
          </p>
          <div
            className={cn(
              'grid w-full max-w-6xl gap-[2vw]',
              m.two_alliances ? 'grid-cols-2' : 'max-w-3xl grid-cols-1',
            )}
          >
            {(['red', 'blue'] as Alliance[])
              .filter((a) => a === 'red' || m.two_alliances)
              .map((a) => (
                <ScorePanel
                  key={a}
                  alliance={a}
                  name={m.two_alliances ? allianceLabel(m, a) : allianceLabel(m, m.our_alliance)}
                  s={scores[a]}
                  rules={rules}
                  two={m.two_alliances}
                  solo={!m.two_alliances}
                />
              ))}
          </div>
        </div>
      )}
      {sound && !audioReady() && (
        <button
          type="button"
          className="absolute inset-x-0 bottom-4 mx-auto w-fit rounded-md bg-white/15 px-4 py-2 text-[15px]"
          onClick={() => setSound(unlockAudio() || true)}
        >
          Tap here once to let this screen play sounds
        </button>
      )}
    </div>
  );
}

function ScorePanel({
  alliance,
  name,
  s,
  rules,
  two,
  solo,
}: {
  alliance: Alliance;
  name: string;
  s: AllianceScore;
  rules: Rules;
  two: boolean;
  solo: boolean;
}) {
  // Name, score, then the breakdown, each on its own row, so long team names and three-digit scores never collide.
  return (
    <div className={cn('min-w-0 rounded-xl px-[2vw] py-[1.6vh] text-center', solo ? 'bg-white/10' : alliance === 'red' ? 'bg-red-700' : 'bg-blue-700')}>
      <p className="truncate text-[min(2.4vw,4vh)] font-semibold">{name}</p>
      <p className="tabular text-[min(9vw,13vh)] font-bold leading-[1.05]">{s.total}</p>
      <div className="flex flex-wrap justify-center gap-x-[2vw] gap-y-1 text-[min(1.8vw,2.8vh)] text-white/85">
        {rules.periods.map((p) => (
          <span key={p.id} className="whitespace-nowrap">
            {p.name} <span className="tabular font-semibold text-white">{s.byPeriod[p.id] ?? 0}</span>
          </span>
        ))}
        {two && s.fromFouls > 0 && (
          <span className="whitespace-nowrap">
            Fouls <span className="tabular font-semibold text-white">+{s.fromFouls}</span>
          </span>
        )}
        {s.penalties > 0 && (rules.penaltyMode === 'subtract' || !two) && (
          <span className="whitespace-nowrap text-amber-300">
            {rules.penaltyMode === 'subtract' ? 'Penalties' : 'Fouls given'}{' '}
            <span className="tabular font-semibold">{rules.penaltyMode === 'subtract' ? `−${s.penalties}` : s.penalties}</span>
          </span>
        )}
      </div>
    </div>
  );
}
