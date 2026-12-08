/*
 * TerminalNotices — the two small toasts over the embedded terminal: a failed
 * image paste, and the one-click ".claude-pastes/ to .gitignore" suggestion
 * (ADR-067 AC-8). Moved out of TaskDetailPage unchanged.
 */
import { useCallback, useState } from "react";

export function useTerminalNotices(taskId: string | undefined) {
  const [gitignoreOpen, setGitignoreOpen] = useState(false);
  const [appending, setAppending] = useState(false);
  const [gitignoreError, setGitignoreError] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);

  const onGitignoreSuggestion = useCallback(() => {
    setGitignoreOpen(true);
    setGitignoreError(null);
  }, []);
  // External review F-v2: surface paste-image upload failures; auto-dismiss after 4 s.
  const onPasteImageError = useCallback((detail: string) => {
    setPasteError(detail);
    window.setTimeout(() => setPasteError((curr) => (curr === detail ? null : curr)), 4000);
  }, []);
  const append = useCallback(async () => {
    if (!taskId) return;
    setAppending(true);
    setGitignoreError(null);
    try {
      // External code-review F9: only dismiss the toast on success.
      const res = await fetch(`/api/terminal/${encodeURIComponent(taskId)}/append-gitignore`, { method: "POST" });
      if (res.ok) {
        setGitignoreOpen(false);
      } else {
        let detail = `HTTP ${res.status}`;
        try {
          const body = (await res.json()) as { error?: string; detail?: string } | null;
          if (body?.error) detail = body.error;
        } catch {
          /* fall back to status code */
        }
        setGitignoreError(detail);
      }
    } catch (err) {
      setGitignoreError(err instanceof Error ? err.message : String(err));
    } finally {
      setAppending(false);
    }
  }, [taskId]);

  const notices = (
    <>
      {pasteError ? (
        <div
          className="absolute bottom-3 left-3 flex items-center gap-2 rounded border border-[var(--color-error,#DC2626)] bg-[var(--color-surface,#ffffff)] px-3 py-2 text-[12px] text-[var(--color-error,#DC2626)] shadow"
          data-testid="paste-image-error-toast"
          role="alert"
        >
          <span>Image paste failed: {pasteError}</span>
          <button
            type="button"
            onClick={() => setPasteError(null)}
            className="text-[12px] text-[var(--color-muted,#6b7280)]"
            data-testid="paste-image-error-dismiss"
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      ) : null}
      {gitignoreOpen ? (
        <div
          className="absolute bottom-3 right-3 flex flex-col gap-1 rounded border border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#ffffff)] px-3 py-2 text-[12px] shadow"
          data-testid="gitignore-suggestion-toast"
        >
          <div className="flex items-center gap-2">
            <span>
              Add <code>.claude-pastes/</code> to <code>.gitignore</code>?
            </span>
            <button
              type="button"
              onClick={() => void append()}
              disabled={appending}
              className="rounded bg-[var(--color-primary,#171717)] px-2 py-1 text-[12px] font-medium text-white disabled:opacity-50"
              data-testid="gitignore-suggestion-append"
            >
              {appending ? "Adding…" : "Append"}
            </button>
            <button
              type="button"
              onClick={() => setGitignoreOpen(false)}
              className="text-[12px] text-[var(--color-muted,#6b7280)]"
              data-testid="gitignore-suggestion-dismiss"
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
          {gitignoreError ? (
            <span className="text-[12px] text-[var(--color-error,#DC2626)]" data-testid="gitignore-suggestion-error">
              Failed: {gitignoreError}
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  );

  return { notices, onGitignoreSuggestion, onPasteImageError };
}
