/*
 * ViewRow - the "View" row of the info panel's Environment section (FR-01.86, unit 4; E-8, E-10, R-2, R-11).
 *
 * Shows whether this task is a chat or a terminal and one control to switch to the other. It reads the
 * task-view context only (so every mounted panel shows the same state and is disabled together) and
 * imports nothing from components/chat/ (fence test). The server decides whether a confirmation is
 * needed; the question is inline, never a modal. Hidden when Settings say terminal, while the view is
 * pending, for a task the chat cannot run or that was closed when the page loaded, and in a context that
 * offers no switch. Focus follows the interaction in the instance that was used: onto "Yes" when the
 * question appears, back onto the switch button when it closes or the switch has happened.
 */
import { useEffect, useRef } from "react";

import { useTaskViewContext } from "../../../contexts/TaskViewContext";

const WHAT_STOPS = {
  answer: "The running answer is stopped. Switch to the terminal anyway?",
  terminal: "The terminal session of this task is stopped. Switch to the chat anyway?",
  unknown: "What is running in this view is stopped. Switch anyway?",
} as const;

export function ViewRow() {
  const { view, canSwitch, switching, viewProblem, confirmFor, switchView, dismissConfirm } = useTaskViewContext();
  const yesRef = useRef<HTMLButtonElement>(null);
  const switchRef = useRef<HTMLButtonElement>(null);
  const keepFocus = useRef(false); // set by a click in THIS instance; consumed once the right button can take focus
  useEffect(() => {
    if (!keepFocus.current || switching) return;
    const target = confirmFor ? yesRef.current : switchRef.current;
    if (!target) return;
    target.focus();
    keepFocus.current = false;
  });
  if (!canSwitch || view === "pending" || !switchView) return null;
  const to = view === "chat" ? "terminal" : "chat";
  const toLabel = to === "chat" ? "Chat" : "Terminal";
  return (
    <>
      <div className="env-row" data-testid="env-view">
        <span className="env-k">View</span>
        <span className="env-v">
          {confirmFor ? (
            <span role="alert" data-testid="env-view-confirm">
              <span>{WHAT_STOPS[confirmFor.running ?? "unknown"]}</span>{" "}
              <button ref={yesRef} type="button" className="env-pill env-pill-btn" disabled={switching} data-testid="env-view-confirm-yes" onClick={() => { keepFocus.current = true; void switchView(confirmFor.to, true); }}>
                <span>Switch to {confirmFor.to}</span>
              </button>{" "}
              <button type="button" className="env-pill env-pill-btn" disabled={switching} data-testid="env-view-confirm-no" onClick={() => { keepFocus.current = true; dismissConfirm?.(); }}>
                <span>Keep {view}</span>
              </button>
            </span>
          ) : (
            <>
              <span data-testid="env-view-current">{view === "chat" ? "Chat" : "Terminal"}</span>{" "}
              <button ref={switchRef} type="button" className="env-pill env-pill-btn" disabled={switching} data-testid="env-view-switch" onClick={() => { keepFocus.current = true; void switchView(to); }}>
                <span>Switch to {toLabel.toLowerCase()}</span>
              </button>
            </>
          )}
        </span>
      </div>
      {viewProblem ? (
        <p className="env-empty" role="status" data-testid="env-view-problem">{viewProblem}</p>
      ) : null}
    </>
  );
}
