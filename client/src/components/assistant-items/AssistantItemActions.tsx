/*
 * AssistantItemActions — Approve, Decline, Discuss: the one set of actions for
 * every item an assistant waits on (assistant-sessions WU 14D, AS-19,
 * decision 1). The same component in the Inbox row (`tone="dark"`, shown on
 * hover or focus with a mouse, FR-01.38), the Inbox details and the assistant
 * page's "Waiting for you" (`tone="light"`). On a phone or tablet the Inbox row
 * offers the same three behind its three-dot button and swipe.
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
 * While a decision runs every button of the item is disabled and says so; the
 * hold after a lost reply is described in `useItemDecision.ts`.
 * A verb Leadwright refuses for this kind is disabled with a sentence why
 * (`assistantItemModel.ts`).
 *
 * A watcher's item (WU 12): when its question was answered in the terminal there are no buttons at all (the row says
 * so); when Approve cannot send (the watcher is not in stage Acts, or the item is a notice) the note under the buttons
 * says that Approve only closes the entry and the answer goes in the terminal, and the Approve button points at it
 * with `aria-describedby`.
 */
import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, MessageSquare, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { AssistantItemView } from "../../lib/itemsApi";
import { buildTaskTerminalDeepLink } from "../../lib/taskDeepLink";
import { useDraft } from "../../lib/useDraft";
import { MENU_CONTENT } from "../triage/triageMenuStyles";
import { useConfirmItemAction } from "./useConfirmItemAction";
import { approveLabel, declineLabel, isOutputRecommendation, canApprove, canDecline, canDiscuss, hasActions, unavailableNote } from "./assistantItemModel";
import { DeclineDialog, DeclineReasonForm, useSeeDecline } from "./DeclineReason";
import { ItemDecisionNotes } from "./ItemDecisionNotes";
import { useItemDecision, type ItemDecision } from "./useItemDecision";

const LOOK = {
  dark: { primary: "inbox-row-btn is-primary", secondary: "inbox-row-btn" },
  light: { primary: "btn-primary", secondary: "ax-btn2" },
} as const;

/** Keeps a click or Enter/Space on an action from also opening the row's details. */
const stop = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();
/** Enter and Space must not reach the row; Escape still has to reach the details. */
const stopActivation = (e: { key: string; stopPropagation: () => void }) => {
  if (e.key === "Enter" || e.key === " ") e.stopPropagation();
};

/** Discuss: open the terminal of the session the item came from. It types nothing. */
export function useDiscuss(item: AssistantItemView): () => void {
  const navigate = useNavigate();
  return () => {
    if (item.sessionTaskId !== null) navigate(buildTaskTerminalDeepLink(item.sessionTaskId));
  };
}

interface Props {
  item: AssistantItemView;
  tone: "dark" | "light";
  testIdBase: string;
  /** The row's own decision state, so its menu and swipe report here too. */
  decision?: ItemDecision;
  /** `dialog`: a phone or tablet asks for the decline reason in a sheet or dialog. */
  declineAs?: "popover" | "dialog";
  /** The row shows the notes itself (always visible); Approve points at this one. */
  noteId?: string;
  /** A known/pending version check in the item details prevents a blind approval. */
  approvalBlocked?: boolean;
  /** Told while a decline form is open here: it shows the error, the row does not repeat it. */
  onDeclineOpenChange?: (open: boolean) => void;
}

export function AssistantItemActions({ decision, ...props }: Props) {
  return decision ? <ItemActions {...props} decision={decision} /> : <OwnDecision {...props} />;
}

/** Without a row's decision state the buttons keep their own. */
function OwnDecision(props: Omit<Props, "decision">) {
  return <ItemActions {...props} decision={useItemDecision(props.item)} />;
}

function ItemActions({ item, tone, testIdBase, decision: d, declineAs = "popover", noteId: externalNoteId, onDeclineOpenChange, approvalBlocked }: Props & { decision: ItemDecision }) {
  const look = LOOK[tone];
  const seeDecline = useSeeDecline(item);
  const discuss = useDiscuss(item);
  const [popoverOpen, setPopoverOpen] = useState(false);
  // The dialog form stays open across a rebuild (turning the device).
  const [dialogOpen, setDialogOpen] = useDraft(`decline-open:${testIdBase}`, false);
  const asDialog = declineAs === "dialog";
  const declineOpen = asDialog ? dialogOpen : popoverOpen;
  const setDeclineOpen = (open: boolean) => {
    if (open) {
      d.reset();
      seeDecline();
    }
    if (asDialog) setDialogOpen(open);
    else setPopoverOpen(open);
  };
  useEffect(() => {
    if (!declineOpen) return;
    onDeclineOpenChange?.(true);
    return () => onDeclineOpenChange?.(false);
  }, [declineOpen, onDeclineOpenChange]);
  const ownNoteId = useId();
  const noteId = externalNoteId ?? ownNoteId;
  const note = unavailableNote(item);
  const label = approveLabel(item);
  const rejection = item.kind === "assistant_rejection";
  const Icon = rejection ? X : Check;
  const action = useConfirmItemAction(item, d, `${testIdBase}-reject`);

  if (!hasActions(item)) return null; // the question was answered in the terminal: nothing to approve, decline or discuss

  if (item.dailyWakeBrake) return (
    <div className="ax-actions-wrap" data-testid={testIdBase} onClick={stop} onKeyDown={stopActivation}>
      <button type="button" className={look.secondary} disabled={d.pending || d.held} aria-describedby={noteId} onClick={() => d.decline("Dismissed daily wake notice", item.rev)}>{d.pending ? "Dismissing…" : "Dismiss"}</button>
      {externalNoteId === undefined && <ItemDecisionNotes item={item} decision={d} tone={tone} testIdBase={testIdBase} noteId={noteId} hideError={false} />}
    </div>
  );

  const declineButton = (
    <button
      type="button"
      className={look.secondary}
      disabled={d.pending || d.held || !canDecline(item)}
      aria-haspopup="dialog"
      onClick={asDialog ? () => setDeclineOpen(true) : undefined}
      data-testid={`${testIdBase}-decline`}
    >
      <X size={14} aria-hidden="true" />
      {d.pending && d.verb === "decline" ? (isOutputRecommendation(item) ? "Dismissing…" : "Declining…") : `${declineLabel(item)}…`}
    </button>
  );

  return (
    <div className="ax-actions-wrap" data-testid={testIdBase} onClick={stop} onKeyDown={stopActivation}>
      <div className="ax-acts" role="group" aria-label={`Decide: ${item.assistantName}`} aria-busy={d.pending || undefined}>
        <button
          type="button"
          className={rejection ? `${look.secondary} btn-outline--danger` : look.primary}
          disabled={d.pending || d.held || approvalBlocked || !canApprove(item)}
          aria-describedby={note !== null ? noteId : undefined}
          aria-label={label === "Approve" || rejection ? undefined : `Approve: ${label}`}
          onClick={action.act}
          data-testid={`${testIdBase}-approve`}
        >
          <Icon size={14} aria-hidden="true" />
          {d.pending && d.verb === "approve" ? (rejection ? "Rejecting…" : "Approving…") : label}
        </button>
        {asDialog ? (
          <>
            {declineButton}
            <DeclineDialog item={item} decision={d} testIdBase={testIdBase} open={declineOpen} onOpenChange={setDeclineOpen} />
          </>
        ) : (
          <Popover.Root open={declineOpen} onOpenChange={setDeclineOpen}>
            <Popover.Trigger asChild>{declineButton}</Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={6}
                collisionPadding={8}
                onClick={stop}
                className={`${MENU_CONTENT} z-[70] w-[min(26rem,92vw)] p-3`}
                data-testid={`${testIdBase}-decline-panel`}
              >
                <DeclineReasonForm
                  item={item}
                  decision={d}
                  testIdBase={testIdBase}
                  onDone={() => setPopoverOpen(false)}
                  cancel={(button) => <Popover.Close asChild>{button}</Popover.Close>}
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        <button type="button" className={look.secondary} disabled={d.pending || !canDiscuss(item)} onClick={discuss} data-testid={`${testIdBase}-discuss`}>
          <MessageSquare size={14} aria-hidden="true" />
          Discuss
        </button>
      </div>
      {action.dialog}
      {externalNoteId === undefined && <ItemDecisionNotes item={item} decision={d} tone={tone} testIdBase={testIdBase} noteId={noteId} hideError={declineOpen} />}
    </div>
  );
}
