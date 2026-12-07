/*
 * MockupReviewOverlay — full-bleed, sandboxed in-app host for the design
 * phase's OWN emitted review viewer (FR-01.45, AC1/AC2).
 *
 * Radix Dialog (shared pattern with SmartViewerModal) but FULL-BLEED
 * (`inset-0`) — the viewer owns the whole surface. The iframe loads the
 * server-hosted `.../designs/index.html` (which the server serves as text/html
 * with an injected bridge that overrides `window.showSaveFilePicker`). When the
 * user clicks Export in the viewer's own feedback panel, the bridge posts the
 * markdown here; we validate origin + source and HOLD it: the host shows the
 * text in its own preview, asks "Save it as the next round?", and only the
 * operator's Save click there writes exactly that text into the worktree via `writeDesignFeedback` and shows "Saved — Round N"
 * (WU 14D 3f-bis: the viewer is agent script and can post the message without
 * any click; the sandboxed frame cannot reach the host's button). The panel
 * stays open (user decision) — Resume is a separate explicit click on the card.
 *
 * Sandbox: `allow-scripts allow-modals`, never `allow-same-origin`
 * (assistant-sessions WU 14D): the viewer is agent-authored script, and on the
 * WebUI's own origin it could POST the operator routes. The server adds the
 * same sandbox as a CSP on every design response, so the viewer runs in an
 * opaque origin; its feedback arrives with `event.origin === "null"` and is
 * accepted only from this iframe's own window (`event.source`). The viewer's
 * localStorage is an in-memory stand-in the bridge installs (serve route
 * header).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Loader2, MonitorPlay, X } from "lucide-react";

import {
  designsViewerUrl,
  writeDesignFeedback,
  isDesignFeedbackMessage,
} from "../../lib/designReviewApi";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  /** Lift the saved round up so the card can hint "press Resume to apply". */
  onFeedbackSaved?: (round: number) => void;
}

type SaveState =
  | { kind: "idle" }
  | { kind: "pending"; markdown: string }
  | { kind: "saving" }
  | { kind: "saved"; round: number }
  | { kind: "error"; message: string };

export function MockupReviewOverlay({
  open,
  onOpenChange,
  projectId,
  onFeedbackSaved,
}: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });

  const handleMessage = useCallback(
    (event: MessageEvent) => {
      // The sandboxed (opaque-origin) viewer in THIS iframe only (plan review R7; WU 14D).
      if (event.origin !== "null") return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!isDesignFeedbackMessage(event.data)) return;
      // Hold it: the viewer is agent-authored script and can post this message without any click
      // (WU 14D 3f-bis doubt review). The host shows the text itself and only the operator's Save in
      // this host bar writes it. The first post wins while one is pending, so the script cannot swap
      // the text after the operator read it; Discard clears it for a fresh Export.
      const markdown = event.data.markdown;
      setSave((prev) => (prev.kind === "saving" || prev.kind === "pending" ? prev : { kind: "pending", markdown }));
    },
    [],
  );

  const confirmSave = useCallback(() => {
    if (save.kind !== "pending") return;
    const markdown = save.markdown;
    setSave({ kind: "saving" });
    writeDesignFeedback(projectId, markdown)
      .then((res) => {
        setSave({ kind: "saved", round: res.round });
        onFeedbackSaved?.(res.round);
      })
      .catch((err: unknown) => {
        setSave({
          kind: "error",
          message: err instanceof Error ? err.message : "Could not save feedback.",
        });
      });
  }, [save, projectId, onFeedbackSaved]);

  const discard = useCallback(() => setSave({ kind: "idle" }), []);

  useEffect(() => {
    if (!open) {
      setSave({ kind: "idle" });
      return;
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [open, handleMessage]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          data-testid="mockup-review-overlay"
          className="fixed inset-0 z-50 flex flex-col pl-[var(--safe-l)] pr-[var(--safe-r)] bg-[var(--color-surface,#ffffff)]"
        >
          <div className="flex items-center gap-2 border-b border-[var(--color-border,#e0dbd4)] px-4 py-2.5">
            <MonitorPlay
              size={15}
              className="shrink-0 text-[var(--color-accent,#857568)]"
              aria-hidden="true"
            />
            <Dialog.Title className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--color-text,#1a1a1a)]">
              Review mockups
            </Dialog.Title>

            <SaveIndicator save={save} onSave={confirmSave} onDiscard={discard} />

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                data-testid="mockup-review-close"
                className="rounded-[6px] p-1 text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)] hover:text-[var(--color-text,#1a1a1a)]"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          {save.kind === "pending" && (
            <section
              aria-label="Feedback to save"
              className="border-b border-[var(--color-border,#e0dbd4)] bg-[var(--color-surface,#ffffff)] px-4 py-2"
            >
              <p className="mb-1 text-[12px] text-[var(--color-muted,#6b7280)]">
                This is exactly what Save writes as the next round. If it is not what you exported, press Discard.
              </p>
              <pre
                data-testid="mockup-review-preview"
                className="max-h-[30vh] overflow-auto whitespace-pre-wrap rounded-[6px] bg-[var(--color-muted-bg,#ede8e1)] p-2 text-[12px] text-[var(--color-text,#1a1a1a)]"
              >
                {save.markdown}
              </pre>
            </section>
          )}

          <div className="min-h-0 flex-1 overflow-hidden bg-[var(--color-muted-bg,#ede8e1)]">
            <iframe
              ref={iframeRef}
              title="Design mockups review viewer"
              src={designsViewerUrl(projectId)}
              // Never allow-same-origin: agent-authored script must not run on the WebUI's origin (WU 14D).
              sandbox="allow-scripts allow-modals"
              className="h-full w-full border-0"
              data-testid="mockup-review-iframe"
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SaveIndicator({ save, onSave, onDiscard }: { save: SaveState; onSave: () => void; onDiscard: () => void }) {
  if (save.kind === "pending") {
    return (
      <span data-testid="mockup-review-pending" className="inline-flex items-center gap-2 text-[12px] text-[var(--color-text,#1a1a1a)]">
        <span>Feedback ready. Save it as the next round?</span>
        <button
          type="button"
          data-testid="mockup-review-save"
          onClick={onSave}
          className="rounded-[6px] bg-[var(--color-accent,#857568)] px-2 py-0.5 font-semibold text-white"
        >
          Save
        </button>
        <button
          type="button"
          data-testid="mockup-review-discard"
          onClick={onDiscard}
          className="rounded-[6px] px-2 py-0.5 text-[var(--color-muted,#6b7280)] hover:bg-[var(--color-muted-bg,#ede8e1)]"
        >
          Discard
        </button>
      </span>
    );
  }
  if (save.kind === "saving") {
    return (
      <span
        data-testid="mockup-review-saving"
        className="inline-flex items-center gap-1.5 text-[12px] text-[var(--color-muted,#6b7280)]"
      >
        <Loader2 size={13} className="animate-spin" /> Saving…
      </span>
    );
  }
  if (save.kind === "saved") {
    return (
      <span
        data-testid="mockup-review-saved"
        className="inline-flex items-center gap-1.5 rounded-[6px] bg-ok-tint px-2 py-0.5 text-[12px] font-semibold text-ok"
      >
        <Check size={13} /> Saved — Round {save.round}
      </span>
    );
  }
  if (save.kind === "error") {
    return (
      <span
        data-testid="mockup-review-error"
        className="truncate text-[12px] font-medium text-[var(--color-error,#dc2626)]"
        title={save.message}
      >
        Save failed
      </span>
    );
  }
  return null;
}
