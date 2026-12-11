import { useEffect } from 'react';
import { useSupabase } from '@teamhub/sdk';

const BEAT_MS = 20_000;

/** True when the person can actually see the page: the tab is showing and (on computers) the window has focus. */
const looking = () => document.visibilityState === 'visible' && document.hasFocus();

/** Closes this channel's notifications that are still sitting in the phone's notification tray. */
async function clearTray(channelId: string) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const shown = (await reg?.getNotifications()) ?? [];
    for (const n of shown) {
      const url = (n.data as { url?: unknown } | null)?.url;
      if (typeof url === 'string' && url.includes(`c=${channelId}`)) n.close();
    }
  } catch {
    // No service worker (not installed, or not https): nothing to clear.
  }
}

/**
 * While a channel is open on screen: tells the server (so new messages there don't notify you), marks that channel's
 * notifications read, and clears them from the phone's tray. Stops when you leave, switch apps or lock the screen.
 */
export function useViewingChannel(channelId: string, messageCount: number) {
  const sb = useSupabase();

  useEffect(() => {
    let on = false;
    const set = (id: string | null) =>
      void sb.rpc('chat_set_viewing', { p_channel: id }).then(() => undefined);
    const update = () => {
      if (looking()) {
        on = true;
        set(channelId);
        void sb.rpc('chat_mark_read', { p_channel: channelId }).then(() => undefined);
        void clearTray(channelId);
      } else if (on) {
        on = false;
        set(null);
      }
    };
    update();
    const beat = window.setInterval(() => looking() && set(channelId), BEAT_MS);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    return () => {
      window.clearInterval(beat);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      set(null);
    };
  }, [sb, channelId]);

  // New messages arriving while you watch: keep their notifications (e.g. a mention made just before) read too.
  useEffect(() => {
    if (!looking()) return;
    void sb.rpc('chat_mark_read', { p_channel: channelId }).then(() => undefined);
  }, [sb, channelId, messageCount]);
}
