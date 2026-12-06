/*
 * EditorLoadState — what the editor dialog shows instead of a file: loading, or
 * why it could not be opened (review #4). Split out of the dialog to keep it
 * under the 300-line ceiling.
 */
import { AlertCircle, Loader2 } from "lucide-react";

export function EditorLoadState({ phase, errorMsg }: { phase: string; errorMsg: string | null }) {
  if (phase === "loading") {
    return (
      <div className="flex h-full items-center justify-center text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }} data-testid="md-editor-loading">
        <Loader2 size={16} className="mr-2 animate-spin" /> Loading…
      </div>
    );
  }
  if (phase !== "load_error") return null;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px]" style={{ color: "var(--color-error, #DC2626)" }} data-testid="md-editor-load-error">
      <AlertCircle size={20} aria-hidden="true" />
      <span>Could not open this file for editing: {errorMsg}</span>
    </div>
  );
}
