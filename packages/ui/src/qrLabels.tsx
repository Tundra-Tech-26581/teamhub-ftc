/**
 * Printable QR labels and signs (Tundra Tech customization, CUSTOMIZATIONS.md): ties physical things (parts bins,
 * the robot, a check-in station) to their page in TeamHub. Scanning one with a phone camera opens that page; only
 * people signed in to TeamHub can see it.
 */
import { useRef, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { Dialog, toast } from './overlays';
import { Button } from './primitives';
import { QRCode } from './qr';

export interface QrLabel {
  key: string;
  url: string;
  /** Big text under the code (a bin name, a part, "Sign in here"). */
  title: string;
  /** Smaller line under the title. */
  sub?: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Opens the browser's print dialog for the labels: small ones four across, or a sign filling the page. */
export function printQrLabels(grid: HTMLElement | null, title: string, kind: 'labels' | 'sign') {
  const w = window.open('', '_blank');
  if (!w || !grid)
    return toast.error('Your browser blocked the print window. Allow pop-ups for this site and try again.');
  const css =
    kind === 'sign'
      ? `.g{display:block}.l{height:240mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;break-after:page}` +
        `.l svg{width:150mm;height:150mm}.l p{margin:6mm 0 0;font-size:40pt;font-weight:700}.l small{display:block;margin-top:3mm;font-size:18pt;color:#444}`
      : `.g{display:grid;grid-template-columns:repeat(4,1fr);gap:5mm}.l{border:1px dashed #999;padding:3mm;text-align:center;break-inside:avoid}` +
        `.l svg{width:30mm;height:30mm}.l p{margin:1mm 0 0;font-size:14pt;font-weight:700;overflow-wrap:anywhere}.l small{display:block;font-size:9pt;color:#444}`;
  w.document.write(
    `<!doctype html><title>${esc(title)}</title><style>body{margin:10mm;font-family:system-ui,sans-serif}${css}</style><div class="g">${grid.innerHTML}</div>`,
  );
  w.document.close();
  w.focus();
  w.print();
}

export function QrLabelsDialog({
  title,
  intro,
  labels,
  kind = 'labels',
  children,
  onClose,
}: {
  title: string;
  intro: ReactNode;
  labels: QrLabel[];
  kind?: 'labels' | 'sign';
  /** Controls above the labels (what to print). */
  children?: ReactNode;
  onClose: () => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            icon={<Printer className="size-4" />}
            disabled={!labels.length}
            onClick={() => printQrLabels(grid.current, title, kind)}
          >
            Print
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">{intro}</p>
      {children}
      {labels.length ? (
        <div
          ref={grid}
          className={kind === 'sign' ? 'grid place-items-center' : 'grid grid-cols-2 gap-2 sm:grid-cols-4'}
          data-qr-labels
        >
          {labels.map((l) => (
            <div key={l.key} className="l rounded-md border border-dashed border-border p-2 text-center">
              <QRCode
                value={l.url}
                size={kind === 'sign' ? 200 : 96}
                className="mx-auto"
                label={`QR code for ${l.title}`}
              />
              <p
                className={
                  kind === 'sign' ? 'mt-2 text-[22px] font-bold' : 'mt-1 break-words text-[14px] font-bold'
                }
              >
                {l.title}
              </p>
              {l.sub && <small className="block text-[11.5px] text-muted">{l.sub}</small>}
            </div>
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-[13px] text-faint">Nothing to print yet.</p>
      )}
    </Dialog>
  );
}

/** The full link to a page of this site, for a QR code. */
export const siteUrl = (path: string) =>
  `${location.origin}${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
