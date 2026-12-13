import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { manifest, serviceWorker } from '../../../dashboard/pwa';

describe('installable app (dashboard/pwa.ts)', () => {
  it('uses the team logo when there is one, under the site base path', () => {
    const m = manifest({
      title: 'Tundra Tech Robotics',
      base: '/hub',
      appleTouchIcon: 'branding/apple-touch-icon.png?v=1',
      themeColor: '#2563EB',
    });
    expect(m).toMatchObject({
      start_url: '/hub/',
      scope: '/hub/',
      display: 'standalone',
      short_name: 'Tundra',
    });
    expect(m.icons).toEqual([
      { src: '/hub/branding/apple-touch-icon.png?v=1', sizes: '180x180', type: 'image/png' },
    ]);
    expect(
      manifest({ title: 'Bots', base: '/', appleTouchIcon: null, themeColor: '#000' }).icons[0].src,
    ).toBe('/app-icon.svg');
  });
  it('the service worker caches nothing and only opens pages inside the site', () => {
    const sw = serviceWorker('app-icon.svg');
    expect(sw).not.toMatch(/caches\.|addEventListener\('fetch'/);
    expect(sw).toContain('if (u.href.startsWith(scope)) url = u.href;');
    // It must parse as JavaScript.
    expect(() => new Function(sw)).not.toThrow();
  });

  it('shows a white-on-transparent status-bar icon, not the app icon (which Android draws as a white square)', () => {
    const sw = serviceWorker('branding/apple-touch-icon.png');
    expect(sw).toContain("'badges/' + badgeName + '.png'");
    expect(sw).not.toContain('badge: icon');
    for (const name of ['default', 'match', 'queue', 'rank']) {
      const png = readFileSync(`dashboard/public/badges/${name}.png`);
      // A PNG with an alpha channel (colour type 6 = RGBA).
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect(png[25]).toBe(6);
    }
  });
});
