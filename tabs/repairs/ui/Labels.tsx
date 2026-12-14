/**
 * "Something broke?" QR labels for the robot (Tundra Tech customization, CUSTOMIZATIONS.md). Each label opens
 * /repairs?new=1&subsystem=<name>: the report form with the subsystem filled in, so reporting takes seconds in the pit.
 */
import { useState } from 'react';
import { Input, QrLabelsDialog, siteUrl } from '@teamhub/ui';

const STARTERS = ['Drivetrain', 'Intake', 'Lift', 'Claw', 'Electronics'];

export function RepairLabels({ known, onClose }: { known: string[]; onClose: () => void }) {
  const [text, setText] = useState(() => (known.length ? known : STARTERS).join(', '));
  const subs = [
    ...new Set(
      text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 40);
  const labels = [
    { key: '_any', url: siteUrl('repairs?new=1'), title: 'Something broke?', sub: 'Scan to report it' },
    ...subs.map((s) => ({
      key: s,
      url: siteUrl(`repairs?new=1&subsystem=${encodeURIComponent(s)}`),
      title: s,
      sub: 'Broke? Scan to report',
    })),
  ];
  return (
    <QrLabelsDialog
      title="Repair labels"
      intro="Stick these on the robot's subsystems and the pit cart. Scanning one opens a new repair report with the subsystem already filled in."
      labels={labels}
      onClose={onClose}
    >
      <label className="mb-3 block">
        <span className="mb-1 block text-[12.5px] font-medium">Subsystems, separated by commas</span>
        <Input value={text} onChange={(e) => setText(e.target.value)} />
      </label>
    </QrLabelsDialog>
  );
}
