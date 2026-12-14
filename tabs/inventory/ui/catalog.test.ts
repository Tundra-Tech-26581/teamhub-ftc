/** Quick adding (Tundra Tech customization): the common-parts list, supplier links and category matching. */
import { describe, expect, it } from 'vitest';
import { CATALOG, VENDORS, partFromLink, pickCategory, searchCatalog } from './catalog';

describe('common parts list', () => {
  it('has no duplicate part numbers and only known suppliers', () => {
    const skus = CATALOG.map((p) => p.sku);
    expect(new Set(skus).size).toBe(skus.length);
    const vendors = new Set(VENDORS.map((v) => v.name));
    for (const p of CATALOG) {
      expect(vendors.has(p.vendor), p.name).toBe(true);
      expect(p.url, p.name).toMatch(/^https:\/\/www\.(gobilda|revrobotics)\.com\//);
    }
  });

  it('builds goBILDA motor links that match goBILDA’s pages', () => {
    const url = (sku: string) => CATALOG.find((p) => p.sku === sku)?.url;
    // Copied from goBILDA's Yellow Jacket page (December 2026).
    expect(url('5203-2402-0019')).toBe(
      'https://www.gobilda.com/5203-series-yellow-jacket-planetary-gear-motor-19-2-1-ratio-24mm-length-8mm-rex-shaft-312-rpm-3-3-5v-encoder/',
    );
    expect(url('5203-2402-0100')).toBe(
      'https://www.gobilda.com/5203-series-yellow-jacket-planetary-gear-motor-99-5-1-ratio-24mm-length-8mm-rex-shaft-60-rpm-3-3-5v-encoder/',
    );
    expect(url('5203-2402-0139')).toBe(
      'https://www.gobilda.com/5203-series-yellow-jacket-planetary-gear-motor-139-1-ratio-24mm-length-8mm-rex-shaft-43-rpm-3-3-5v-encoder/',
    );
    expect(url('5203-2402-0003')).toBe(
      'https://www.gobilda.com/5203-series-yellow-jacket-planetary-gear-motor-3-7-1-ratio-1620-rpm-3-3-5v-encoder/',
    );
    expect(url('5203-2402-0001')).toBe(
      'https://www.gobilda.com/5203-series-yellow-jacket-motor-1-1-ratio-24mm-length-8mm-rex-shaft-6000-rpm-3-3-5v-encoder/',
    );
  });

  it('finds parts by any words, supplier or part number', () => {
    expect(searchCatalog('312 yellow')[0].sku).toBe('5203-2402-0019');
    expect(searchCatalog('control hub')[0].sku).toBe('REV-31-1595');
    expect(searchCatalog('rev-31-1557')[0].name).toBe('Color Sensor V3');
    expect(searchCatalog('axon').map((p) => p.name)).toEqual(['Axon MAX servo MK2', 'Axon MINI servo MK2']);
    expect(searchCatalog('x')).toEqual(
      CATALOG.filter((p) => /x/i.test(`${p.name} ${p.vendor} ${p.sku} ${p.category}`)).slice(0, 8),
    );
    expect(searchCatalog('   ')).toEqual([]);
  });
});

describe('pasted product links', () => {
  it('a link to a listed part gives the whole part', () => {
    expect(partFromLink('https://www.gobilda.com/axon-mini-servo-mk2/')).toMatchObject({
      name: 'Axon MINI servo MK2',
      sku: '2004-0025-0001',
      vendor: 'goBILDA',
    });
    expect(partFromLink('https://revrobotics.com/rev-31-1153')).toMatchObject({
      name: 'Expansion Hub',
      sku: 'REV-31-1153',
    });
  });

  it('reads the supplier, part number and a name from other links', () => {
    expect(partFromLink('https://www.revrobotics.com/rev-41-9999/')).toEqual({
      url: 'https://www.revrobotics.com/rev-41-9999/',
      vendor: 'REV Robotics',
      sku: 'REV-41-9999',
    });
    expect(partFromLink('https://www.andymark.com/products/am-4734-bundle')).toMatchObject({
      vendor: 'AndyMark',
      sku: 'AM-4734-BUNDLE',
    });
    expect(partFromLink('https://www.mcmaster.com/91290A115/')).toMatchObject({
      vendor: 'McMaster-Carr',
      sku: '91290A115',
    });
    expect(partFromLink('https://www.amazon.com/Some-Zip-Ties/dp/B07ABCDEFG?ref=x')).toMatchObject({
      vendor: 'Amazon',
      sku: 'B07ABCDEFG',
      name: 'Some Zip Ties',
    });
    expect(partFromLink('https://www.gobilda.com/1120-series-u-channel/')).toEqual({
      url: 'https://www.gobilda.com/1120-series-u-channel/',
      vendor: 'goBILDA',
      name: '1120 series u channel',
    });
    expect(partFromLink('https://example.org/widgets/blue-widget')).toEqual({
      url: 'https://example.org/widgets/blue-widget',
      name: 'Blue widget',
    });
  });

  it('ignores things that are not links', () => {
    expect(partFromLink('gobilda motor')).toBeNull();
    expect(partFromLink('')).toBeNull();
  });
});

describe('categories', () => {
  it('uses the team’s own category names', () => {
    expect(pickCategory('Motors & servos', ['Motors & servos', 'Electronics'])).toBe('Motors & servos');
    expect(pickCategory('Electronics', ['electronics'])).toBe('electronics');
    expect(pickCategory('Motors & servos', ['Motors', 'Other'])).toBe('Motors');
    expect(pickCategory('Tools', ['Motors'])).toBe('');
  });
});
