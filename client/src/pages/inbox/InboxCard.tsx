/*
 * InboxCard — one Inbox entry: a compact Triage-style row plus the detail dialog
 * it opens (C7 split 2026-05-26; compact rows + dialog
 * iterate-2026-11-22-w2-inbox-triage-look). The kind-specific work (chip, one-line
 * title, full text, how to render it) is `inboxRowModel`; this component only
 * wires the row, its open state and the dialog. The dialog is a SIBLING of the
 * row, not a child: a portaled dialog bubbles React events up the React tree and
 * the row's click would reopen it.
 */
import { useMemo } from "react";

import { useDetailSelection } from "../../components/common/detailSelection";
import type { ExternalTask, InboxItem } from "../../lib/externalApi";
import { InboxDetailDialog } from "./InboxDetailDialog";
import { InboxRow } from "./InboxRow";
import { SwInboxRow } from "./SwInboxRow";
import { inboxRowModel } from "./inboxRowModel";
import { useAskDismiss } from "./useAskDismiss";

/** Stable React key / testid base for an inbox item, kind-aware. */
export function inboxItemKey(item: InboxItem): string {
  switch (item.kind) {
    case "ask_tool":
      return item.toolUseId;
    case "terminal_prompt":
      return `tp-${item.taskId}`;
    case "text_question":
      return item.questionId;
    case "phase_gate":
      return `pg-${item.taskId}`;
    case "sw_question":
      return item.taskId;
    case "lead_question":
      return `lq-${item.taskId}`;
    case "codex_watcher":
      return `cw-${item.taskId}`;
    case "codex_approval":
      return `ca-${item.taskId}`;
    case "codex_error":
      return `ce-${item.taskId}`;
    case "assistant_session":
      return `as-${item.taskId}`;
    default:
      // Exhaustiveness guard (FR-04.19 trap 3/4) — a kind added to `InboxItem`
      // without a case here is a TYPE error at this line, not a silent `undefined` key.
      return unhandledInboxItemKind(item);
  }
}

/** The DOM id of an entry's row title (its question): the target a watcher's proposal paired under it names in aria-describedby (WU 12 rework). */
export const inboxRowId = (sessionUuid: string, itemKey: string): string => `inbox-q-${sessionUuid}-${itemKey}`; // the session too: some keys name only the task

export function unhandledInboxItemKind(item: never): never {
  throw new Error(
    `inboxItemKey: unhandled inbox item kind: ${(item as InboxItem).kind}`,
  );
}

export function InboxCard({
  item,
  task,
  projectName,
}: {
  item: InboxItem;
  task: ExternalTask | undefined;
  projectName?: string;
}) {
  // Both throw on an unknown kind (never a silent wrong render).
  const itemKey = inboxItemKey(item);
  const { open, setOpen } = useDetailSelection(`s:${item.sessionUuid}:${itemKey}`);
  const model = useMemo(() => inboxRowModel(item), [item]);
  const askDismiss = useAskDismiss(item);

  const row = {
    itemKey,
    rowId: inboxRowId(item.sessionUuid, itemKey),
    sessionUuid: model.refId ?? item.sessionUuid,
    model,
    task,
    selected: open,
    onOpen: () => setOpen(true),
    askDismiss,
  };

  return (
    <>
      {item.kind === "sw_question" ? <SwInboxRow {...row} item={item} /> : <InboxRow {...row} />}
      {item.kind === "ask_tool" && (
        <span data-testid={`inbox-item-${item.toolUseId}`} style={{ display: "none" }} aria-hidden="true" />
      )}
      {open && (
        <InboxDetailDialog
          open={open}
          onOpenChange={setOpen}
          item={item}
          itemKey={itemKey}
          model={model}
          task={task}
          projectName={projectName}
          askDismiss={askDismiss}
        />
      )}
    </>
  );
}

// Re-exported for existing importers; the copy lives in the leaf module.
export { INBOX_TERMINAL_HONESTY, InboxTerminalHonesty } from "./InboxHonesty";
