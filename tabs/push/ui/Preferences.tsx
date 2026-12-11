import { useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { Dialog, Segmented, toast } from '@teamhub/ui';
import { friendlyError, runtime, useMe, useRows, useSupabase } from '@teamhub/sdk';

type Level = 'push' | 'bell' | 'off';

const CORE: { type: string; text: string }[] = [
  { type: 'people.request', text: 'Someone asks to join the team' },
  { type: 'people.approved', text: 'Your request to join is approved' },
  { type: 'people.deletion_request', text: 'Someone asks for their account to be deleted' },
];

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every kind of notification the enabled tabs can send, grouped by tab. */
function useTypes() {
  const groups: { name: string; items: { type: string; text: string }[] }[] = [
    { name: 'Team and people', items: CORE },
  ];
  for (const m of runtime().modules) {
    const items = Object.entries(m.client.notifications ?? {})
      .filter(([type]) => type !== 'push.test')
      .map(([type, def]) => ({ type, text: `Someone ${def.text}` }));
    if (items.length) groups.push({ name: m.manifest.name, items });
  }
  return groups;
}

/** "Choose what you get": phone and bell, bell only, or off, for each kind of notification. */
export function Preferences({ onClose }: { onClose: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const prefs = useRows<{ type: string; level: Level }>(['push', 'prefs', me.id], (s) =>
    s.from('push_prefs').select('type, level').eq('user_id', me.id),
  );
  const levelOf = (type: string): Level => prefs.data?.find((p) => p.type === type)?.level ?? 'push';
  const set = async (type: string, level: Level) => {
    const { error } =
      level === 'push'
        ? await sb.from('push_prefs').delete().eq('user_id', me.id).eq('type', type)
        : await sb.from('push_prefs').upsert({ user_id: me.id, type, level }, { onConflict: 'user_id,type' });
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['push', 'prefs'] });
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Choose what you get"
      size="lg"
      description="Phone & bell: a notification on your devices (if you turned them on) and in the bell. Bell only: just the bell. Off: nothing. Which chat channels you hear about is set in each channel, with the bell next to its name."
    >
      <div className="space-y-5">
        {useTypes().map((g) => (
          <section key={g.name}>
            <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-faint">{g.name}</h3>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {g.items.map((t) => (
                <li key={t.type} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1">{sentence(t.text)}</span>
                  <Segmented
                    value={levelOf(t.type)}
                    onChange={(l) => set(t.type, l)}
                    aria-label={t.text}
                    options={[
                      { value: 'push', label: 'Phone & bell', icon: <BellRing className="size-4" /> },
                      { value: 'bell', label: 'Bell only', icon: <Bell className="size-4" /> },
                      { value: 'off', label: 'Off', icon: <BellOff className="size-4" /> },
                    ]}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
