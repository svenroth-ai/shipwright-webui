/*
 * RemoteControlRow — the "Remote Control" row of the info panel for a task shown as a chat (FR-01.86, E-10, R-1, R-15).
 *
 * It REPLACES the read-only pill for such a task (same container id `env-remote-control`). It shows the state and one control
 * that switches Remote Control on or off, plus a link to the session on claude.ai while it is connected. It reads the server's
 * state through useChatRemote (the panel is shown where no chat socket is open) and imports nothing from components/chat/.
 */
import { useChatRemote } from "../../../hooks/useChatRemote";
import { safeRemoteUrl, type RemoteState } from "../../../lib/chatRemoteApi";

const LABEL: Record<RemoteState, string> = {
  off: "Off",
  waiting: "Connects with your next message",
  connecting: "Connecting…",
  connected: "Connected",
  failed: "Failed",
};

export function RemoteControlRow({ taskId, active }: { taskId: string; active: boolean }) {
  const rc = useChatRemote(taskId, active);
  const view = rc.view;
  const state: RemoteState | null = view?.state ?? null;
  const mayBeLive = state === "failed" && view?.mayBeLive === true; // failed, but the session may still be reachable: offer the way out, not a new start
  const on = state === "waiting" || state === "connecting" || state === "connected" || mayBeLive;
  const link = state === "connected" ? safeRemoteUrl(view?.url) : null; // checked again here, whatever the server sent
  const label = rc.unavailable ? "Not available" : mayBeLive ? "May still be on" : state === null ? (rc.isError ? "Unknown" : "…") : LABEL[state];
  return (
    <>
      <div className="env-row" data-testid="env-remote-control" data-state={state ?? "unknown"}>
        <span className="env-k">Remote Control</span>
        <span className="env-v env-v-wrap">
          <span className="env-pill" data-state={state === "connected" ? "on" : state === "failed" ? "failed" : on ? "waiting" : state === null ? "unknown" : "off"} data-testid="env-rc-state" role="status">{label}</span>
          {link !== null ? (
            <a className="env-pill env-pill-btn" href={link} target="_blank" rel="noopener noreferrer" data-testid="env-rc-link"><span>Open in Claude</span></a>
          ) : null}
          {view && !rc.unavailable && view.canSwitch ? (
            <button type="button" className="env-pill env-pill-btn" data-testid="env-rc-switch" aria-pressed={on} disabled={rc.pending} onClick={() => rc.setEnabled(!on)}>
              <span>{on ? "Switch off" : "Switch on"}</span>
            </button>
          ) : null}
        </span>
      </div>
      {mayBeLive ? (
        <p className="env-empty" role="status" data-testid="env-rc-problem">
          Remote Control may still be on{view?.detail ? ` (${view.detail})` : ""}. Switch it off to be sure. The chat keeps working.
        </p>
      ) : state === "failed" ? (
        <p className="env-empty" role="status" data-testid="env-rc-problem">
          Remote Control did not start{view?.detail ? `: ${view.detail}` : ""}. The chat keeps working.
        </p>
      ) : rc.switchError ? (
        <p className="env-empty" role="status" data-testid="env-rc-problem">The change could not be sent. Try again.</p>
      ) : null}
    </>
  );
}
