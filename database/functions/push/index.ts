// Phone notifications (Tundra Tech customization, see CUSTOMIZATIONS.md and tabs/push/README.md).
//
// Two jobs:
//  - { action: 'key' } (no secret needed): returns the site's public push key, creating the key pair the first time.
//    Browsers need it to sign up for notifications. The private half never leaves the database and this function.
//  - { ids: [...] } with the shared secret: called by the database (tabs/push) when notifications are created.
//    Sends each one to every device its person signed up, and forgets devices the browser says are gone.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

/** What each notification type says. Keep in step with the tabs' `notifications` text (client.tsx files). */
const TEXT: Record<string, string> = {
  'people.request': 'asked to join the team',
  'people.approved': 'approved your request to join',
  'people.deletion_request': 'asked for their account to be deleted',
  'announcements.must_read': 'posted an announcement everyone must read',
  'chat.mention': 'mentioned you in chat',
  'chat.message': 'posted in chat',
  'chat.report': 'reported a chat message',
  'manufacture.new_job': 'submitted a part for your queue',
  'manufacture.status': 'updated your part',
  'purchases.new': 'asked for something to be bought',
  'purchases.status': 'updated your purchase request',
  'finance.claim': 'asked to be paid back for something they bought',
  'rules.answered': 'answered your rule question',
  'tasks.assigned': 'assigned you a task',
  'tasks.comment': 'commented on your task',
  'scouting.soon': 'says your match is coming up',
  'scouting.queue': 'says it’s time to queue for your match',
  'scouting.rank': 'says your team’s rank changed',
  'scouting.league': 'says your team’s league rank changed',
  'push.test': 'Notifications are working on this device',
};

interface Note {
  id: number;
  user_id: string;
  type: string;
  ref: string;
  actor: string | null;
  read_at: string | null;
}
interface Sub {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failures: number;
}

// The site asks for the public key from the browser, so answer the browser's CORS check (like the other functions).
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const UUID = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;

/** Chat text without formatting, for the notification body. */
function plain(body: string, names: Map<string, string>): string {
  const t = body
    .replace(UUID, (_m, id: string) => `@${names.get(id) ?? 'someone'}`)
    .replace(/<#[^>]+>/g, '[hub item]')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\|\|[^|]+\|\|/g, '[spoiler]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|[*_~`>])/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > 160 ? `${t.slice(0, 159)}…` : t;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const input = await req.json().catch(() => ({}));

  // The site's push keys, made once.
  let { data: keys } = await admin
    .from('push_vapid')
    .select('public_key, private_key')
    .eq('id', 1)
    .maybeSingle();
  if (!keys) {
    const made = webpush.generateVAPIDKeys();
    await admin
      .from('push_vapid')
      .upsert(
        { id: 1, public_key: made.publicKey, private_key: made.privateKey },
        { onConflict: 'id', ignoreDuplicates: true },
      );
    ({ data: keys } = await admin
      .from('push_vapid')
      .select('public_key, private_key')
      .eq('id', 1)
      .maybeSingle());
  }
  if (!keys) return json({ error: 'Could not create push keys' }, 500);
  if (input?.action === 'key') return json({ publicKey: keys.public_key });

  const secret = Deno.env.get('TEAMHUB_CLEANUP_SECRET');
  if (!secret || !sameSecret(req.headers.get('x-teamhub-secret') ?? '', secret))
    return new Response('Forbidden', { status: 403, headers: cors });
  const ids = (Array.isArray(input?.ids) ? input.ids : [])
    .filter((x: unknown) => Number.isInteger(x))
    .slice(0, 500);
  if (!ids.length) return json({ sent: 0 });

  webpush.setVapidDetails(Deno.env.get('SUPABASE_URL')!, keys.public_key, keys.private_key);

  const { data: notes } = await admin
    .from('notifications')
    .select('id, user_id, type, ref, actor, read_at')
    .in('id', ids);
  const pending = ((notes ?? []) as Note[]).filter((n) => !n.read_at);
  if (!pending.length) return json({ sent: 0 });

  const users = [...new Set(pending.map((n) => n.user_id))];
  const subs = ((
    await admin
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, failures')
      .in('user_id', users)
  ).data ?? []) as Sub[];

  // Chat messages behind chat notifications, for a preview of what was said.
  const chatIds = pending.map((n) => /^chat:message:(.+)$/.exec(n.ref)?.[1]).filter((x): x is string => !!x);
  const messages = new Map<string, { channel_id: string; body: string; deleted_at: string | null }>();
  if (chatIds.length) {
    const { data } = await admin
      .from('chat_messages')
      .select('id, channel_id, body, deleted_at')
      .in('id', chatIds);
    for (const m of (data ?? []) as {
      id: string;
      channel_id: string;
      body: string;
      deleted_at: string | null;
    }[])
      messages.set(m.id, m);
  }
  const channels = new Map<string, string>();
  if (messages.size) {
    const { data } = await admin
      .from('chat_channels')
      .select('id, name')
      .in('id', [...new Set([...messages.values()].map((m) => m.channel_id))]);
    for (const c of (data ?? []) as { id: string; name: string }[]) channels.set(c.id, c.name);
  }
  const people = new Set<string>(pending.map((n) => n.actor).filter((x): x is string => !!x));
  for (const m of messages.values()) for (const [, id] of m.body.matchAll(UUID)) people.add(id);
  const names = new Map<string, string>();
  if (people.size) {
    const { data } = await admin
      .from('profiles')
      .select('id, display_name')
      .in('id', [...people]);
    for (const p of (data ?? []) as { id: string; display_name: string }[]) names.set(p.id, p.display_name);
  }

  let sent = 0;
  for (const n of pending) {
    const [module, type, id] = n.ref.split(':');
    const actor = n.actor ? names.get(n.actor) : null;
    const text = TEXT[n.type] ?? 'sent you a notification';
    let title = n.type === 'push.test' ? 'TeamHub' : `${actor ?? 'TeamHub'} ${text}`;
    let body = n.type === 'push.test' ? text : '';
    let url =
      module === 'core'
        ? n.type === 'people.request'
          ? 'people?tab=requests'
          : type === 'person'
            ? `people/${id}`
            : ''
        : module;
    const msg = module === 'chat' ? messages.get(id) : undefined;
    if (msg) {
      url = `chat?c=${msg.channel_id}&m=${id}`;
      const channel = channels.get(msg.channel_id);
      // "Avery in #build" for followed channels; "Avery mentioned you in #build" for mentions.
      if (n.type === 'chat.message' && channel) title = `${actor ?? 'Someone'} in #${channel}`;
      if (n.type === 'chat.mention' && channel) title = `${actor ?? 'Someone'} mentioned you in #${channel}`;
      if (!msg.deleted_at) body = plain(msg.body, names);
    }
    // Tundra Tech customization (CUSTOMIZATIONS.md): match and rank notifications put what matters in the title
    // ("Queue now: Q12 · Red"), with one short line of detail, and get their own status-bar icon.
    let badge = 'default';
    if (module === 'scouting') {
      const { data } = await admin.rpc('sct_push_text', { p_type: n.type, p_ref: n.ref });
      const t = (data as { title: string; body: string }[] | null)?.[0];
      if (t) ({ title, body } = t);
      badge = n.type === 'scouting.queue' ? 'queue' : n.type === 'scouting.soon' ? 'match' : 'rank';
    }
    const payload = JSON.stringify({ title, body, url, tag: n.ref, badge });
    for (const s of subs.filter((x) => x.user_id === n.user_id)) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          {
            // A match notification is useless once the match is over.
            TTL: n.type === 'scouting.soon' || n.type === 'scouting.queue' ? 60 * 20 : 60 * 60 * 12,
            urgency:
              n.type === 'chat.mention' || n.type === 'announcements.must_read' || n.type === 'scouting.queue'
                ? 'high'
                : 'normal',
          },
        );
        sent++;
        await admin
          .from('push_subscriptions')
          .update({ last_sent_at: new Date().toISOString(), failures: 0 })
          .eq('id', s.id);
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        // 404/410: the browser unsubscribed (app removed, permission turned off). Forget the device.
        if (status === 404 || status === 410 || s.failures >= 9)
          await admin.from('push_subscriptions').delete().eq('id', s.id);
        else
          await admin
            .from('push_subscriptions')
            .update({ failures: s.failures + 1 })
            .eq('id', s.id);
      }
    }
  }
  return json({ sent });
});
