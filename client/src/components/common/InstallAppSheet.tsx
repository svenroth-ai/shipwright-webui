/*
 * InstallAppSheet — "Install as app" on iPhone and iPad, where the browser has no install prompt: the Share,
 * "Add to Home Screen" steps in the shell's sheet (FR-01.38, unit pwa).
 */
import { InstallSteps } from "./InstallSteps";
import { Sheet } from "./Sheet";

export function InstallAppSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Install as app" initialDetent="half" testId="install-sheet">
      <div className="install-sheet-body">
        <p className="install-intro">
          Open the Share menu in Safari and choose Add to Home Screen. The app then opens full screen like a native one.
        </p>
        <InstallSteps />
      </div>
      {/* pinned under the scrolling steps, so "Got it" is always in reach */}
      <div className="install-sheet-foot">
        <button type="button" className="btn-primary install-sheet-done" onClick={() => onOpenChange(false)}>
          Got it
        </button>
      </div>
    </Sheet>
  );
}
