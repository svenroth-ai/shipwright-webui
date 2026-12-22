/*
 * RemoteControlRow — the "Remote Control" row of the info panel for a task shown as a chat (FR-01.86, E-10, R-1, R-4, R-15).
 *
 * It REPLACES the read-only pill for such a task (same container id `env-remote-control`): the label and the app's own sliding
 * switch (the one the settings use), no link. At most one quiet line of text under it: "connects with your next message",
 * "may still be on", or the reason of a failure. While a request is unconfirmed the switch is disabled, shows the position it
 * asks for and is marked busy. It reads the server's state through useChatRemote (the panel is shown where no chat socket is
 * open) and imports nothing from components/chat/.
 */
import { useChatRemote } from "../../../hooks/useChatRemote";

export function RemoteControlRow({ taskId, active }: { taskId: string; active: boolean }) {
  const rc = useChatRemote(taskId, active);
  const view = rc.view;
  const state = view?.state ?? null;
  const busy = rc.pending || view?.pending === true;
  const checked = rc.target ?? view?.on ?? false;
  const line = rc.unavailable ? "Not available for this task."
    : rc.switchError ? "The change could not be sent. Try again."
    : view?.mayBeLive ? `May still be on. Switch it off again.${view.detail ? ` (${view.detail})` : ""}`
    : state === "failed" ? `Remote Control did not start${view?.detail ? `: ${view.detail}` : ""}. The chat keeps working.`
    : state === "waiting" ? "Connects with your next message"
    : state === null && rc.isError ? "Could not be read."
    : null;
  const problem = rc.unavailable || rc.switchError || state === "failed" || view?.mayBeLive === true;
  return (
    <>
      <div className="env-row" data-testid="env-remote-control" data-state={state ?? "unknown"}>
        <label className="env-k" htmlFor={`env-rc-${taskId}`}>Remote Control</label>
        <span className="env-v" data-testid="env-rc-state" data-state={state ?? "unknown"} data-on={checked ? "" : undefined}>
          {view && !rc.unavailable && view.canSwitch ? (
            <input
              id={`env-rc-${taskId}`}
              type="checkbox"
              role="switch"
              className="sw-switch"
              data-testid="env-rc-switch"
              checked={checked}
              disabled={busy}
              aria-busy={busy}
              onChange={(e) => rc.setEnabled(e.target.checked)}
            />
          ) : null}
        </span>
      </div>
      {line !== null ? (
        <p className="env-empty" role="status" data-testid={problem ? "env-rc-problem" : "env-rc-note"}>
          {line}
          {state === "waiting" && view?.canConnect === true && !busy ? (
            <>
              {" \u00b7 "}
              <button type="button" className="env-rc-connect" data-testid="env-rc-connect" onClick={() => rc.setEnabled(true)}>Connect now</button>
            </>
          ) : null}
        </p>
      ) : null}
    </>
  );
}
