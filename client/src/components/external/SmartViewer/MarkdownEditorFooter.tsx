/*
 * MarkdownEditorFooter — the phase-dependent action-button row inside
 * MarkdownEditorModal (Cancel/Review, Back/Save, Reload&discard, Close).
 * Split out of the modal to stay under the 300-line anti-ratchet ceiling;
 * purely presentational, no state of its own.
 * On touch the buttons are the app's shared ones (styles/buttons.css), as in the
 * board's filter sheet; with a mouse they look as before (FR-01.38).
 */
import { useInputMode } from "../../../hooks/useWidthClass";

type Phase = "loading" | "load_error" | "editing" | "diff" | "saving" | "conflict";

interface Props {
  phase: Phase;
  busy: boolean;
  edited: string;
  original: string;
  onClose: () => void;
  onReload: () => void;
  onBackToEditor: () => void;
  onReview: () => void;
  onSave: () => void;
  reloadLabel?: string;
  savingLabel?: string;
}

const btnBase =
  "mde-btn rounded-[6px] px-3 py-1.5 text-[12px] font-medium transition disabled:opacity-50";

type Kind = "secondary" | "quiet" | "danger" | "primary";

const WITH_MOUSE: Record<Kind, string> = {
  secondary: `${btnBase} bg-[var(--color-muted-bg,#ede8e1)] text-[var(--color-text,#1a1a1a)]`,
  quiet: `${btnBase} text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)]`,
  danger: `${btnBase} bg-[var(--color-error,#DC2626)] text-white`,
  primary: `${btnBase} bg-[var(--color-primary,#6b5e56)] text-white`,
};

const ON_TOUCH: Record<Kind, string> = {
  secondary: "mde-btn btn-outline disabled:opacity-50",
  quiet: "mde-btn btn-outline disabled:opacity-50",
  danger: "mde-btn mde-btn--danger btn-outline btn-outline--danger",
  primary: "mde-btn btn-primary",
};

export function MarkdownEditorFooter({
  phase,
  busy,
  edited,
  original,
  onClose,
  onReload,
  onBackToEditor,
  onReview,
  onSave,
  reloadLabel = "Reload & discard my changes",
  savingLabel = "Saving…",
}: Props) {
  const looks = useInputMode() === "touch" ? ON_TOUCH : WITH_MOUSE;
  if (phase === "load_error") {
    return (
      <button type="button" className={looks.secondary} onClick={onClose} data-testid="md-editor-close-error">
        Close
      </button>
    );
  }
  if (phase === "conflict") {
    return (
      <>
        <button type="button" className={looks.quiet} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className={looks.danger} onClick={onReload} data-testid="md-editor-reload">
          {reloadLabel}
        </button>
      </>
    );
  }
  if (phase === "diff" || phase === "saving") {
    return (
      <>
        <button type="button" disabled={busy} className={looks.quiet} onClick={onBackToEditor} data-testid="md-editor-back">
          ← Back to editor
        </button>
        <button type="button" disabled={busy || edited === original} className={looks.primary} onClick={onSave} data-testid="md-editor-save">
          {busy ? savingLabel : "Save"}
        </button>
      </>
    );
  }
  return (
    <>
      <button type="button" className={looks.quiet} onClick={onClose} data-testid="md-editor-cancel">
        Cancel
      </button>
      <button type="button" disabled={phase !== "editing"} className={looks.primary} onClick={onReview} data-testid="md-editor-review">
        Review changes →
      </button>
    </>
  );
}
