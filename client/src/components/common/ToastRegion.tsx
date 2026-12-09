/*
 * ToastRegion — shows the undo toasts of lib/undoToast. Bottom left on wide
 * screens, above the tab bar on a phone. A toast waits while the pointer or the
 * keyboard focus is on it.
 */
import { X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { dismissToast, getToasts, subscribeToasts, type UndoToast } from "../../lib/undoToast";

function Toast({ toast }: { toast: UndoToast }) {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => dismissToast(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [held, toast]);

  return (
    <div
      className="sw-toast"
      data-testid="undo-toast"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="sw-toast-message">{toast.message}</span>
      {toast.onUndo && (
        <button
          type="button"
          className="sw-toast-undo"
          onClick={() => {
            dismissToast(toast.id);
            toast.onUndo?.();
          }}
        >
          Undo
        </button>
      )}
      {toast.action && (
        <button
          type="button"
          className="sw-toast-undo"
          onClick={() => {
            dismissToast(toast.id);
            toast.action?.run();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="sw-toast-close" aria-label="Dismiss" onClick={() => dismissToast(toast.id)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastRegion() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  return (
    <div className="sw-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}
