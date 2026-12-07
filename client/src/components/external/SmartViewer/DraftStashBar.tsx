/*
 * DraftStashBar — the operator's own draft while the file changed underneath
 * (FR-01.81): copy it, or put it back after loading the current file. The
 * draft is held in the dialog's state, so it does not depend on the clipboard.
 */
import { useState } from "react";

import { copyText } from "../../../lib/clipboard";

const btn = "rounded-[6px] border border-[var(--color-border,#e0dbd4)] px-2 py-1 text-[12px] font-medium";

interface Props {
  draft: string;
  /** Absent while the conflict is still shown (the draft is then still in the editor). */
  onPutBack?: () => void;
}

export function DraftStashBar({ draft, onPutBack }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = () => {
    copyText(draft).then(
      () => setCopied("Copied."),
      () => setCopied("Copying failed; select the text and copy it by hand."),
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border,#e0dbd4)] px-4 py-2 text-[12px]" data-testid="md-editor-draft-bar">
      <span>{onPutBack ? "The current file is shown. Your unsaved draft is kept; putting it back replaces anything changed in the file since you wrote it, so check the diff." : "Your draft is not saved."}</span>
      <button type="button" className={btn} onClick={copy} data-testid="md-editor-draft-copy">
        Copy my draft
      </button>
      {onPutBack && (
        <button type="button" className={btn} onClick={onPutBack} data-testid="md-editor-draft-restore">
          Put my draft back
        </button>
      )}
      {copied && <span role="status">{copied}</span>}
    </div>
  );
}
