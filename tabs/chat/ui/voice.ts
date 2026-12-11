import { useSyncExternalStore } from 'react';
import type { Participant, Room, Track } from 'livekit-client';
import { toast } from '@teamhub/ui';
import type { getSupabase } from '@teamhub/sdk';

/**
 * The voice call you're in. Kept outside React so the call carries on while you move around the hub (the dock in
 * the corner shows it). LiveKit's library is only downloaded when you first join a call.
 */
export interface VoicePerson {
  id: string;
  name: string;
  adult: boolean;
  local: boolean;
  speaking: boolean;
  micOn: boolean;
  camera: Track | null;
  screen: Track | null;
}
export interface VoiceState {
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  channelId: string | null;
  channelName: string;
  people: VoicePerson[];
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  /** The browser blocked sound until the page is tapped (phones). */
  needsTap: boolean;
}

const IDLE: VoiceState = {
  status: 'idle',
  channelId: null,
  channelName: '',
  people: [],
  micOn: false,
  camOn: false,
  screenOn: false,
  needsTap: false,
};
let state = IDLE;
let room: Room | null = null;
const listeners = new Set<() => void>();
const audio = new Map<string, HTMLMediaElement>();

function set(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useVoice = () => useSyncExternalStore(subscribe, () => state);
export const voiceState = () => state;

/** Can this browser share its screen? (Not phones.) */
export const canShareScreen = () =>
  typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

function person(p: Participant, local: boolean, lk: typeof import('livekit-client')): VoicePerson {
  return {
    id: p.identity,
    name: p.name || 'Someone',
    adult: p.attributes?.adult === 'true',
    local,
    speaking: p.isSpeaking,
    micOn: p.isMicrophoneEnabled,
    camera: p.getTrackPublication(lk.Track.Source.Camera)?.track ?? null,
    screen: p.getTrackPublication(lk.Track.Source.ScreenShare)?.track ?? null,
  };
}

function refresh(lk: typeof import('livekit-client')) {
  if (!room) return;
  const me = room.localParticipant;
  set({
    people: [person(me, true, lk), ...[...room.remoteParticipants.values()].map((p) => person(p, false, lk))],
    micOn: me.isMicrophoneEnabled,
    camOn: me.isCameraEnabled,
    screenOn: me.isScreenShareEnabled,
    needsTap: !room.canPlaybackAudio,
  });
}

function clearAudio() {
  for (const el of audio.values()) el.remove();
  audio.clear();
}

/** Why the call ended, in words, or null when you left yourself. */
function endedMessage(reason: number | undefined): string | null {
  switch (reason) {
    case 1: // CLIENT_INITIATED
      return null;
    case 2: // DUPLICATE_IDENTITY
      return 'You joined this call on another device, so it ended here.';
    case 4: // PARTICIPANT_REMOVED
      return 'You were taken out of the call: it would have left one mentor alone with one student (FIRST Youth Protection).';
    case 5: // ROOM_DELETED
      return 'The call ended: only one mentor and one student were left (FIRST Youth Protection).';
    default:
      return 'You were disconnected from the call. Check your connection and join again.';
  }
}

/** The error message a failed function call sent back. */
async function fnError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  try {
    const body = ctx ? await ctx.clone().json() : null;
    if (body?.error) return String(body.error);
  } catch {}
  return (error as Error)?.message || 'Couldn’t join the call';
}

export async function joinVoice(
  sb: ReturnType<typeof getSupabase>,
  channel: { id: string; name: string },
  opts: { camera?: boolean } = {},
) {
  if (state.channelId === channel.id && state.status !== 'idle') return;
  if (room) await leaveVoice();
  set({ ...IDLE, status: 'connecting', channelId: channel.id, channelName: channel.name });
  try {
    const { data, error } = await sb.functions.invoke('voice', {
      body: { action: 'join', channel: channel.id },
    });
    if (error) throw new Error(await fnError(error));
    const lk = await import('livekit-client');
    const r = new lk.Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const update = () => refresh(lk);
    r.on(lk.RoomEvent.ParticipantConnected, update)
      .on(lk.RoomEvent.ParticipantDisconnected, update)
      .on(lk.RoomEvent.TrackMuted, update)
      .on(lk.RoomEvent.TrackUnmuted, update)
      .on(lk.RoomEvent.ActiveSpeakersChanged, update)
      .on(lk.RoomEvent.LocalTrackPublished, update)
      .on(lk.RoomEvent.LocalTrackUnpublished, update)
      .on(lk.RoomEvent.ParticipantAttributesChanged, update)
      .on(lk.RoomEvent.AudioPlaybackStatusChanged, update)
      .on(lk.RoomEvent.TrackSubscribed, (track, pub) => {
        if (track.kind === lk.Track.Kind.Audio) {
          const el = track.attach();
          el.setAttribute('data-teamhub-voice', '');
          document.body.appendChild(el);
          audio.set(pub.trackSid, el);
        }
        update();
      })
      .on(lk.RoomEvent.TrackUnsubscribed, (track, pub) => {
        track.detach();
        audio.get(pub.trackSid)?.remove();
        audio.delete(pub.trackSid);
        update();
      })
      .on(lk.RoomEvent.Reconnecting, () => set({ status: 'reconnecting' }))
      .on(lk.RoomEvent.Reconnected, () => (set({ status: 'connected' }), update()))
      .on(lk.RoomEvent.Disconnected, (reason) => {
        if (room !== r) return;
        room = null;
        clearAudio();
        set(IDLE);
        const msg = endedMessage(reason);
        if (msg) toast.info(msg);
      });
    room = r;
    await r.connect(data.url, data.token);
    set({ status: 'connected' });
    try {
      await r.localParticipant.setMicrophoneEnabled(true);
    } catch {
      toast.error('Your microphone is blocked. Allow it in the browser’s site settings, then unmute.');
    }
    if (opts.camera) await r.localParticipant.setCameraEnabled(true).catch(() => undefined);
    await r.startAudio().catch(() => undefined);
    update();
  } catch (e) {
    const r = room;
    room = null;
    clearAudio();
    set(IDLE);
    await r?.disconnect().catch(() => undefined);
    throw e;
  }
}

export async function leaveVoice() {
  const r = room;
  room = null;
  clearAudio();
  set(IDLE);
  await r?.disconnect().catch(() => undefined);
}

async function toggle(run: (r: Room) => Promise<unknown>, blocked: string) {
  if (!room) return;
  try {
    await run(room);
  } catch {
    toast.error(blocked);
  }
  const lk = await import('livekit-client');
  refresh(lk);
}
export const toggleMic = () =>
  toggle(
    (r) => r.localParticipant.setMicrophoneEnabled(!r.localParticipant.isMicrophoneEnabled),
    'Your microphone is blocked. Allow it in the browser’s site settings.',
  );
export const toggleCamera = () =>
  toggle(
    (r) => r.localParticipant.setCameraEnabled(!r.localParticipant.isCameraEnabled),
    'Your camera is blocked or in use by another app.',
  );
export const toggleScreen = () =>
  toggle(
    (r) =>
      r.localParticipant.setScreenShareEnabled(!r.localParticipant.isScreenShareEnabled, { audio: false }),
    'Screen sharing was cancelled or isn’t allowed in this browser.',
  );
/** Phones block sound until the page is tapped; call this from a tap. */
export const unlockAudio = async () => {
  await room?.startAudio().catch(() => undefined);
  if (room) refresh(await import('livekit-client'));
};
