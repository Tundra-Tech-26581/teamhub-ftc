/**
 * "QR sign for this page" (Tundra Tech customization, CUSTOMIZATIONS.md): a printable sign whose QR code opens the
 * page that's open now, for stations in the shop: attendance check-in by the door, the battery tracker by the
 * chargers, the practice scorer by the field, a checklist on the pit cart.
 */
import { useState } from 'react';
import { useLocation } from 'react-router';
import { Input, QrLabelsDialog, siteUrl } from '@teamhub/ui';
import { runtime } from '@teamhub/sdk';

export default function PageQr({ onClose }: { onClose: () => void }) {
  const loc = useLocation();
  const id = loc.pathname.split('/').filter(Boolean)[0] ?? '';
  const tab = runtime().modules.find((m) => m.manifest.id === id)?.manifest.name;
  const [title, setTitle] = useState(
    tab ?? (id ? id[0].toUpperCase() + id.slice(1) : runtime().config.program.name),
  );
  const [sub, setSub] = useState('Scan with your phone camera');
  const url = siteUrl(`${loc.pathname}${loc.search}`.replace(import.meta.env.BASE_URL, '/'));
  return (
    <QrLabelsDialog
      title="QR sign for this page"
      kind="sign"
      intro="Print it and put it where this page is used. Scanning it opens this page; only people signed in to TeamHub can see it."
      labels={[{ key: 'sign', url, title: title.trim() || ' ', sub: sub.trim() || undefined }]}
      onClose={onClose}
    >
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-medium">Big text</span>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-medium">Small text</span>
          <Input value={sub} onChange={(e) => setSub(e.target.value)} maxLength={80} />
        </label>
      </div>
      <p className="mb-3 truncate text-[12px] text-faint" title={url}>
        {url}
      </p>
    </QrLabelsDialog>
  );
}
