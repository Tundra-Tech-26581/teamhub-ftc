/**
 * Full screen for devices that can't install TeamHub as an app (Tundra Tech customization, CUSTOMIZATIONS.md).
 * Fire tablets can't: Silk only adds a bookmark to the home screen, and Chrome can't build the installed app there.
 * Browsers allow full screen after a tap, so "Always full screen on this device" goes full screen on the first tap
 * after TeamHub opens (and again after coming back to it), hiding the address bar until you leave.
 */
import { useEffect, useSyncExternalStore } from 'react';

const KEY = 'teamhub:fullscreen';

/** True where the page can go full screen and isn't already running as an installed app. */
export function canFullscreen(): boolean {
  if (typeof document === 'undefined' || !document.documentElement.requestFullscreen) return false;
  const installed = ['standalone', 'fullscreen'].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);
  return !installed || !!document.fullscreenElement;
}

export function toggleFullscreen() {
  const p = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
  // Refused (no tap just before, or not allowed here): nothing to do.
  p?.catch(() => {});
}

const listeners = new Set<() => void>();
function subscribe(l: () => void) {
  listeners.add(l);
  document.addEventListener('fullscreenchange', l);
  return () => {
    listeners.delete(l);
    document.removeEventListener('fullscreenchange', l);
  };
}

export function getAutoFullscreen(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function setAutoFullscreen(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: this visit only */
  }
  for (const l of listeners) l();
  // Picking the menu item is a tap, so it can go full screen straight away.
  if (on && !document.fullscreenElement) toggleFullscreen();
}

/** Re-renders when full screen or the "always" setting changes. */
export function useFullscreenState() {
  const full = useSyncExternalStore(subscribe, () => !!document.fullscreenElement, () => false);
  const auto = useSyncExternalStore(subscribe, getAutoFullscreen, () => false);
  return { full, auto };
}

/** Shell calls this once: with "always full screen" on, a tap while not full screen goes full screen. */
export function useAutoFullscreen() {
  const { auto } = useFullscreenState();
  useEffect(() => {
    if (!auto || !canFullscreen()) return;
    const go = () => {
      if (!document.fullscreenElement) toggleFullscreen();
    };
    // Capture phase, so it works whatever is tapped; the tap still does its own job.
    document.addEventListener('pointerup', go, true);
    return () => document.removeEventListener('pointerup', go, true);
  }, [auto]);
}
