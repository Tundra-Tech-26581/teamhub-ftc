/**
 * iPhone and iPad helpers (Tundra Tech customization, CUSTOMIZATIONS.md). Kept tiny: client.tsx uses them on every
 * page to decide whether to load the "add to Home Screen" card.
 */

/** iPhone, iPod or iPad (iPads report themselves as a Mac with a touch screen). */
export const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** Opened from a Home Screen icon (an installed web app), not a browser tab. */
export const isHomeScreenApp = () =>
  typeof window !== 'undefined' &&
  ((navigator as { standalone?: boolean }).standalone === true ||
    !!window.matchMedia?.('(display-mode: standalone)').matches);

const KEY = 'teamhub:ios-install-hidden';
const AGAIN_AFTER = 14 * 86_400_000;

/** "Not now" hides the card for two weeks on this device. */
export function installCardHidden(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(KEY) ?? 0) < AGAIN_AFTER;
  } catch {
    return false;
  }
}
export function hideInstallCard() {
  try {
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Private browsing can block storage; the card just shows again next time.
  }
}
