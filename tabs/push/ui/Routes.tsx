import { BellRing } from 'lucide-react';
import { Banner, Spinner } from '@teamhub/ui';
import { ModuleHeader, useRows } from '@teamhub/sdk';
import { PushSettings } from './PushSettings';

/** For mentors (push.manage): how many devices get notifications, and how it works. */
export default function PhoneNotificationsRoutes() {
  const stats = useRows<{ devices: number; people: number; failing: number }>(['push', 'stats'], (s) =>
    s.rpc('push_stats'),
  );
  const row = stats.data?.[0];
  return (
    <div>
      <ModuleHeader moduleId="push" />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6">
        <section className="grid grid-cols-3 gap-3">
          {[
            ['People signed up', row?.people],
            ['Devices', row?.devices],
            ['Devices with recent errors', row?.failing],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-lg border border-border bg-surface p-4">
              <p className="text-[12px] text-muted">{label}</p>
              <p className="tabular mt-1 text-2xl font-semibold">
                {stats.isLoading ? <Spinner /> : Number(value ?? 0)}
              </p>
            </div>
          ))}
        </section>
        <section className="overflow-hidden rounded-lg border border-border bg-surface">
          <h2 className="flex items-center gap-2 px-4 pt-3 text-[14px] font-semibold">
            <BellRing className="size-4" aria-hidden /> This device
          </h2>
          <PushSettings />
        </section>
        <Banner tone="info">
          Everyone turns notifications on for each of their own devices, from the bell (top of the
          Notifications panel). They get the same notifications as the bell: mentions, must-read
          announcements, task assignments and so on. A chat mention shows the start of the message. Devices
          that uninstall TeamHub or block notifications are forgotten automatically.
        </Banner>
        <div className="space-y-2 text-[13px] text-muted">
          <p>
            <b className="text-fg">If nothing arrives:</b> check the phone's settings allow notifications for
            Chrome (or the installed TeamHub app), and that battery saver isn't holding them back. Then use
            "Send a test".
          </p>
          <p>
            <b className="text-fg">Setup:</b> nothing to configure. The first time someone turns notifications
            on, the server makes the site's push keys. The <code>push</code> server function is installed by{' '}
            <code>npm run setup</code> when this tab is on.
          </p>
        </div>
      </div>
    </div>
  );
}
