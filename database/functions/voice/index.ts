// Voice channels for the Chat tab (Tundra Tech customization, see CUSTOMIZATIONS.md), using LiveKit.
//
// Two jobs:
// - {action: "join", channel}: the website asks to join a voice channel. The person's own sign-in is checked by
//   chat_voice_ticket (team, permission, mutes, archived), the youth-protection rule is checked against who is
//   really in the call right now (asked from LiveKit), and a short-lived LiveKit pass is returned.
// - LiveKit webhooks (Content-Type application/webhook+json, signed with the API secret): keep chat_voice_presence
//   (who's in each call) and chat_voice_log (the record) up to date, and enforce the rule when people join or leave.
//
// Function secrets (Supabase > Edge Functions > Secrets): LIVEKIT_URL (wss://…livekit.cloud), LIVEKIT_API_KEY,
// LIVEKIT_API_SECRET. Deployed without Supabase's JWT check (PUBLIC_FUNCTIONS) because LiveKit can't send one; both
// jobs check their own caller.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
  WebhookReceiver,
  type ParticipantInfo,
} from 'npm:livekit-server-sdk@2.20.2';
import { channelOfRoom, joinProblem, mustEnd, type Person } from './rules.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const LK_URL = Deno.env.get('LIVEKIT_URL') ?? '';
const LK_KEY = Deno.env.get('LIVEKIT_API_KEY') ?? '';
const LK_SECRET = Deno.env.get('LIVEKIT_API_SECRET') ?? '';
const configured = !!(LK_URL && LK_KEY && LK_SECRET);
const rooms = configured ? new RoomServiceClient(LK_URL.replace(/^ws/, 'http'), LK_KEY, LK_SECRET) : null;

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const admin = () =>
  createClient(SB_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const asPerson = (p: ParticipantInfo): Person => ({ adult: p.attributes?.adult === 'true' });

async function listPeople(room: string): Promise<ParticipantInfo[]> {
  try {
    return await rooms!.listParticipants(room);
  } catch {
    return []; // The room doesn't exist until someone joins.
  }
}

async function join(req: Request, channel: unknown) {
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  if (typeof channel !== 'string') return json({ error: 'Which channel?' }, 400);
  const caller = createClient(SB_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: t, error } = await caller.rpc('chat_voice_ticket', { p_channel: channel });
  if (error || !t) return json({ error: error?.message ?? 'You can’t join this call' }, 403);

  const others = (await listPeople(t.room)).filter((p) => p.identity !== t.user);
  const problem = joinProblem(t.rule, others.map(asPerson), { adult: !!t.adult });
  if (problem) return json({ error: problem, rule: true }, 409);

  const pass = new AccessToken(LK_KEY, LK_SECRET, {
    identity: t.user,
    name: t.name,
    ttl: '4h',
    attributes: { adult: String(!!t.adult) },
  });
  pass.addGrant({
    roomJoin: true,
    room: t.room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });
  return json({ url: LK_URL, token: await pass.toJwt() });
}

async function webhook(req: Request) {
  const receiver = new WebhookReceiver(LK_KEY, LK_SECRET);
  let ev;
  try {
    ev = await receiver.receive(await req.text(), req.headers.get('Authorization') ?? undefined);
  } catch {
    return new Response('Forbidden', { status: 403, headers: cors });
  }
  const room = ev.room?.name ?? '';
  const channel = channelOfRoom(room);
  if (!channel) return json({ ok: true, ignored: true });
  const db = admin();
  const { data: ch } = await db.from('chat_channels').select('id, team_id').eq('id', channel).maybeSingle();
  if (!ch) return json({ ok: true, ignored: true });
  const user = ev.participant?.identity;
  const log = (action: string, who: string | null, detail = '') =>
    db
      .from('chat_voice_log')
      .insert({ channel_id: channel, team_id: ch.team_id, user_id: who, action, detail });
  const rule = async () => ((await db.rpc('chat_voice_rule')).data as string | null) ?? 'no_one_on_one';

  switch (ev.event) {
    case 'participant_joined': {
      if (!user) break;
      await db
        .from('chat_voice_presence')
        .upsert({
          channel_id: channel,
          user_id: user,
          team_id: ch.team_id,
          joined_at: new Date().toISOString(),
        });
      await log('joined', user);
      // Two people asking at the same moment can both pass the join check; fix that here.
      const people = await listPeople(room);
      if (mustEnd(await rule(), people.map(asPerson))) {
        await rooms!.removeParticipant(room, user).catch(() => undefined);
        await log('removed', user, 'Would have left one mentor alone with one student');
      }
      break;
    }
    case 'participant_left': {
      if (!user) break;
      await db.from('chat_voice_presence').delete().eq('channel_id', channel).eq('user_id', user);
      await log('left', user);
      const people = (await listPeople(room)).filter((p) => p.identity !== user);
      if (mustEnd(await rule(), people.map(asPerson))) {
        await rooms!.deleteRoom(room).catch(() => undefined);
        await db.from('chat_voice_presence').delete().eq('channel_id', channel);
        await log('ended', null, 'Only one mentor and one student were left');
      }
      break;
    }
    case 'track_published':
    case 'track_unpublished': {
      if (!user || !ev.track) break;
      const on = ev.event === 'track_published';
      const field =
        ev.track.source === TrackSource.CAMERA
          ? 'camera'
          : ev.track.source === TrackSource.SCREEN_SHARE
            ? 'screen'
            : null;
      if (field)
        await db
          .from('chat_voice_presence')
          .update({ [field]: on })
          .eq('channel_id', channel)
          .eq('user_id', user);
      break;
    }
    case 'room_finished':
      await db.from('chat_voice_presence').delete().eq('channel_id', channel);
      break;
  }
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!configured)
    return json(
      {
        error:
          'Voice calls aren’t set up yet. An admin needs to add the LiveKit keys (see the Chat tab’s README).',
      },
      503,
    );
  try {
    if ((req.headers.get('Content-Type') ?? '').startsWith('application/webhook+json'))
      return await webhook(req);
    const body = await req.json().catch(() => ({}));
    if (body?.action === 'join') return await join(req, body.channel);
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
