/**
 * "Get TeamHub on your Home Screen" for iPhone and iPad (Tundra Tech customization, CUSTOMIZATIONS.md). iPhones never
 * offer to install a web app by themselves, and notifications only work from a Home Screen icon, so this card says
 * how. Shown only in a browser tab on an iPhone or iPad; "Not now" hides it for two weeks on that device.
 */
import { useState } from 'react';
import { BellRing, Share, SquarePlus, X } from 'lucide-react';
import { Button, IconButton } from '@teamhub/ui';
import { hideInstallCard } from './ios';

export default function IosInstall() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  const close = () => {
    hideInstallCard();
    setOpen(false);
  };
  return (
    <div
      role="region"
      aria-label="Add TeamHub to your Home Screen"
      className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 mx-auto max-w-sm rounded-xl border border-border bg-surface p-4 shadow-lg"
      data-ios-install
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
          <SquarePlus className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">Get TeamHub on your Home Screen</p>
          <p className="mt-1 text-[13px] text-muted">
            Tap <Share className="inline size-4 align-[-3px]" aria-label="Share" /> <b>Share</b>, then{' '}
            <b>Add to Home Screen</b>. Open TeamHub from the new icon: it fills the screen like an app.
          </p>
          <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-muted">
            <BellRing className="mt-0.5 size-3.5 shrink-0" />
            <span>Notifications only work from the Home Screen icon.</span>
          </p>
        </div>
        <IconButton label="Close" size="sm" onClick={close}>
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant="ghost" onClick={close}>
          Not now
        </Button>
      </div>
    </div>
  );
}
