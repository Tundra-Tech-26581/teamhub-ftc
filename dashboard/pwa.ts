/**
 * Makes TeamHub an installable app with push notifications (Tundra Tech customization, see CUSTOMIZATIONS.md).
 *
 * - manifest.webmanifest: name, colours and icons, so Chrome offers "Install app" instead of a plain shortcut.
 * - sw.js: a small service worker that only shows push notifications and opens TeamHub when one is tapped.
 *   It caches nothing, so it can never serve an old version of the site.
 * - A script that registers the service worker and keeps Chrome's install event for an "Install" button.
 *
 * Kept in its own file so TeamHub updates rarely touch it; vite.config.ts only adds `pwa(meta)` to its plugins.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

interface Meta {
  title: string;
  base: string;
  appleTouchIcon: string | null;
  /** App icons made by the setup wizard from the logo; Chrome only offers "Install app" with a 192 px+ icon. */
  appIcon192?: string | null;
  appIcon512?: string | null;
  themeColor: string;
}

const DEFAULT_ICON = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${color}"/><path d="M144 176h224M256 176v192" stroke="white" stroke-width="56" stroke-linecap="round"/></svg>`;

export function manifest(meta: Meta) {
  const base = meta.base.endsWith('/') ? meta.base : `${meta.base}/`;
  const icons: { src: string; sizes: string; type: string; purpose?: string }[] = [];
  // The team's logo when it has one: the wizard makes 192 and 512 px app icons (Chrome needs at least 192 px to offer
  // "Install app"; 512 is for the splash screen) and the 180 px Apple one. Otherwise TeamHub's own icon.
  if (meta.appIcon192) icons.push({ src: `${base}${meta.appIcon192}`, sizes: '192x192', type: 'image/png' });
  if (meta.appIcon512) icons.push({ src: `${base}${meta.appIcon512}`, sizes: '512x512', type: 'image/png' });
  if (meta.appleTouchIcon) icons.push({ src: `${base}${meta.appleTouchIcon}`, sizes: '180x180', type: 'image/png' });
  // No big icons (no logo, or set up before the wizard made them): TeamHub's scalable icon keeps it installable.
  if (!meta.appIcon192 || !meta.appIcon512) icons.push({ src: `${base}app-icon.svg`, sizes: 'any', type: 'image/svg+xml' });
  const name = meta.title || 'TeamHub';
  return {
    id: base,
    name,
    short_name: name.length <= 12 ? name : name.split(/\s+/)[0].slice(0, 12),
    start_url: base,
    scope: base,
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: meta.themeColor,
    icons,
  };
}

export const serviceWorker = (
  iconPath: string,
) => `// TeamHub service worker: push notifications only. It caches nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const icon = new URL(${JSON.stringify(iconPath)}, self.registration.scope).href;
  // The small status-bar icon: Android draws only its transparent/opaque shape, so it must be a white symbol on a
  // transparent background (the app icon showed as a plain white square). One per kind of notification.
  const badgeName = ['match', 'queue', 'rank'].indexOf(data.badge) >= 0 ? data.badge : 'default';
  const badge = new URL('badges/' + badgeName + '.png', self.registration.scope).href;
  event.waitUntil(
    self.registration.showNotification(String(data.title || 'TeamHub').slice(0, 120), {
      body: String(data.body || '').slice(0, 300),
      icon,
      badge,
      tag: data.tag ? String(data.tag) : undefined,
      data: { url: String(data.url || '') },
    }),
  );
});

// Open TeamHub at the notification's page. Only pages inside this site are allowed.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  let url = scope;
  try {
    const u = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url.replace(/^\\/+/, '') : '', scope);
    if (u.href.startsWith(scope)) url = u.href;
  } catch (e) {}
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(scope) && 'focus' in c) {
          if ('navigate' in c) c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
`;

const REGISTER = (base: string) => `<script>
      // Installable app + push notifications (dashboard/pwa.ts). Keeps Chrome's install offer for the "Install" button.
      window.addEventListener('beforeinstallprompt', function (e) {
        window.__teamhubInstall = e;
        window.dispatchEvent(new Event('teamhub-installable'));
      });
      if ('serviceWorker' in navigator) {
        window.addEventListener('load', function () {
          navigator.serviceWorker.register(${JSON.stringify(base + 'sw.js')}, { scope: ${JSON.stringify(base)} }).catch(function () {});
        });
      }
    </script>`;

export function pwa(meta: Meta): Plugin {
  const base = meta.base.endsWith('/') ? meta.base : `${meta.base}/`;
  const files = () => ({
    'manifest.webmanifest': JSON.stringify(manifest(meta), null, 2),
    'sw.js': serviceWorker(meta.appleTouchIcon ?? 'app-icon.svg'),
    'app-icon.svg': DEFAULT_ICON(meta.themeColor),
  });
  let outDir = '';
  return {
    name: 'teamhub-pwa',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    // `npm run dev` serves the files from memory.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        const name = path.startsWith(base) ? path.slice(base.length) : '';
        const body = (files() as Record<string, string>)[name];
        if (!body) return next();
        res.setHeader(
          'Content-Type',
          name.endsWith('.js')
            ? 'text/javascript'
            : name.endsWith('.svg')
              ? 'image/svg+xml'
              : 'application/manifest+json',
        );
        res.setHeader('Cache-Control', 'no-cache');
        res.end(body);
      });
    },
    transformIndexHtml(html) {
      return html
        .replace('</head>', `  <link rel="manifest" href="${base}manifest.webmanifest" />\n  </head>`)
        .replace('</body>', `  ${REGISTER(base)}\n  </body>`);
    },
    closeBundle() {
      if (!outDir || !existsSync(outDir)) return;
      for (const [name, body] of Object.entries(files())) writeFileSync(resolve(outDir, name), body);
    },
  };
}
