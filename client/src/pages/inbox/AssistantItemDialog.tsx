/*
 * AssistantItemDialog — the light detail sheet an assistant item's row opens
 * in the Inbox (assistant-sessions WU 14D, AS-19, mockup 01-inbox "the
 * proposal opened"). The same sheet look as `InboxDetailDialog`: title, the
 * purple pill and the assistant, the full reason, and the same three actions
 * as the row (`AssistantItemActions`, light tone). It writes nothing into a
 * session; Discuss only navigates. When the item is decided the list drops it
 * and the parent closes the sheet.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Link } from "react-router-dom";

import { AssistantItemActions } from "../../components/assistant-items/AssistantItemActions";
import { itemChip, itemSentence, itemTitle, showsReason } from "../../components/assistant-items/assistantItemModel";
import { ConsentLine } from "../../components/assistant-items/ConsentLine";
import { WatcherItemLines, watcherQuestionId } from "../../components/assistant-items/WatcherItemLines";
import type { AssistantItemView } from "../../lib/itemsApi";

export function AssistantItemDialog({ item, onClose }: { item: AssistantItemView; onClose: () => void }) {
  const key = item.itemId;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[4px]" />
        <Dialog.Content
          aria-describedby={watcherQuestionId(item, "sheet") ?? undefined}
          // No Dialog.Trigger (the row opens it): hand focus back to the row title.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            document.querySelector<HTMLElement>(`[data-testid="inbox-assistant-item-title-${CSS.escape(key)}"]`)?.focus();
          }}
          className="kbd-dialog fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[640px] max-w-[min(90vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[var(--radius-card)] bg-[var(--surface-form,#edeae7)] p-6 shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
          data-testid={`inbox-assistant-item-detail-${key}`}
        >
          <div className="mb-4 flex items-start justify-between gap-3 border-b border-[var(--surface-form-divider,#c3b8ae)] pb-4">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold leading-snug text-[var(--color-text)] [overflow-wrap:anywhere]">{itemTitle(item)}</Dialog.Title>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-[var(--body,#44403c)]">
                <span className="inbox-dchip is-assistant">{itemChip(item)}</span>
                <Link to={`/org/assistants/${encodeURIComponent(item.assistantId)}`} className="font-semibold underline">
                  {item.assistantName}
                </Link>
                <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--body,#44403c)] transition-colors hover:bg-[var(--surface-form-sunken-strong,#d9d3cc)] hover:text-[var(--ink,#1c1917)]"
                aria-label="Close"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <p className="m-0 text-sm text-[var(--color-text)] [overflow-wrap:anywhere]">
            <b>{item.assistantName}</b> {itemSentence(item)}
          </p>
          {item.messageText !== null && (
            <blockquote className="m-0 mt-3 whitespace-pre-wrap border-l-2 border-[var(--surface-form-divider,#c3b8ae)] pl-3 text-sm text-[var(--color-text)] [overflow-wrap:anywhere]" data-testid={`inbox-assistant-item-message-${key}`}>
              {item.messageText}
            </blockquote>
          )}
          <div className="mt-2 flex flex-col gap-1">
            <WatcherItemLines item={item} tone="light" testIdBase={`inbox-assistant-item-detail-${key}`} place="sheet" />
            <ConsentLine item={item} tone="light" testIdBase={`inbox-assistant-item-detail-${key}`} />
          </div>
          {showsReason(item) && item.watcher == null && (
            <p className="m-0 mt-2 whitespace-pre-wrap text-sm text-[var(--body,#44403c)] [overflow-wrap:anywhere]" data-testid={`inbox-assistant-item-reason-${key}`}>
              {item.reason}
            </p>
          )}
          <div className="mt-5">
            <AssistantItemActions item={item} tone="light" testIdBase={`inbox-assistant-item-detail-actions-${key}`} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
