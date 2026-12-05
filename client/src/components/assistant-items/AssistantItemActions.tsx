/*
 * AssistantItemActions — Approve, Decline, Discuss: the one set of actions for
 * every item an assistant waits on (assistant-sessions WU 14D, AS-19,
 * decision 1). The same component in the Inbox row (`tone="dark"`, the dark
 * glass), the Inbox detail sheet and the assistant page's "Waiting for you"
 * (`tone="light"`). Always visible; never shown on hover only.
 *
 *   Approve  `POST /api/org/items/:id/approve` -> `leadwright item approve`
 *   Decline  asks for a reason, then `POST /api/org/items/:id/decline`
 *   Discuss  navigates to the terminal of the session the item came from
 *            (`buildTaskTerminalDeepLink`); it opens, it never types.
 *
 * Nothing here writes into a session: no terminal socket, no pty frame, no
 * clipboard (guarded by `assistant-item-actions-no-writepath.test.ts`; the
 * Inbox's own fence `inbox-no-writepath.test.ts` stays as it is). The operator
 * secret never reaches the browser: the server passes it to the CLI.
 *
 * While a decision runs every button of the item is disabled and says so.
 * Afterwards (success or not) the list is read again. A lost reply (the
 * server's `outcomeUnknown`, a dropped connection, an unexplained 5xx:
 * `mayHaveRun`) may have decided the item anyway, so Approve and Decline
 * stay held, in every place the item is shown (the hold is kept per item, not
 * per button set), until a read of the list has SUCCEEDED after that reply;
 * while the re-read fails they stay held and "Check again" re-reads (never
 * re-sends). A decision Leadwright confirmed takes the item out of the cached
 * list at once, so a failed re-read cannot bring its buttons back.
 * A verb Leadwright refuses for this kind is disabled with a sentence why
 * (`assistantItemModel.ts`).
 *
 * A watcher's item (WU 12): when its question was answered in the terminal there are no buttons at all (the row says
 * so); when Approve cannot send (the watcher is not in stage Acts, or the item is a notice) the note under the buttons
 * says that Approve only closes the entry and the answer goes in the terminal, and the Approve button points at it
 * with `aria-describedby`.
 */
import { useCallback, useEffect, useId, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import { useIsMutating, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import * as Popover from "@radix-ui/react-popover";
import { Check, MessageSquare, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { assistantKeys } from "../../lib/assistantApi";
import { approveItem, declineItem, itemKeys, type AssistantItemView, type AssistantItemsView } from "../../lib/itemsApi";
import { buildTaskTerminalDeepLink } from "../../lib/taskDeepLink";
import { MENU_CONTENT } from "../triage/triageMenuStyles";
import { approveLabel, canApprove, canDecline, canDiscuss, decisionErrorText, hasActions, mayHaveRun, unavailableNote } from "./assistantItemModel";

/** Leadwright's reason limit (the route refuses longer ones with 400). */
const REASON_MAX = 2000;

const LOOK = {
  dark: {
    primary:
      "inline-flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-primary)] px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 pointer-coarse:min-h-[44px]",
    secondary: "inbox-row-btn",
    note: "text-[12px] text-white/75",
    error: "inbox-row-error",
  },
  light: {
    primary: "btn-primary",
    secondary: "ax-btn2",
    note: "text-[12px] text-[var(--muted)]",
    error: "text-[12px] text-[var(--err)]",
  },
} as const;

type Decision = { verb: "approve" } | { verb: "decline"; reason: string };

/** Per query client (the one that holds the item list): item id -> when a decision on it may have run unseen.
 *  Shared by every button set of that item. */
type Holds = { since: Map<string, number>; listeners: Set<() => void> };
const holdsByClient = new WeakMap<QueryClient, Holds>();
function holdsOf(qc: QueryClient): Holds {
  let h = holdsByClient.get(qc);
  if (h === undefined) {
    h = { since: new Map(), listeners: new Set() };
    holdsByClient.set(qc, h);
  }
  return h;
}
function setHeld(h: Holds, itemId: string, at: number | null): void {
  if (at === null) h.since.delete(itemId);
  else h.since.set(itemId, at);
  h.listeners.forEach((l) => l());
}

/** Keeps a click or Enter/Space on an action from also opening the row's sheet. */
const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();

export function AssistantItemActions({ item, tone, testIdBase }: { item: AssistantItemView; tone: "dark" | "light"; testIdBase: string }) {
  const look = LOOK[tone];
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const noteId = useId();
  // When a reply was lost: hold Approve and Decline until the list has been read successfully since then.
  const holds = holdsOf(qc);
  const heldAt = useSyncExternalStore(
    useCallback(
      (onChange: () => void) => {
        holds.listeners.add(onChange);
        return () => holds.listeners.delete(onChange);
      },
      [holds],
    ),
    () => holds.since.get(item.itemId) ?? null,
  );
  const listReadAt = useSyncExternalStore(
    useCallback((onChange: () => void) => qc.getQueryCache().subscribe(onChange), [qc]),
    () => qc.getQueryState(itemKeys.list)?.dataUpdatedAt ?? 0,
  );
  const held = heldAt !== null && listReadAt <= heldAt;
  // A successful read since the lost reply ends the hold for every button set of this item.
  useEffect(() => {
    if (heldAt !== null && listReadAt > heldAt) setHeld(holds, item.itemId, null);
  }, [holds, heldAt, listReadAt, item.itemId]);

  // One key per item: the Inbox row, its sheet and the assistant page disable together while any of them decides.
  const mutationKey = ["item-decision", item.itemId] as const;
  const decidingElsewhere = useIsMutating({ mutationKey }) > 0;
  const decide = useMutation({
    mutationKey,
    mutationFn: (d: Decision) => (d.verb === "approve" ? approveItem(item.itemId, item.rev) : declineItem(item.itemId, item.rev, d.reason)),
    onMutate: () => setHeld(holds, item.itemId, null),
    onSuccess: () => {
      setDeclineOpen(false);
      setReason("");
      // Decided: drop it from the cached list now (the re-read below confirms it; a failed re-read cannot revive it).
      // `updatedAt` keeps the last READ time: a local edit must not end another item's hold (only a real read does).
      const readAt = qc.getQueryState(itemKeys.list)?.dataUpdatedAt;
      qc.setQueryData<AssistantItemsView>(
        itemKeys.list,
        (old) => (old === undefined ? old : { ...old, items: old.items.filter((i) => i.itemId !== item.itemId) }),
        { updatedAt: readAt },
      );
    },
    onError: (err) => {
      if (mayHaveRun(err)) setHeld(holds, item.itemId, Date.now());
    },
    // Read the list (and the assistant's page: an approved output moves to "What it finished") again before the
    // buttons come back, also after a failure: a lost reply may have decided the item anyway.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: itemKeys.list }),
        qc.invalidateQueries({ queryKey: assistantKeys.page(item.assistantId) }),
        // An approved held message is delivered: its state on both assistants' pages changes (WU 7).
        qc.invalidateQueries({ queryKey: itemKeys.allMessages }),
      ]),
  });
  const pending = decide.isPending || decidingElsewhere;
  const verb = decide.variables?.verb;
  const note = unavailableNote(item);
  const label = approveLabel(item);
  const trimmed = reason.trim();

  if (!hasActions(item)) return null; // the question was answered in the terminal: nothing to approve, decline or discuss

  return (
    <div className="ax-actions-wrap" data-testid={testIdBase} onClick={stop} onKeyDown={stop}>
      <div className="ax-acts" role="group" aria-label={`Decide: ${item.assistantName}`} aria-busy={pending || undefined}>
        <button
          type="button"
          className={look.primary}
          disabled={pending || held || !canApprove(item)}
          aria-describedby={note !== null ? noteId : undefined}
          aria-label={label === "Approve" ? undefined : `Approve: ${label}`}
          onClick={() => decide.mutate({ verb: "approve" })}
          data-testid={`${testIdBase}-approve`}
        >
          <Check size={14} aria-hidden="true" />
          {pending && verb === "approve" ? "Approving…" : label}
        </button>
        <Popover.Root
          open={declineOpen}
          onOpenChange={(open) => {
            if (open) decide.reset();
            setDeclineOpen(open);
          }}
        >
          <Popover.Trigger asChild>
            <button type="button" className={look.secondary} disabled={pending || held || !canDecline(item)} aria-haspopup="dialog" data-testid={`${testIdBase}-decline`}>
              <X size={14} aria-hidden="true" />
              {pending && verb === "decline" ? "Declining…" : "Decline…"}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="start"
              sideOffset={6}
              collisionPadding={8}
              onClick={stop}
              className={`${MENU_CONTENT} z-[70] w-[min(26rem,92vw)] p-3`}
              data-testid={`${testIdBase}-decline-panel`}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (trimmed !== "" && !pending) decide.mutate({ verb: "decline", reason: trimmed });
                }}
              >
                <label htmlFor={reasonId} className="mb-1 block text-[13px] font-semibold text-[var(--color-text)]">
                  Why do you decline? {item.assistantName} reads this.
                </label>
                <textarea
                  id={reasonId}
                  value={reason}
                  maxLength={REASON_MAX}
                  rows={3}
                  required
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[13px] text-[var(--color-text)]"
                  data-testid={`${testIdBase}-decline-reason`}
                />
                {decide.isError && verb === "decline" && (
                  <p role="alert" className="m-0 mt-1 text-[12px] text-[var(--err)]" data-testid={`${testIdBase}-decline-error`}>
                    {decisionErrorText(decide.error)}
                  </p>
                )}
                <div className="mt-2 flex justify-end gap-2">
                  <Popover.Close asChild>
                    <button type="button" className="ax-btn2">
                      Cancel
                    </button>
                  </Popover.Close>
                  <button type="submit" className="ax-btn2 ax-btn2-strong" disabled={pending || held || trimmed === ""} data-testid={`${testIdBase}-decline-submit`}>
                    {pending ? "Declining…" : "Decline"}
                  </button>
                </div>
              </form>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <button
          type="button"
          className={look.secondary}
          disabled={pending || !canDiscuss(item)}
          onClick={() => {
            if (item.sessionTaskId !== null) navigate(buildTaskTerminalDeepLink(item.sessionTaskId));
          }}
          data-testid={`${testIdBase}-discuss`}
        >
          <MessageSquare size={14} aria-hidden="true" />
          Discuss
        </button>
      </div>
      {note !== null && (
        <p id={noteId} className={`m-0 mt-1 ${look.note}`} data-testid={`${testIdBase}-note`}>
          {note}
        </p>
      )}
      {decide.isError && !declineOpen && (
        <p role="alert" className={`m-0 mt-1 ${look.error}`} data-testid={`${testIdBase}-error`}>
          {decisionErrorText(decide.error)}
        </p>
      )}
      {held && !pending && (
        <p className={`m-0 mt-1 ${look.note}`} data-testid={`${testIdBase}-held`}>
          Checking whether it was decided before you can try again.{" "}
          <button type="button" className="underline" onClick={() => void qc.invalidateQueries({ queryKey: itemKeys.list })} data-testid={`${testIdBase}-recheck`}>
            Check again
          </button>
        </p>
      )}
    </div>
  );
}
