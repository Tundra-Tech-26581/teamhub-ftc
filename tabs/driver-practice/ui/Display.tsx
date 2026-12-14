import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  LayoutDashboard,
  Maximize,
  Minimize,
  Settings2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { IconButton, Menu, QRCode, cn } from '@teamhub/ui';
import { BOARD_DEFAULT, Board } from './Board';
import { BoardCardsDialog } from './BoardCards';
import { runtime, useRealtime, useSupabase, useTeamScope } from '@teamhub/sdk';
import {
  clock,
  ANNOUNCE,
  countdownWord,
  countsAt,
  formatClock,
  isEndScored,
  matchScores,
  segments,
  timedCues,
  type Alliance,
  type AllianceScore,
  type ClockView,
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

/**
 * Plays the field sounds as the clock passes them (start, countdown beeps, end of auto, transition 3-2-1, driver-
 * controlled start, chime and whistle, end buzzer), and the foghorn when a running match is stopped.
 */
export function useCueSounds(periods: Period[], m: DrvMatch | null, now: number, on: boolean) {
  const last = useRef<{ id: string; t: number; over: boolean; state: string } | null>(null);
  // A match started with the announcer: its cue plays the charge too, so the clock-start charge is skipped.
  const announced = useRef<string | null>(null);
  const view = m ? clock(periods, m, now) : null;
  const t = !m || !view || view.phase === 'ready' ? -Infinity : view.elapsedMs;
  const over = view?.phase === 'over' && m?.state !== 'aborted';
  const state = m?.state ?? '';
  useEffect(() => {
    if (!m) return;
    const prev = last.current;
    last.current = { id: m.id, t, over: !!over, state };
    // A different match, or the page just opened: start listening from here, don't replay old cues.
    if (!prev || prev.id !== m.id || !on) return;
    const wasLive = prev.state === 'running' || prev.state === 'paused';
    if (wasLive && (state === 'aborted' || state === 'ready')) return playCue('stop');
    if (state === 'saved' && prev.state !== 'saved') return playCue('results');
    if (t === -Infinity) return;
    // Just started: the announcer (if Start used it) or the charge. This screen may hear about the start a moment late,
    // so the recordings join in partway and stay in time with the clock.
    const from = prev.t === -Infinity ? (t < 0 ? -ANNOUNCE.leadMs - 1 : -1) : prev.t;
    const cues = timedCues(periods, from, t);
    if (cues.some((c) => c.cue === 'announce')) announced.current = m.id;
    if (announced.current === m.id) cues.splice(0, cues.length, ...cues.filter((c) => c.cue !== 'start'));
    // Ended early with the End button: still sound the buzzer.
    if (over && !prev.over && !cues.some((c) => c.cue === 'end')) cues.push({ cue: 'end', at: t });
    // After a hiccup (a sleeping tab), play only the latest couple of cues rather than a burst.
    for (const c of cues.slice(-2)) playCue(c.cue, Math.max(0, t - c.at));
  }, [m, t, over, on, periods, state]);
}

/** Colors of each moment of the match, for the background glow and the clock. */
function mood(view: ClockView | null, m: DrvMatch | null): { glow: string; glow2: string; clock: string } {
  if (!view || !m) return { glow: '#4f46e5', glow2: '#0e7490', clock: 'text-white' };
  if (m.state === 'aborted') return { glow: '#52525b', glow2: '#27272a', clock: 'text-white/40' };
  if (view.phase === 'over') return { glow: '#ca8a04', glow2: '#7c3aed', clock: 'text-white' };
  if (view.phase === 'ready' || view.phase === 'countdown')
    return { glow: '#4f46e5', glow2: '#0e7490', clock: 'text-white' };
  if (view.leftMs <= 5000 && !view.segment?.isBreak)
    return { glow: '#dc2626', glow2: '#9a3412', clock: 'text-red-400' };
  if (view.warning) return { glow: '#d97706', glow2: '#b45309', clock: 'text-amber-300' };
  if (view.segment?.isBreak) return { glow: '#475569', glow2: '#334155', clock: 'text-white/70' };
  if (view.segment?.period.auto) return { glow: '#7c3aed', glow2: '#2563eb', clock: 'text-white' };
  return { glow: '#059669', glow2: '#0891b2', clock: 'text-white' };
}

/**
 * The big screen: clock and live score of the newest match, for a TV or projector. It follows each new match on its
 * own, so it can stay open all practice. `?team=<id>` pins it to one team.
 */
/** This screen's own settings (each TV or laptop keeps its own). */
interface DisplayPrefs {
  /** After the buzzer, keep showing the score as it was until the scorer saves the final score. */
  hold: boolean;
  /** Minutes to keep showing a saved final score before going back to the waiting screen; 0 = until the next match. */
  finalMinutes: number;
  /** Between matches, show the team board (clock, schedule, tasks, repairs…) instead of the waiting screen. */
  board: boolean;
  /** The board's cards, in order; null = BOARD_DEFAULT. */
  cards: string[] | null;
}
const PREFS_KEY = 'teamhub:drv:display';
function readPrefs(): DisplayPrefs {
  try {
    return {
      hold: false,
      finalMinutes: 5,
      board: true,
      cards: null,
      ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<DisplayPrefs>),
    };
  } catch {
    return { hold: false, finalMinutes: 5, board: true, cards: null };
  }
}

/**
 * Whether the newest match is old news, so the TV goes back to its waiting screen: a cancelled match after a few
 * seconds, a saved one after the chosen minutes, and matches left unfinished (never started, paused or never saved)
 * after a while.
 */
export function isStale(m: DrvMatch, view: ClockView, nowMs: number, finalMinutes: number): boolean {
  const quiet = nowMs - Date.parse(m.updated_at);
  if (m.state === 'aborted') return quiet > 15_000;
  if (m.state === 'saved') return finalMinutes > 0 && quiet > finalMinutes * 60_000;
  if (m.state === 'ready' || m.state === 'paused') return quiet > 30 * 60_000;
  return view.phase === 'over' && quiet > 15 * 60_000;
}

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
      let q = sb.from('drv_matches').select(MATCH_COLS).order('created_at', { ascending: false }).limit(1);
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
  const live = !!m && (m.state === 'running' || m.state === 'paused');
  // Ticks fast during a match, and once a second otherwise (to notice when the last match gets old).
  const now = useNow(true, live ? 100 : 1000);
  const [prefs, setPrefsState] = useState(readPrefs);
  const setPrefs = (p: DisplayPrefs) => {
    setPrefsState(p);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch {
      /* fine: kept until the page closes */
    }
  };
  const [sound, setSound] = useState(audioReady());
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [idle, setIdle] = useState(false);
  const [picking, setPicking] = useState(false);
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

  const fullView = m && rules ? clock(rules.periods, m, now) : null;
  const stale = !!m && !!fullView && isStale(m, fullView, now, prefs.finalMinutes);
  // The last saved match, for a line on the waiting screen.
  const lastSaved =
    stale && m?.state === 'saved' && rules ? { m, s: matchScores(rules, m.counts, m.two_alliances) } : null;
  const view = stale ? null : fullView;
  // "Hold the score": after the buzzer, show the score as it stood at the buzzer until the final score is saved. It's
  // replayed from the match's tap log (exact, even for a screen opened later); until that loads, what this screen saw
  // before the buzzer.
  const beforeBuzzer = useRef<{ id: string; counts: DrvMatch['counts'] } | null>(null);
  if (m && fullView && fullView.phase !== 'over') beforeBuzzer.current = { id: m.id, counts: m.counts };
  const holding = prefs.hold && fullView?.phase === 'over' && m?.state !== 'saved' && m?.state !== 'aborted';
  const log = useQuery({
    queryKey: ['driver-practice', 'log', m?.id],
    enabled: holding && !!m,
    staleTime: Infinity,
    meta: { persist: false },
    queryFn: async () =>
      (await sb.from('drv_matches').select('log').eq('id', m!.id).maybeSingle()).data?.log ?? null,
  });
  const heldCounts =
    holding && m && rules && fullView
      ? log.data
        ? countsAt(rules, log.data, fullView.elapsedMs)
        : beforeBuzzer.current?.id === m.id
          ? beforeBuzzer.current.counts
          : m.counts
      : null;
  const scores = m && rules && !stale ? matchScores(rules, heldCounts ?? m.counts, m.two_alliances) : null;
  const seg = view?.segment;
  const final = view?.phase === 'over' && m?.state === 'saved';
  const counting = view?.phase === 'over' && m?.state !== 'saved' && m?.state !== 'aborted';
  const lastSeconds = view?.phase === 'running' && !seg?.isBreak && view.leftMs <= 5000;
  // The announcer's "3, 2, 1, GO!" takes over the clock until the match starts.
  const word =
    view?.phase === 'countdown' || view?.phase === 'running' ? countdownWord(view.elapsedMs) : null;
  const label = !view
    ? ''
    : m?.state === 'aborted'
      ? 'Match stopped'
      : view.phase === 'ready'
        ? 'Get ready'
        : view.phase === 'countdown' || (view.phase === 'paused' && view.elapsedMs < 0)
          ? 'This match begins in'
          : final
            ? 'Final score'
            : view.phase === 'over'
              ? 'Match over'
              : seg?.isBreak
                ? 'Drivers, pick up your controllers'
                : seg?.period.name;
  const liveUrl = `${location.origin}${import.meta.env.BASE_URL}driver-practice/live`;
  const colors = mood(view, m);
  const setName = m ? sets.data?.find((s) => s.id === m.ruleset_id)?.name : undefined;
  const winner: Alliance | 'tie' | null =
    final && m?.two_alliances && scores
      ? scores.red.total === scores.blue.total
        ? 'tie'
        : scores.red.total > scores.blue.total
          ? 'red'
          : 'blue'
      : null;

  return (
    <div
      className={cn(
        'dp-root fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#07080d] text-white',
        idle && 'cursor-none',
      )}
    >
      <style>{CSS}</style>
      {/* Slowly drifting colored glow behind everything; its colors follow the match (auto, transition, warning…). */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div
          className="dp-glow absolute -left-[20%] -top-[30%] size-[80vmax] rounded-full opacity-35 blur-[120px] transition-[background-color] duration-1000"
          style={{ backgroundColor: colors.glow }}
        />
        <div
          className="dp-glow2 absolute -bottom-[35%] -right-[20%] size-[75vmax] rounded-full opacity-30 blur-[120px] transition-[background-color] duration-1000"
          style={{ backgroundColor: colors.glow2 }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.65))]" />
        <div className="dp-grid absolute inset-0 opacity-[0.06]" />
      </div>

      <div
        className={cn(
          'relative flex items-center gap-3 px-6 py-3 transition-opacity duration-500',
          idle && full && 'opacity-0',
        )}
      >
        <p className="flex-1 truncate text-[15px] font-medium tracking-wide text-white/60">
          {runtime().config.program.name}
          <span className="mx-2 text-white/25">/</span>
          Practice{setName ? ` · ${setName}` : ''}
        </p>
        <Menu
          label="This screen"
          trigger={
            <IconButton label="Display settings" className="text-white hover:bg-white/10">
              <Settings2 className="size-5" />
            </IconButton>
          }
          items={[
            {
              label: 'Show the team board between matches',
              hint: 'Clock, schedule, tasks, repairs and more',
              icon: prefs.board ? <Check /> : <span />,
              onSelect: () => setPrefs({ ...prefs, board: !prefs.board }),
            },
            prefs.board && {
              label: 'Choose board cards…',
              icon: <LayoutDashboard />,
              onSelect: () => setPicking(true),
            },
            {
              separatorBefore: true,
              label: 'Hold the score after the buzzer',
              hint: 'Until the scorer saves the final score',
              icon: prefs.hold ? <Check /> : <span />,
              onSelect: () => setPrefs({ ...prefs, hold: !prefs.hold }),
            },
            ...[2, 5, 15, 0].map((n, i) => ({
              label: n ? `Show the final score for ${n} min` : 'Show the final score until the next match',
              icon: prefs.finalMinutes === n ? <Check /> : <span />,
              separatorBefore: i === 0,
              onSelect: () => setPrefs({ ...prefs, finalMinutes: n }),
            })),
          ]}
          footer="Saved on this screen only."
        />
        <IconButton
          label={sound ? 'Turn sounds off' : 'Turn sounds on'}
          className="text-white hover:bg-white/10"
          onClick={() => {
            if (sound) setSound(false);
            else {
              setSound(unlockAudio() || true);
              setTimeout(() => playCue('unmute'), 400);
            }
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

      {(!m || !view || !scores || !rules) && prefs.board ? (
        <Board
          teamId={scope}
          cards={prefs.cards ?? BOARD_DEFAULT}
          liveUrl={liveUrl}
          lastMatch={
            lastSaved && (
              <p className="w-fit rounded-full bg-white/10 px-5 py-1.5 text-[min(1.7vw,2.6vh)] text-white/75">
                Last match:{' '}
                {lastSaved.m.two_alliances
                  ? `${allianceLabel(lastSaved.m, 'red')} ${lastSaved.s.red.total} – ${lastSaved.s.blue.total} ${allianceLabel(lastSaved.m, 'blue')}`
                  : `${allianceLabel(lastSaved.m, lastSaved.m.our_alliance)} ${lastSaved.s.red.total} points`}
              </p>
            )
          }
        />
      ) : !m || !view || !scores || !rules ? (
        <div className="relative flex flex-1 flex-col items-center justify-center gap-7 p-6 text-center">
          <div className="relative grid place-items-center">
            <span className="dp-ring absolute size-56 rounded-full border border-white/20" />
            <span className="dp-ring dp-ring-2 absolute size-56 rounded-full border border-white/20" />
            <div className="relative rounded-2xl bg-white p-3 shadow-2xl shadow-indigo-500/30">
              <QRCode value={liveUrl} size={170} label="Open live scoring" />
            </div>
          </div>
          <p className="text-[min(5.5vw,46px)] font-semibold tracking-tight">Waiting for a practice match</p>
          {lastSaved && (
            <p className="rounded-full bg-white/10 px-5 py-1.5 text-[17px] text-white/75">
              Last match:{' '}
              {lastSaved.m.two_alliances
                ? `${allianceLabel(lastSaved.m, 'red')} ${lastSaved.s.red.total} – ${lastSaved.s.blue.total} ${allianceLabel(lastSaved.m, 'blue')}`
                : `${allianceLabel(lastSaved.m, lastSaved.m.our_alliance)} ${lastSaved.s.red.total} points`}
            </p>
          )}
          <p className="max-w-xl text-[18px] text-white/60">
            Scan to score on a phone or tablet, or open Driver Practice &gt; Score live. This screen follows
            each match by itself.
          </p>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-[2.2vh] px-[3vw] pb-[3vh]">
          <Timeline periods={rules.periods} view={view} />
          <p
            key={label}
            className={cn(
              'dp-in text-center font-semibold uppercase tracking-[0.18em] transition-colors',
              seg?.isBreak && view.phase === 'running' ? 'text-[min(3.4vw,5vh)]' : 'text-[min(4.6vw,6.5vh)]',
              view.warning || lastSeconds ? colors.clock : 'text-white/80',
            )}
          >
            {label}
            {view.phase === 'paused' && <span className="ml-5 text-white/40">Paused</span>}
          </p>
          <p
            key={word ? `w${word}` : lastSeconds ? `t${Math.ceil(view.leftMs / 1000)}` : 'clock'}
            className={cn(
              'tabular font-bold leading-[0.9] tracking-tight transition-colors duration-300',
              colors.clock,
              (lastSeconds || word) && 'dp-pulse',
              word === 'GO!' && 'text-emerald-300',
              view.phase === 'paused' && 'dp-blink',
            )}
            style={{
              // Once the match is over the result is the news: the clock steps back.
              fontSize:
                view.phase === 'over'
                  ? 'min(9vw, 13vh)'
                  : m.two_alliances
                    ? 'min(20vw, 27vh)'
                    : 'min(24vw, 31vh)',
              opacity: view.phase === 'over' ? 0.55 : 1,
              textShadow: `0 0 60px ${colors.glow}66`,
            }}
            aria-live="off"
          >
            {word ?? formatClock(view.leftMs)}
          </p>
          {counting && rules.elements.some(isEndScored) && (
            <p className="dp-in flex items-center gap-3 text-[min(2.2vw,3.2vh)] text-white/70">
              <span className="dp-dots" aria-hidden>
                <i />
                <i />
                <i />
              </span>
              {holding ? 'Final score coming up' : 'Counting the final score'}
            </p>
          )}
          {winner && (
            <p
              className={cn(
                'dp-pop flex items-center gap-3 rounded-full px-7 py-2 text-[min(3vw,4.4vh)] font-bold uppercase tracking-[0.15em]',
                winner === 'tie' ? 'bg-white/15' : winner === 'red' ? 'bg-red-600' : 'bg-blue-600',
              )}
            >
              <Trophy className="size-[1em]" />
              {winner === 'tie' ? "It's a tie" : `${allianceLabel(m, winner)} wins`}
            </p>
          )}
          <div
            className={cn(
              'grid w-full items-stretch gap-[2vw]',
              m.two_alliances ? 'max-w-7xl grid-cols-[1fr_auto_1fr]' : 'max-w-3xl grid-cols-1',
            )}
          >
            <ScorePanel
              alliance="red"
              name={m.two_alliances ? allianceLabel(m, 'red') : allianceLabel(m, m.our_alliance)}
              s={scores.red}
              rules={rules}
              two={m.two_alliances}
              solo={!m.two_alliances}
              provisional={counting}
              result={winner == null ? null : winner === 'tie' ? 'tie' : winner === 'red' ? 'win' : 'lose'}
            />
            {m.two_alliances && (
              <div className="self-center text-[min(2.6vw,4vh)] font-black italic tracking-wider text-white/35">
                VS
              </div>
            )}
            {m.two_alliances && (
              <ScorePanel
                alliance="blue"
                name={allianceLabel(m, 'blue')}
                s={scores.blue}
                rules={rules}
                two
                solo={false}
                provisional={counting}
                result={winner == null ? null : winner === 'tie' ? 'tie' : winner === 'blue' ? 'win' : 'lose'}
              />
            )}
          </div>
        </div>
      )}
      {picking && (
        <BoardCardsDialog
          cards={prefs.cards ?? BOARD_DEFAULT}
          onSave={(cards) => setPrefs({ ...prefs, cards })}
          onClose={() => setPicking(false)}
        />
      )}
      {sound && !audioReady() && (
        <button
          type="button"
          className="absolute inset-x-0 bottom-5 mx-auto w-fit rounded-full bg-white/15 px-5 py-2 text-[15px] backdrop-blur"
          onClick={() => {
            setSound(unlockAudio() || true);
            setTimeout(() => playCue('unmute'), 400);
          }}
        >
          Tap here once to let this screen play sounds
        </button>
      )}
    </div>
  );
}

/** A bar across the top: each period's share of the match, filled as time passes, with the transition as a gap. */
function Timeline({ periods, view }: { periods: Period[]; view: ClockView }) {
  const segs = segments(periods);
  const total = view.totalMs || 1;
  const done = view.phase === 'ready' ? 0 : view.elapsedMs;
  return (
    <div className="w-full max-w-5xl">
      <div className="flex h-[1.1vh] min-h-2 w-full gap-1">
        {segs.map((s, i) => {
          const fill = Math.max(0, Math.min(1, (done - s.startMs) / (s.endMs - s.startMs || 1)));
          const isNow =
            view.segment === s ||
            (view.segment?.startMs === s.startMs && view.segment?.isBreak === s.isBreak);
          return (
            <div
              key={i}
              className={cn(
                'relative overflow-hidden rounded-full',
                s.isBreak ? 'bg-white/5' : 'bg-white/12',
              )}
              style={{ flexGrow: s.endMs - s.startMs }}
            >
              <div
                className={cn(
                  'absolute inset-y-0 left-0 rounded-full',
                  s.isBreak
                    ? 'bg-white/35'
                    : s.period.auto
                      ? 'bg-gradient-to-r from-violet-500 to-blue-400'
                      : 'bg-gradient-to-r from-emerald-500 to-cyan-400',
                )}
                style={{ width: `${fill * 100}%` }}
              />
              {isNow && view.phase !== 'over' && fill > 0 && (
                <div
                  className="dp-spark absolute inset-y-0 w-3 -translate-x-1/2 rounded-full bg-white"
                  style={{ left: `${fill * 100}%` }}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex w-full gap-1 text-[min(1.3vw,1.9vh)] font-medium uppercase tracking-wider text-white/45">
        {segs.map((s, i) => (
          <span
            key={i}
            className="min-w-0 overflow-visible whitespace-nowrap"
            style={{ flexGrow: s.endMs - s.startMs, flexBasis: 0 }}
          >
            {s.isBreak ? '' : `${s.period.name} ${formatClock(s.endMs - s.startMs)}`}
          </span>
        ))}
      </div>
      <span className="sr-only">{Math.round((done / total) * 100)}% of the match played</span>
    </div>
  );
}

interface Chip {
  id: number;
  text: string;
  good: boolean;
}

function ScorePanel({
  alliance,
  name,
  s,
  rules,
  two,
  solo,
  provisional,
  result,
}: {
  alliance: Alliance;
  name: string;
  s: AllianceScore;
  rules: Rules;
  two: boolean;
  solo: boolean;
  provisional: boolean;
  result: 'win' | 'lose' | 'tie' | null;
}) {
  // "+20 Hive tip" chips float up from the score as points come in.
  const [chips, setChips] = useState<Chip[]>([]);
  const prev = useRef<AllianceScore | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const was = prev.current;
    prev.current = s;
    // No chips while the score is frozen or being counted: changes then are the held score settling, not points.
    if (!was || provisional) return;
    const add: Chip[] = [];
    for (const el of rules.elements) {
      const d = (s.byElement[el.id] ?? 0) - (was.byElement[el.id] ?? 0);
      if (d && el.kind !== 'penalty')
        add.push({ id: ++seq.current, text: `${d > 0 ? '+' : ''}${d} ${el.label}`, good: d > 0 });
      if (d && el.kind === 'penalty' && (rules.penaltyMode === 'subtract' || !two))
        add.push({ id: ++seq.current, text: `${el.label}`, good: false });
    }
    const f = s.fromFouls - was.fromFouls;
    if (f > 0) add.push({ id: ++seq.current, text: `+${f} foul points`, good: true });
    if (!add.length) return;
    setChips((c) => [...c, ...add].slice(-4));
    const ids = add.map((a) => a.id);
    const t = setTimeout(() => setChips((c) => c.filter((x) => !ids.includes(x.id))), 2200);
    return () => clearTimeout(t);
  }, [s, rules, two, provisional]);

  const tint = solo
    ? 'from-white/[0.10] to-white/[0.04] border-white/15'
    : alliance === 'red'
      ? 'from-red-600/80 to-red-900/70 border-red-400/40'
      : 'from-blue-600/80 to-blue-900/70 border-blue-400/40';
  return (
    <div
      className={cn(
        'relative min-w-0 rounded-3xl border bg-gradient-to-br px-[2vw] py-[1.8vh] text-center shadow-2xl backdrop-blur-md transition-[opacity,transform,box-shadow] duration-700',
        tint,
        result === 'win' && 'dp-win scale-[1.03]',
        result === 'lose' && 'opacity-55',
      )}
      style={
        result === 'win'
          ? { boxShadow: `0 0 80px ${alliance === 'red' ? '#ef4444' : '#3b82f6'}aa` }
          : undefined
      }
    >
      <p className="truncate text-[min(2.3vw,3.8vh)] font-semibold tracking-wide">{name}</p>
      <div className="relative">
        <p
          key={s.total}
          className={cn(
            'dp-bump tabular text-[min(8.5vw,12.5vh)] font-black leading-[1.05]',
            provisional && 'opacity-60',
          )}
        >
          {s.total}
        </p>
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center">
          {chips.map((c) => (
            <span
              key={c.id}
              className={cn(
                'dp-float whitespace-nowrap rounded-full px-3 py-0.5 text-[min(1.8vw,2.6vh)] font-bold shadow-lg',
                c.good ? 'bg-white text-neutral-900' : 'bg-amber-400 text-neutral-900',
              )}
            >
              {c.text}
            </span>
          ))}
        </div>
      </div>
      <div
        className={cn(
          'mt-[0.6vh] flex flex-wrap justify-center gap-x-[1.6vw] gap-y-1 text-[min(1.7vw,2.6vh)] text-white/80',
        )}
      >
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
            <span className="tabular font-semibold">
              {rules.penaltyMode === 'subtract' ? `−${s.penalties}` : s.penalties}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

// The display's own animations. Everything calms down for people who ask their device for less motion.
const CSS = `
.dp-glow { animation: dp-drift 18s ease-in-out infinite alternate; }
.dp-glow2 { animation: dp-drift 24s ease-in-out infinite alternate-reverse; }
@keyframes dp-drift { from { transform: translate(0, 0) scale(1); } to { transform: translate(8vw, 6vh) scale(1.15); } }
.dp-grid { background-image: linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px); background-size: 64px 64px; mask-image: radial-gradient(ellipse at center, #000 20%, transparent 70%); }
.dp-in { animation: dp-in .5s cubic-bezier(.2,.8,.2,1) both; }
@keyframes dp-in { from { opacity: 0; transform: translateY(12px); letter-spacing: .3em; } }
.dp-pulse { animation: dp-pulse 1s ease-out both; }
@keyframes dp-pulse { 0% { transform: scale(1.12); } 100% { transform: scale(1); } }
.dp-blink { animation: dp-blink 1.6s ease-in-out infinite; }
@keyframes dp-blink { 50% { opacity: .45; } }
.dp-bump { animation: dp-bump .45s cubic-bezier(.2,.8,.2,1.4) both; }
@keyframes dp-bump { from { transform: scale(1.18); } }
.dp-float { animation: dp-float 2.2s ease-out both; }
@keyframes dp-float { 0% { opacity: 0; transform: translateY(10px) scale(.8); } 15% { opacity: 1; transform: translateY(-6px) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-48px); } }
.dp-pop { animation: dp-pop .7s cubic-bezier(.2,.8,.2,1.3) both; }
@keyframes dp-pop { from { opacity: 0; transform: scale(.6); } }
.dp-win { animation: dp-win 2.4s ease-in-out infinite; }
@keyframes dp-win { 50% { filter: brightness(1.15); } }
.dp-spark { box-shadow: 0 0 14px 4px rgba(255,255,255,.7); }
.dp-ring { animation: dp-ring 3s ease-out infinite; }
.dp-ring-2 { animation-delay: 1.5s; }
@keyframes dp-ring { from { transform: scale(.9); opacity: .8; } to { transform: scale(1.9); opacity: 0; } }
.dp-dots { display: inline-flex; gap: .35em; }
.dp-dots i { width: .45em; height: .45em; border-radius: 9999px; background: currentColor; animation: dp-dot 1.2s ease-in-out infinite; }
.dp-dots i:nth-child(2) { animation-delay: .2s; } .dp-dots i:nth-child(3) { animation-delay: .4s; }
@keyframes dp-dot { 0%, 80%, 100% { opacity: .25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-.25em); } }
@media (prefers-reduced-motion: reduce) {
  .dp-root *, .dp-root *::before, .dp-root *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
}
`;
