/**
 * Common FTC parts and suppliers, for quick filling in Parts Inventory and Purchase Requests (Tundra Tech
 * customization, CUSTOMIZATIONS.md). Shared here because tabs never import each other. Part numbers and links were
 * checked against goBILDA's and REV's sites in December 2026; add to this list as the team buys new things.
 * Batteries are left out on purpose: the Battery Tracker tab keeps those.
 * Import from '@teamhub/sdk/ftc-parts' (not the main entry), so only the tabs that use it load it.
 */

export interface CatalogPart {
  name: string;
  vendor: string;
  sku: string;
  url: string;
  /** One of the default categories; mapped to the team's own categories when it doesn't have this one. */
  category:
    'Motors & servos' | 'Electronics' | 'Structure' | 'Hardware' | 'Wheels & drivetrain' | 'Tools' | 'Other';
}

/** Suppliers FTC teams buy from, with the web address used to recognize a pasted product link. */
export const VENDORS: { name: string; domain: string }[] = [
  { name: 'goBILDA', domain: 'gobilda.com' },
  { name: 'REV Robotics', domain: 'revrobotics.com' },
  { name: 'AndyMark', domain: 'andymark.com' },
  { name: 'Studica', domain: 'studica.com' },
  { name: 'ServoCity', domain: 'servocity.com' },
  { name: 'Axon Robotics', domain: 'axon-robotics.com' },
  { name: 'Swyft Robotics', domain: 'swyftrobotics.com' },
  { name: 'Pitsco (TETRIX)', domain: 'pitsco.com' },
  { name: 'McMaster-Carr', domain: 'mcmaster.com' },
  { name: 'Pololu', domain: 'pololu.com' },
  { name: 'Adafruit', domain: 'adafruit.com' },
  { name: 'SparkFun', domain: 'sparkfun.com' },
  { name: 'DigiKey', domain: 'digikey.com' },
  { name: 'Amazon', domain: 'amazon.com' },
];

const gb = 'https://www.gobilda.com/';
const rev = (n: string) => `https://www.revrobotics.com/rev-${n}/`;

const yellowJacket: [rpm: number, ratio: string, code: string][] = [
  [6000, '1:1', '0001'],
  [1620, '3.7:1', '0003'],
  [1150, '5.2:1', '0005'],
  [435, '13.7:1', '0014'],
  [312, '19.2:1', '0019'],
  [223, '26.9:1', '0027'],
  [117, '50.9:1', '0051'],
  [84, '71.2:1', '0071'],
  [60, '99.5:1', '0100'],
  [43, '139:1', '0139'],
  [30, '188:1', '0188'],
];

export const CATALOG: CatalogPart[] = [
  // goBILDA motors: the 5203 series (24 mm, 8 mm REX shaft) that most FTC robots use.
  ...yellowJacket.map(([rpm, ratio, code]): CatalogPart => ({
    name: `Yellow Jacket motor 5203, ${rpm} RPM (${ratio})`,
    vendor: 'goBILDA',
    sku: `5203-2402-${code}`,
    url:
      code === '0001'
        ? `${gb}5203-series-yellow-jacket-motor-1-1-ratio-24mm-length-8mm-rex-shaft-6000-rpm-3-3-5v-encoder/`
        : code === '0003'
          ? `${gb}5203-series-yellow-jacket-planetary-gear-motor-3-7-1-ratio-1620-rpm-3-3-5v-encoder/`
          : `${gb}5203-series-yellow-jacket-planetary-gear-motor-${ratio.replace('.', '-').replace(':', '-')}-ratio-24mm-length-8mm-rex-shaft-${rpm}-rpm-3-3-5v-encoder/`,
    category: 'Motors & servos',
  })),
  // Servos
  {
    name: 'Axon MAX servo MK2',
    vendor: 'goBILDA',
    sku: '2004-0025-0002',
    url: `${gb}axon-max-servo-mk2/`,
    category: 'Motors & servos',
  },
  {
    name: 'Axon MINI servo MK2',
    vendor: 'goBILDA',
    sku: '2004-0025-0001',
    url: `${gb}axon-mini-servo-mk2/`,
    category: 'Motors & servos',
  },
  {
    name: 'Dual Mode servo 2000 series, torque (25-2)',
    vendor: 'goBILDA',
    sku: '2000-0025-0002',
    url: `${gb}2000-series-dual-mode-servo-25-2-torque/`,
    category: 'Motors & servos',
  },
  {
    name: 'Dual Mode servo 2000 series, speed (25-3)',
    vendor: 'goBILDA',
    sku: '2000-0025-0003',
    url: `${gb}2000-series-dual-mode-servo-25-3-speed/`,
    category: 'Motors & servos',
  },
  {
    name: 'Dual Mode servo 2000 series, super speed (25-4)',
    vendor: 'goBILDA',
    sku: '2000-0025-0004',
    url: `${gb}2000-series-dual-mode-servo-25-4-super-speed/`,
    category: 'Motors & servos',
  },
  {
    name: 'Proton servo, steel gears, speed',
    vendor: 'goBILDA',
    sku: '2002-0180-0003',
    url: `${gb}proton-servo-steel-gears-180-rotation-speed-ratio/`,
    category: 'Motors & servos',
  },
  {
    name: 'Proton servo, steel gears, torque',
    vendor: 'goBILDA',
    sku: '2002-0180-0002',
    url: `${gb}proton-servo-steel-gears-180-rotation-torque-ratio/`,
    category: 'Motors & servos',
  },
  {
    name: 'Hitec HS-488HB servo',
    vendor: 'goBILDA',
    sku: '33485S',
    url: `${gb}hitec-hs-488hb-servo/`,
    category: 'Motors & servos',
  },
  {
    name: 'Smart Robot Servo (SRS)',
    vendor: 'REV Robotics',
    sku: 'REV-41-1097',
    url: rev('41-1097'),
    category: 'Motors & servos',
  },
  // REV motors and gearboxes
  {
    name: 'Core Hex motor',
    vendor: 'REV Robotics',
    sku: 'REV-41-1300',
    url: rev('41-1300'),
    category: 'Motors & servos',
  },
  {
    name: 'HD Hex motor (no gearbox)',
    vendor: 'REV Robotics',
    sku: 'REV-41-1291',
    url: rev('41-1291'),
    category: 'Motors & servos',
  },
  {
    name: 'HD Hex motor, 40:1 spur gearbox',
    vendor: 'REV Robotics',
    sku: 'REV-41-1301',
    url: rev('41-1301'),
    category: 'Motors & servos',
  },
  {
    name: 'UltraPlanetary gearbox kit & HD Hex motor',
    vendor: 'REV Robotics',
    sku: 'REV-41-1600',
    url: rev('41-1600'),
    category: 'Motors & servos',
  },
  {
    name: 'Ultra 90 degree gearbox',
    vendor: 'REV Robotics',
    sku: 'REV-41-2080',
    url: rev('41-2080'),
    category: 'Motors & servos',
  },
  // Control and sensors
  {
    name: 'Control Hub',
    vendor: 'REV Robotics',
    sku: 'REV-31-1595',
    url: rev('31-1595'),
    category: 'Electronics',
  },
  {
    name: 'Expansion Hub',
    vendor: 'REV Robotics',
    sku: 'REV-31-1153',
    url: rev('31-1153'),
    category: 'Electronics',
  },
  {
    name: 'Driver Hub',
    vendor: 'REV Robotics',
    sku: 'REV-31-1596',
    url: rev('31-1596'),
    category: 'Electronics',
  },
  {
    name: 'SPARKmini motor controller',
    vendor: 'REV Robotics',
    sku: 'REV-31-1230',
    url: rev('31-1230'),
    category: 'Electronics',
  },
  {
    name: 'Color Sensor V3',
    vendor: 'REV Robotics',
    sku: 'REV-31-1557',
    url: rev('31-1557'),
    category: 'Electronics',
  },
  {
    name: '2m Distance Sensor',
    vendor: 'REV Robotics',
    sku: 'REV-31-1505',
    url: rev('31-1505'),
    category: 'Electronics',
  },
  {
    name: 'Touch Sensor',
    vendor: 'REV Robotics',
    sku: 'REV-31-1425',
    url: rev('31-1425'),
    category: 'Electronics',
  },
  {
    name: 'Through Bore Encoder',
    vendor: 'REV Robotics',
    sku: 'REV-11-1271',
    url: rev('11-1271'),
    category: 'Electronics',
  },
  {
    name: 'JST-PH 6-pin to 6-pin cable',
    vendor: 'REV Robotics',
    sku: 'REV-11-1275',
    url: rev('11-1275'),
    category: 'Electronics',
  },
  {
    name: 'USB-A to USB-C cable',
    vendor: 'REV Robotics',
    sku: 'REV-11-1232',
    url: 'https://www.revrobotics.com/USB-A-to-USB-C-Cables/',
    category: 'Electronics',
  },
  {
    name: 'USB PS4-compatible gamepad',
    vendor: 'REV Robotics',
    sku: 'REV-31-2983',
    url: rev('31-2983'),
    category: 'Electronics',
  },
  {
    name: 'Pinpoint V2 odometry computer',
    vendor: 'goBILDA',
    sku: '3110-0002-0002',
    url: `${gb}pinpoint-v2-odometry-computer-imu-sensor-fusion-for-2-wheel-odometry/`,
    category: 'Electronics',
  },
  // Odometry, wheels and chassis
  {
    name: 'Swingarm odometry pod (48 mm wheel)',
    vendor: 'goBILDA',
    sku: '3110-0001-0001',
    url: `${gb}swingarm-odometry-pod-48mm-wheel/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: '4-Bar odometry pod (32 mm wheel)',
    vendor: 'goBILDA',
    sku: '3110-0001-0002',
    url: `${gb}4-bar-odometry-pod-32mm-wheel/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'GripForce mecanum wheel set, 104 mm',
    vendor: 'goBILDA',
    sku: '3625-0202-0104',
    url: `${gb}gripforce-mecanum-wheel-set-o104mm-40a-durometer-rollers/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'Mecanum wheel set, 96 mm',
    vendor: 'goBILDA',
    sku: '3213-3606-0002',
    url: `${gb}96mm-mecanum-wheel-set-70a-durometer-bearing-supported-rollers/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'Mecanum wheel set, 140 mm',
    vendor: 'goBILDA',
    sku: '3213-3606-0003',
    url: `${gb}140mm-mecanum-wheel-set-70a-durometer-bearing-supported-rollers/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'GripForce mecanum roller pack (30A)',
    vendor: 'goBILDA',
    sku: '3611-0030-0104',
    url: `${gb}gripforce-mecanum-wheel-roller-pack-30a/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'GripForce mecanum roller pack (40A)',
    vendor: 'goBILDA',
    sku: '3611-0040-0104',
    url: `${gb}gripforce-mecanum-wheel-roller-pack-40a/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'GripForce Vector intake mecanum wheel, 48 mm, left',
    vendor: 'goBILDA',
    sku: '3629-0100-0048',
    url: `${gb}gripforce-vector-intake-mecanum-wheel-48mm-left-slant-30a-durometer-rollers-8mm-rex-bore/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'GripForce Vector intake mecanum wheel, 48 mm, right',
    vendor: 'goBILDA',
    sku: '3629-0001-0048',
    url: `${gb}gripforce-vector-intake-mecanum-wheel-48mm-right-slant-30a-durometer-rollers-8mm-rex-bore/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'Strafer chassis kit (140 mm mecanum)',
    vendor: 'goBILDA',
    sku: '3209-0012-0002',
    url: `${gb}strafer-chassis-kit-140mm-mecanum-wheels/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'Strafer chassis kit (104 mm GripForce mecanum)',
    vendor: 'goBILDA',
    sku: '3209-0001-0007',
    url: `${gb}strafer-chassis-kit-104mm-gripforce-mecanum-wheels/`,
    category: 'Wheels & drivetrain',
  },
  {
    name: 'BeeLine chassis kit V2',
    vendor: 'goBILDA',
    sku: '3209-0002-0002',
    url: `${gb}beeline-chassis-kit-v2/`,
    category: 'Wheels & drivetrain',
  },
  // Structure and hardware
  {
    name: '5mm hex bearing block',
    vendor: 'REV Robotics',
    sku: 'REV-41-1683',
    url: rev('41-1683'),
    category: 'Structure',
  },
  {
    name: 'Shaft collars',
    vendor: 'REV Robotics',
    sku: 'REV-41-1327',
    url: 'https://www.revrobotics.com/shaft-collars',
    category: 'Hardware',
  },
  {
    name: 'Plastic grommet (14-1), 12 pack',
    vendor: 'goBILDA',
    sku: '2911-0014-0001',
    url: `${gb}plastic-grommet-14-1-12-pack/`,
    category: 'Hardware',
  },
  // Tools
  {
    name: 'Wera 3mm Hex-Plus T-handle',
    vendor: 'goBILDA',
    sku: '5023334001',
    url: `${gb}wera-tools-3mm-hex-plus-t-handle/`,
    category: 'Tools',
  },
];

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** Catalog parts matching what's typed: every word must appear in the name, supplier or part number. */
export function searchCatalog(q: string, limit = 8): CatalogPart[] {
  const want = words(q);
  if (!want.length) return [];
  return CATALOG.filter((p) => {
    const hay = words(`${p.name} ${p.vendor} ${p.sku} ${p.category}`).join(' ');
    return want.every((w) => hay.includes(w));
  }).slice(0, limit);
}

/** The team's category closest to a catalog category (teams can rename theirs in the setup wizard). */
export function pickCategory(want: string, have: string[]): string {
  const exact = have.find((c) => c.toLowerCase() === want.toLowerCase());
  if (exact) return exact;
  const key = want.toLowerCase().split(/[^a-z]+/)[0];
  return have.find((c) => c.toLowerCase().includes(key)) ?? '';
}

/**
 * What a pasted product link tells us: the supplier from the web address, the part number where the link has one
 * (REV, AndyMark, McMaster-Carr, Pololu, Amazon), and a name from the page's address. A link to a part in the list above
 * gives that whole part.
 */
export function partFromLink(raw: string): Partial<CatalogPart> | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, '');
  const path = decodeURIComponent(u.pathname).replace(/\/+$/, '');
  const norm = (h: string, p: string) => `${h.replace(/^www\./, '')}${p.replace(/\/+$/, '')}`.toLowerCase();
  const here = norm(host, path);
  const known = CATALOG.find((p) => {
    const c = new URL(p.url);
    return norm(c.hostname, c.pathname) === here;
  });
  if (known) return known;
  const vendor = VENDORS.find((v) => host === v.domain || host.endsWith(`.${v.domain}`))?.name;
  const out: Partial<CatalogPart> = { url: raw.trim() };
  if (vendor) out.vendor = vendor;
  const sku =
    /\/rev-(\d{2}-\d{4}(?:-[a-z0-9]+)?)$/i.exec(path)?.[1]?.toUpperCase().replace(/^/, 'REV-') ??
    /\/products\/(am-\d+[a-z0-9-]*)/i.exec(path)?.[1]?.toUpperCase() ??
    (host.endsWith('mcmaster.com')
      ? /\/(\d{4,5}[a-z]\d{1,4})(?:\/|$)/i.exec(path)?.[1]?.toUpperCase()
      : undefined) ??
    (host.endsWith('pololu.com') ? /\/product\/(\d+)/.exec(path)?.[1] : undefined) ??
    (host.includes('amazon.')
      ? /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(path)?.[1]?.toUpperCase()
      : undefined);
  if (sku) out.sku = sku;
  // A readable name from the address's last part, unless it's just a number or the part number.
  const slug = path
    .split('/')
    .filter(Boolean)
    .reverse()
    .find((s) => /[a-z]{3,}/i.test(s) && !/^(products?|dp|gp|p|item)$/i.test(s) && s.toUpperCase() !== sku);
  if (slug && !/\.(php|html?)$/i.test(slug) && !/^rev-\d/i.test(slug)) {
    const name = slug.replace(/[-_+]+/g, ' ').trim();
    out.name = (name[0].toUpperCase() + name.slice(1)).slice(0, 160);
  }
  return out;
}
