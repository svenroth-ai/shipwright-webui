import { ServerOff, WifiOff } from "lucide-react";

import { useConnection } from "../../hooks/useOnline";

/**
 * Shown while the app cannot reach its server (FR-01.38, unit pwa): the browser is offline, or it is online and the
 * worker opened the stored shell because the server is down. The stored shell holds no user data, so without this a
 * screen would just look empty. Same banner element as DiagnosticsBanner.
 */
export function OfflineBanner() {
  const connection = useConnection();
  if (connection === "online") return null;
  const Icon = connection === "offline" ? WifiOff : ServerOff;
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--warn-line)] bg-warn-tint px-3 py-1.5 text-xs text-warn"
      role="status"
      data-testid="offline-banner"
    >
      <Icon size={14} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 flex-1 basis-[12rem]">
        {connection === "offline" ? (
          <>
            <b className="font-semibold">You are offline.</b> Tasks, the inbox and the terminal need a connection.
          </>
        ) : (
          <>
            <b className="font-semibold">The server cannot be reached.</b> Tasks, the inbox and the terminal need it.
          </>
        )}
      </span>
      {connection === "unreachable" && (
        <button type="button" className="btn-outline pointer-coarse:min-h-11" onClick={() => window.location.reload()}>
          Reload
        </button>
      )}
    </div>
  );
}
