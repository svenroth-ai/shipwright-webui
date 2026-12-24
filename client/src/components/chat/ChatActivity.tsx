/*
 * ChatActivity — everything Claude did between two replies as ONE muted line (FR-01.86, AC-2, AC-3).
 * The line names the current step while it runs and summarises when done; activating it opens the
 * steps. A failed step is marked in the error colour. Decided requests are steps too: the outcome
 * of a permission is a muted line, not a card. No dot leads a line: a running group names itself in ink
 * (pulsing where motion is allowed), a failed one in the error colour.
 */
import { useState } from "react";
import { ChevronRight } from "lucide-react";

import type { ChatItem } from "../../types/chatWire";
import { useActiveChatPlace } from "../external/chatSlot";
import { useStepStore, useStepValue } from "../external/stepDetailSlot";
import { ChatStep } from "./ChatStep";
import { decisionLine, groupInfo } from "./chatToolSummary";

export { decisionLine };

interface Props {
  items: ChatItem[];
  /** The turn is running and this is the last group: a running step may name itself. */
  live: boolean;
}

export function ChatActivity({ items, live }: Props) {
  const [userOpen, setUserOpen] = useState(false);
  const store = useStepStore();
  const holdsSelection = useStepValue(store, (s) => s.selected !== null && items.some((i) => i.id === s.selected));
  const place = useActiveChatPlace();
  const beside = useStepValue(store, (s) => s.available[place] === true);
  const selected = useStepValue(store, (s) => s.selected);
  // In place (no panel beside the chat) the group of the selected step opens and stays open, so the step can take
  // the focus back. Beside a panel the detail is shown there and the conversation stays as it is.
  const open = userOpen || (holdsSelection && !beside);
  if (holdsSelection && !beside && !userOpen) setUserOpen(true);
  // A closed group still mounts its selected step, unseen: the step carries its own detail into the panel.
  const shownItems = open ? items : holdsSelection ? items.filter((i) => i.id === selected) : [];
  const info = groupInfo(items, live);
  const toggle = (): void => {
    if (open && holdsSelection) store.clear();
    setUserOpen(!open);
  };
  return (
    <div className="chat-group" data-testid="chat-activity" data-live={info.running ? "" : undefined} data-failed={info.failed ? "" : undefined}>
      <button type="button" className="chat-act-line" aria-expanded={open} onClick={toggle}>
        <span className="chat-act-text" title={info.headline}>{info.headline}</span>
        <ChevronRight size={12} className="chat-chev" aria-hidden="true" />
      </button>
      {shownItems.length > 0 && <ul className="chat-steps" hidden={!open}>{shownItems.map((i) => <ChatStep key={i.id} item={i} />)}</ul>}
    </div>
  );
}
