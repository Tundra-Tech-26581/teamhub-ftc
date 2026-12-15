import { useState } from 'react';
import { Preferences } from './Preferences';
import { BellOff, BellRing, Download, Send, SlidersHorizontal } from 'lucide-react';
import { Button, toast } from '@teamhub/ui';
import { friendlyError, useSupabase } from '@teamhub/sdk';
import { useInstall, usePush } from './push';
import { isHomeScreenApp, isIOS } from './ios';
import { PausePhone } from './Pause';

const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

/** Top of the bell's Notifications panel: phone notifications for this device, and installing the app. */
export function PushSettings() {
  const sb = useSupabase();
  const push = usePush(sb);
  const app = useInstall();
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 border-b border-border bg-bg-subtle/60 px-4 py-3 text-[13px]">
      {push.state === 'on' ? (
        <div className="flex flex-wrap items-center gap-2">
          <BellRing className="size-4 shrink-0 text-success" aria-hidden />
          <span className="min-w-0 flex-1">Notifications are on for this device.</span>
          <Button
            size="sm"
            variant="ghost"
            icon={<Send className="size-4" />}
            disabled={busy}
            onClick={() =>
              run(async () => {
                const { error } = await sb.rpc('push_test');
                if (error) throw error;
                toast.success('Test sent. It should arrive in a few seconds.');
              })
            }
          >
            Send a test
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<BellOff className="size-4" />}
            disabled={busy}
            onClick={() => run(push.turnOff)}
          >
            Turn off
          </Button>
        </div>
      ) : push.state === 'off' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            Get these on this device even when TeamHub is closed: mentions, must-read announcements,
            assignments.
          </span>
          <Button
            size="sm"
            variant="primary"
            icon={<BellRing className="size-4" />}
            loading={busy}
            onClick={() =>
              run(async () => {
                if (await push.turnOn()) toast.success('Notifications are on for this device');
              })
            }
          >
            Turn on notifications
          </Button>
        </div>
      ) : push.state === 'blocked' ? (
        <p className="text-muted">
          Notifications are blocked for this site in your browser. To allow them, tap the icon left of the
          address (or open the app's settings on your phone), choose <b>Notifications</b>, then <b>Allow</b>,
          and reload.
        </p>
      ) : push.state === 'unsupported' && !window.isSecureContext ? (
        <p className="text-muted">
          Notifications and installing need a secure connection: open TeamHub at its <b>https://</b> address.
          (Browsers turn these off on plain http:// pages, such as a test server on your network.)
        </p>
      ) : push.state === 'unsupported' && isIOS() && !isHomeScreenApp() ? (
        // Tundra Tech customization: on iPhone and iPad, notifications need TeamHub on the Home Screen.
        <p className="text-muted" data-ios-push-hint>
          On iPhone and iPad, notifications work once TeamHub is on your Home Screen: tap <b>Share</b>, then{' '}
          <b>Add to Home Screen</b>. Open TeamHub from the new icon and turn notifications on here.
        </p>
      ) : push.state === 'unsupported' && isIOS() ? (
        <p className="text-muted">
          Notifications need iOS or iPadOS 16.4 or newer. Update in <b>Settings</b> &gt; <b>General</b> &gt;{' '}
          <b>Software Update</b>.
        </p>
      ) : push.state === 'unsupported' ? (
        <p className="text-muted">
          This browser can't show TeamHub notifications. Chrome, Edge, Firefox and Samsung Internet can.
        </p>
      ) : null}
      {/* Tundra Tech customization: pause phone notifications (Pause.tsx). */}
      {push.state === 'on' && <PausePhone />}

      {app.canInstall ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">Install TeamHub as an app, with its own icon and window.</span>
          <Button size="sm" icon={<Download className="size-4" />} onClick={() => run(app.install)}>
            Install app
          </Button>
        </div>
      ) : !app.installed && isAndroid() && window.isSecureContext ? (
        <p className="text-muted">
          To install TeamHub as an app: Chrome menu <b>⋮</b> &gt; <b>Add to Home screen</b> &gt;{' '}
          <b>Install</b>.
        </p>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        icon={<SlidersHorizontal className="size-4" />}
        onClick={() => setChoosing(true)}
      >
        Choose what you get
      </Button>
      {choosing && <Preferences onClose={() => setChoosing(false)} />}
    </div>
  );
}
