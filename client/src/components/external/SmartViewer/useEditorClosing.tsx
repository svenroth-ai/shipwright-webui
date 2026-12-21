/*
 * useEditorClosing — what happens to unsaved text when the editor dialog closes
 * or the page goes away. Closing on purpose discards the draft; the page going
 * away under the dialog does not (`keptDraft`, raw mode). On touch, closing asks
 * before it discards changed text: there the buttons sit right under the
 * formatting row and are easy to hit (FR-01.38). Rich mode: Cancel, X, Escape
 * and a tap outside ask on touch. Raw mode: Cancel and X ask at every width, while Escape and a tap
 * outside are ignored as long as the text is changed (with a mouse too).
 */
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { useInputMode } from "../../../hooks/useWidthClass";
import { ConfirmDialog } from "../../common/ConfirmDialog";
import { keepDraftCopy, useUnloadPrompt } from "./keptDraft";

interface Args {
  leadwright?: boolean;
  draftKey: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  raw: boolean;
  opened: boolean;
  busy: boolean;
  /** Raw mode holds text that is not in the file. */
  dirty: boolean;
  /** That text, for the copy that survives the page going away. */
  unsaved: string | null;
  /** Would closing now lose something the person typed? Both modes. */
  changed: () => boolean;
}

export function useEditorClosing({ draftKey, open, onOpenChange, raw, opened, busy, dirty, unsaved, changed, leadwright }: Args) {
  const touch = useInputMode() === "touch";
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (opened) keepDraftCopy(draftKey, dirty ? unsaved : null);
  }, [draftKey, opened, dirty, unsaved]);

  useUnloadPrompt(open && (dirty || (raw && busy)));

  const close = () => {
    setAsking(false);
    keepDraftCopy(draftKey, null);
    onOpenChange(false);
  };

  return {
    /** Raw mode: Escape and a tap outside leave unsaved text alone. */
    keepDraft: (e: Event) => {
      if (dirty) e.preventDefault();
    },
    requestClose: () => ((raw || touch) && changed() ? setAsking(true) : close()),
    discardDialog: (
      <ConfirmDialog leadwright={leadwright}
        open={asking}
        title="Discard your changes?"
        text="The text you changed is not saved."
        keepLabel="Keep editing"
        confirmLabel="Discard"
        confirmIcon={<Trash2 size={18} aria-hidden="true" />}
        onKeep={() => setAsking(false)}
        onConfirm={close}
        testId="md-editor-discard"
      />
    ),
  };
}
