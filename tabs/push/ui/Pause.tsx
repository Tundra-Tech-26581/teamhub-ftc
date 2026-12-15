/**
 * Pause phone notifications (Tundra Tech customization, CUSTOMIZATIONS.md). While paused, notifications still reach
 * the bell but aren't sent to phones. Chat's Do not disturb status pauses them too (its own pause, shown here but
 * changed from the status button).
 */
import { useQueryClient } from '@tanstack/react-query';
import { Moon } from 'lucide-react';
import { Button, Menu, formatDate, toast } from '@teamhub/ui';
import { friendlyError, useMe, useRows, useSupabase } from '@teamhub/sdk';

interface Quiet {
  source: string;
  until: string | null;
}

const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
/** 7 in the morning, tomorrow. */
const tomorrowMorning = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(7, 0, 0, 0);
  return d.toISOString();
};

export function PausePhone() {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const q = useRows<Quiet>(['push', 'quiet'], (s) => s.from('push_quiet').select('source, until'));
  const now = new Date().toISOString();
  const active = (q.data ?? []).filter((r) => !r.until || r.until > now);
  const self = active.find((r) => r.source === 'self');
  const other = active.find((r) => r.source !== 'self');
  const pause = async (until: string | null) => {
    const { error } = await sb.from('push_quiet').upsert({ user_id: me.id, source: 'self', until });
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['push', 'quiet'] });
    toast.success('Phone notifications paused');
  };
  const resume = async () => {
    const { error } = await sb.from('push_quiet').delete().eq('user_id', me.id).eq('source', 'self');
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['push', 'quiet'] });
    toast.success('Phone notifications resumed');
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-push-pause>
      <Moon className="size-4 shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1">
        {self
          ? `Paused on all your devices${self.until ? ` until ${formatDate(self.until, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}. The bell still fills up.`
          : other
            ? 'Paused while your status is Do not disturb. The bell still fills up.'
            : 'Need some quiet? Pause phone notifications; the bell still fills up.'}
      </span>
      {self ? (
        <Button size="sm" variant="ghost" onClick={() => void resume()}>
          Resume
        </Button>
      ) : (
        <Menu
          trigger={
            <Button size="sm" variant="ghost">
              Pause…
            </Button>
          }
          items={[
            { label: 'For 1 hour', onSelect: () => void pause(at(1)) },
            { label: 'For 3 hours', onSelect: () => void pause(at(3)) },
            { label: 'Until tomorrow morning', onSelect: () => void pause(tomorrowMorning()) },
            { label: 'Until I resume them', onSelect: () => void pause(null) },
          ]}
        />
      )}
    </div>
  );
}
