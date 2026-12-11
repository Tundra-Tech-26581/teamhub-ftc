import { useCallback, useEffect, useState } from 'react';
import type { Sb } from '@teamhub/sdk';

/** Chrome's install offer, kept by the script in dashboard/pwa.ts. */
interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
declare global {
  interface Window {
    __teamhubInstall?: InstallEvent;
  }
}

export const pushSupported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

export const isInstalled = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true);

/** A short name for this device, so people can tell their devices apart. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  const kind = /Android/i.test(ua)
    ? /Mobile/i.test(ua)
      ? 'Android phone'
      : 'Android tablet'
    : /iPhone|iPad/i.test(ua)
      ? 'iPhone or iPad'
      : /CrOS/.test(ua)
        ? 'Chromebook'
        : /Windows/.test(ua)
          ? 'Windows computer'
          : /Mac OS X/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux computer'
              : 'Device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/.test(ua)
      ? 'Samsung Internet'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : '';
  return browser ? `${kind} (${browser})` : kind;
}

function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function publicKey(sb: Sb): Promise<string> {
  const { data } = await sb.rpc('push_public_key');
  if (typeof data === 'string' && data) return data;
  // First use on this site: the push function makes the key pair.
  const res = await sb.functions.invoke('push', { body: { action: 'key' } });
  const key = (res.data as { publicKey?: string } | null)?.publicKey;
  if (!key)
    throw new Error(
      "Couldn't reach the server's push function. An admin can install it again with npm run setup > Edit > Review & apply.",
    );
  return key;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  return existing ?? navigator.serviceWorker.ready;
}

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on' | 'loading';

/** Whether this device gets notifications, and turning that on or off. */
export function usePush(sb: Sb) {
  const [state, setState] = useState<PushState>(pushSupported() ? 'loading' : 'unsupported');
  const refresh = useCallback(async () => {
    if (!pushSupported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('blocked');
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const turnOn = async () => {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setState(permission === 'denied' ? 'blocked' : 'off');
      return false;
    }
    const reg = await registration();
    const key = await publicKey(sb);
    let sub = await reg.pushManager.getSubscription();
    if (!sub)
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(key) as BufferSource,
      });
    const j = sub.toJSON();
    const { error } = await sb.rpc('push_register', {
      p_endpoint: j.endpoint,
      p_p256dh: j.keys?.p256dh,
      p_auth: j.keys?.auth,
      p_device: deviceName(),
    });
    if (error) throw error;
    setState('on');
    return true;
  };

  const turnOff = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await sb.rpc('push_unregister', { p_endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    setState('off');
  };

  return { state, turnOn, turnOff, refresh };
}

/** Chrome's "Install app" offer, if it has made one on this page. */
export function useInstall() {
  const [offer, setOffer] = useState<InstallEvent | undefined>(() =>
    typeof window !== 'undefined' ? window.__teamhubInstall : undefined,
  );
  const [installed, setInstalled] = useState(isInstalled());
  useEffect(() => {
    const onOffer = () => setOffer(window.__teamhubInstall);
    const onInstalled = () => (setInstalled(true), setOffer(undefined));
    window.addEventListener('teamhub-installable', onOffer);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('teamhub-installable', onOffer);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  const install = async () => {
    if (!offer) return;
    await offer.prompt();
    const { outcome } = await offer.userChoice;
    if (outcome === 'accepted') setInstalled(true);
    window.__teamhubInstall = undefined;
    setOffer(undefined);
  };
  return { canInstall: !!offer && !installed, installed, install };
}
