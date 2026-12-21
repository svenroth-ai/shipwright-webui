import { useState } from "react";
import type { AssistantItemView } from "../../lib/itemsApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import type { ItemDecision } from "./useItemDecision";

export function useConfirmItemAction(item: AssistantItemView, decision: ItemDecision, testId: string) {
  const [rev, setRev] = useState<number | null>(null);
  const changed = rev !== null && rev !== item.rev;
  const act = () => {
    if (item.kind === "assistant_rejection") setRev(item.rev);
    else decision.approve(item.rev);
  };
  const close = () => setRev(null);
  const dialog = rev === null ? null : (
    <div onClick={(event) => event.stopPropagation()}>
      <ConfirmDialog leadwright open title="Reject this output?" testId={testId}
        text={changed ? "This recommendation changed. Close this message and review the current recommendation." : `This rejects ${item.outputName ?? "the output"}. It will no longer be open for approval.`}
        keepLabel={changed ? "Close" : "Cancel"} confirmLabel={changed ? "Close and review" : "Reject output"}
        onKeep={close}
        onConfirm={() => {
          close();
          if (!changed && !decision.pending && !decision.held) decision.approve(rev);
        }} />
    </div>
  );
  return { act, dialog };
}
