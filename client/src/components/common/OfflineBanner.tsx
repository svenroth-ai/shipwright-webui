import { WifiOff } from "lucide-react";

import { useOnline } from "../../hooks/useOnline";

/**
 * Shown while the browser is offline (FR-01.38, unit pwa). The app opens from the stored shell, which holds no
 * user data, so without this a screen would just look empty. Same banner element as DiagnosticsBanner.
 */
export function OfflineBanner() {
  if (useOnline()) return null;
  return (
    <div
      className="flex items-center gap-2 border-b border-[var(--warn-line)] bg-warn-tint px-3 py-1.5 text-xs text-warn"
      role="status"
      data-testid="offline-banner"
    >
      <WifiOff size={14} aria-hidden="true" />
      <span className="font-semibold">You are offline.</span>
      <span>Tasks, the inbox and the terminal need a connection.</span>
    </div>
  );
}
