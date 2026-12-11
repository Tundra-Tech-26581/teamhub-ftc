import { useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Settings2,
  ShieldCheck,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type { Track } from 'livekit-client';
import { Avatar, Banner, Button, IconButton, Spinner, cn, formatTime, toast } from '@teamhub/ui';
import { canWith, ScopeVisibility, useMe, usePeople, useRealtime, useSupabase } from '@teamhub/sdk';
import { useVoiceLog, useVoicePresence, type Channel, type VoicePresence } from './data';
import {
  canShareScreen,
  joinVoice,
  leaveVoice,
  toggleCamera,
  toggleMic,
  toggleScreen,
  unlockAudio,
  useVoice,
  type VoicePerson,
} from './voice';

/** Live list of who is in each call, kept fresh by realtime. */
export function useLivePresence() {
  const qc = useQueryClient();
  const q = useVoicePresence();
  useRealtime('chat_voice_presence', null, () =>
    qc.invalidateQueries({ queryKey: ['chat', 'voice-presence'] }),
  );
  return useMemo(() => {
    const by = new Map<string, VoicePresence[]>();
    for (const p of q.data ?? []) by.set(p.channel_id, [...(by.get(p.channel_id) ?? []), p]);
    return by;
  }, [q.data]);
}

/** The people in a call, under its name in the channel list. */
export function VoiceRoster({ people }: { people: VoicePresence[] }) {
  const all = usePeople();
  if (!people.length) return null;
  return (
    <ul className="mb-1 ml-7 space-y-0.5 pr-2.5" aria-label="In this call">
      {people.map((p) => {
        const who = all.data?.get(p.user_id);
        return (
          <li key={p.user_id} className="flex items-center gap-1.5 text-[12.5px] text-muted">
            <Avatar name={who?.name ?? 'Someone'} src={who?.avatarUrl} size={18} />
            <span className="min-w-0 flex-1 truncate">{who?.name ?? 'Someone'}</span>
            {p.camera && <Video className="size-3 shrink-0" aria-label="Camera on" />}
            {p.screen && <MonitorUp className="size-3 shrink-0" aria-label="Sharing screen" />}
          </li>
        );
      })}
    </ul>
  );
}

const joinError = (e: unknown) => toast.error((e as Error).message || 'Couldn’t join the call');

/** A voice channel: who's in it, a Join button, and the call itself once you're in. */
export function VoiceView({
  channel,
  onEdit,
  onBack,
}: {
  channel: Channel;
  onEdit: () => void;
  onBack?: () => void;
}) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const voice = useVoice();
  const presence = useLivePresence().get(channel.id) ?? [];
  const inHere = voice.channelId === channel.id && voice.status !== 'idle';
  const connected = inHere && voice.status !== 'connecting';
  const canManage = canWith(me, 'chat.manage_channels', channel.team_id);
  const canJoin = canWith(me, 'chat.post', channel.team_id) && !channel.archived;
  const log = useVoiceLog(channel.id);
  useRealtime('chat_voice_log', `channel_id=eq.${channel.id}`, () =>
    qc.invalidateQueries({ queryKey: ['chat', 'voice-log', channel.id] }),
  );
  const people = usePeople();
  const nameOf = (id: string | null) => (id ? (people.data?.get(id)?.name ?? 'Someone') : 'TeamHub');

  const join = (camera = false) => joinVoice(sb, channel, { camera }).catch(joinError);

  // FIRST asks for two adults whenever adults and students are together online.
  const adults = voice.people.filter((p) => p.adult).length;
  const oneAdult = connected && adults === 1 && voice.people.length > 1;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4">
        {onBack && (
          <IconButton label="All channels" size="sm" onClick={onBack}>
            <ArrowLeft className="size-4" />
          </IconButton>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
            <Volume2 className="size-4 shrink-0" aria-hidden />
            {channel.name}
          </h2>
          <p className="truncate text-[11.5px] text-faint">
            <ScopeVisibility
              teamId={channel.team_id}
              suffix="(including mentors), who can all see who's here and join. Calls aren't recorded."
            />
          </p>
        </div>
        {canManage && (
          <IconButton label="Channel settings" size="sm" onClick={onEdit}>
            <Settings2 className="size-4" />
          </IconButton>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        {oneAdult && (
          <Banner tone="warning" className="mb-3" title="Only one mentor is in this call">
            FIRST Youth Protection asks for at least two adults whenever adults and students meet online.
            Invite another mentor to join.
          </Banner>
        )}
        {voice.needsTap && inHere && (
          <Banner
            tone="info"
            className="mb-3"
            title="Sound is paused"
            action={
              <Button size="sm" onClick={unlockAudio}>
                Turn on sound
              </Button>
            }
          >
            Your browser needs a tap before it plays the call.
          </Banner>
        )}

        {inHere && voice.status === 'connecting' ? (
          <div className="grid place-items-center gap-2 py-16 text-[13px] text-muted">
            <Spinner />
            Joining…
          </div>
        ) : connected ? (
          <CallGrid people={voice.people} />
        ) : (
          <div className="mx-auto max-w-md py-10 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-full bg-accent-soft text-accent">
              <Volume2 className="size-7" />
            </div>
            <p className="mt-3 text-[15px] font-semibold">
              {presence.length
                ? `${presence.length} ${presence.length === 1 ? 'person is' : 'people are'} in this call`
                : 'Nobody is here yet'}
            </p>
            {presence.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-center gap-3">
                {presence.map((p) => {
                  const who = people.data?.get(p.user_id);
                  return (
                    <span
                      key={p.user_id}
                      className="flex w-16 flex-col items-center gap-1 text-[11.5px] text-muted"
                    >
                      <Avatar name={who?.name ?? 'Someone'} src={who?.avatarUrl} size={40} />
                      <span className="w-full truncate">{who?.name ?? 'Someone'}</span>
                    </span>
                  );
                })}
              </div>
            )}
            {canJoin ? (
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button variant="primary" icon={<Mic className="size-4" />} onClick={() => join()}>
                  {voice.status !== 'idle' ? 'Switch to this call' : 'Join voice'}
                </Button>
                <Button icon={<Video className="size-4" />} onClick={() => join(true)}>
                  Join with camera
                </Button>
              </div>
            ) : (
              <p className="mt-4 text-[13px] text-muted">
                {channel.archived
                  ? 'This voice channel is archived.'
                  : "You can see who's here, but can't join calls."}
              </p>
            )}
          </div>
        )}

        {(log.data ?? []).length > 0 && (
          <section className="mx-auto mt-6 max-w-md">
            <h3 className="mb-1 text-[11.5px] font-semibold uppercase tracking-wider text-faint">
              Recent activity
            </h3>
            <ul className="space-y-0.5 text-[12.5px] text-muted">
              {(log.data ?? []).slice(0, 12).map((l) => (
                <li key={l.id} className="flex gap-2">
                  <time className="w-16 shrink-0 text-faint" dateTime={l.at}>
                    {formatTime(l.at)}
                  </time>
                  <span className="min-w-0">
                    {l.action === 'ended' ? (
                      <>Call ended{l.detail ? `: ${l.detail}` : ''}</>
                    ) : (
                      <>
                        <strong className="font-medium text-fg">{nameOf(l.user_id)}</strong>{' '}
                        {l.action === 'joined' ? 'joined' : l.action === 'left' ? 'left' : 'was removed'}
                        {l.detail ? ` (${l.detail})` : ''}
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {connected && <CallControls />}
    </div>
  );
}

function CallGrid({ people }: { people: VoicePerson[] }) {
  const screens = people.filter((p) => p.screen);
  return (
    <div className="space-y-3">
      {screens.map((p) => (
        <figure key={`${p.id}-screen`} className="overflow-hidden rounded-lg border border-border bg-black">
          <VideoTrack track={p.screen!} className="aspect-video w-full object-contain" />
          <figcaption className="bg-raised px-3 py-1.5 text-[12px] text-muted">
            {p.local ? 'You are' : `${p.name} is`} sharing a screen
          </figcaption>
        </figure>
      ))}
      <ul
        className={cn(
          'grid gap-2',
          people.length <= 1
            ? 'grid-cols-1'
            : people.length <= 4
              ? 'grid-cols-2'
              : 'grid-cols-2 sm:grid-cols-3',
        )}
      >
        {people.map((p) => (
          <li
            key={p.id}
            className={cn(
              'relative grid aspect-video place-items-center overflow-hidden rounded-lg border bg-bg-subtle transition-shadow',
              p.speaking ? 'border-success ring-2 ring-success' : 'border-border',
            )}
          >
            {p.camera ? (
              <VideoTrack
                track={p.camera}
                mirror={p.local}
                className="absolute inset-0 size-full object-cover"
              />
            ) : (
              <Avatar name={p.name} size={56} />
            )}
            <span className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-12px)] items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[11.5px] text-white">
              {!p.micOn && <MicOff className="size-3 shrink-0" aria-label="Muted" />}
              <span className="truncate">{p.local ? `${p.name} (you)` : p.name}</span>
              {p.adult && <ShieldCheck className="size-3 shrink-0 opacity-80" aria-label="Mentor" />}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VideoTrack({ track, className, mirror }: { track: Track; className?: string; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={cn(className, mirror && '-scale-x-100')} />;
}

function CallControls({ compact }: { compact?: boolean }) {
  const voice = useVoice();
  return (
    <div
      role="toolbar"
      aria-label="Call controls"
      className={cn('flex items-center justify-center gap-2', !compact && 'border-t border-border px-3 py-3')}
    >
      <IconButton
        label={voice.micOn ? 'Mute' : 'Unmute'}
        aria-pressed={!voice.micOn}
        onClick={toggleMic}
        className={cn(!voice.micOn && 'bg-danger-soft text-danger')}
      >
        {voice.micOn ? <Mic className="size-4" /> : <MicOff className="size-4" />}
      </IconButton>
      {!compact && (
        <IconButton
          label={voice.camOn ? 'Turn camera off' : 'Turn camera on'}
          aria-pressed={voice.camOn}
          onClick={toggleCamera}
        >
          {voice.camOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
        </IconButton>
      )}
      {!compact && canShareScreen() && (
        <IconButton
          label={voice.screenOn ? 'Stop sharing' : 'Share your screen'}
          aria-pressed={voice.screenOn}
          onClick={toggleScreen}
          className={cn(voice.screenOn && 'bg-accent-soft text-accent')}
        >
          <MonitorUp className="size-4" />
        </IconButton>
      )}
      <IconButton label="Leave call" onClick={leaveVoice} variant="danger">
        <PhoneOff className="size-4" />
      </IconButton>
    </div>
  );
}

/**
 * The call you're in, in the corner of every page except its own channel, so you can keep talking while you use the
 * rest of the hub. Rendered by the shell through the "core.shell.overlay" slot. It sits above where a chat message
 * box is, so it never covers the Send button.
 */
export function VoiceDock() {
  const voice = useVoice();
  const loc = useLocation();
  const nav = useNavigate();
  if (voice.status === 'idle' || !voice.channelId) return null;
  const here =
    loc.pathname.startsWith('/chat') && new URLSearchParams(loc.search).get('c') === voice.channelId;
  if (here) return null;
  return (
    <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+96px)] right-3 z-40 flex items-center gap-2 rounded-full border border-border bg-raised py-1 pl-3 pr-1 shadow-md">
      <button
        type="button"
        onClick={() => nav(`/chat?c=${voice.channelId}`)}
        className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium"
      >
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2 rounded-full bg-success" />
        </span>
        <Volume2 className="size-3.5 text-muted" aria-hidden />
        <span className="max-w-[9rem] truncate">{voice.channelName}</span>
        <span className="text-muted">
          {voice.status === 'connected'
            ? `· ${voice.people.length}`
            : voice.status === 'reconnecting'
              ? '· reconnecting…'
              : '· joining…'}
        </span>
      </button>
      <CallControls compact />
    </div>
  );
}
