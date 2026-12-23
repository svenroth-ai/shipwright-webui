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
  const open = userOpen || holdsSelection; // the group of the selected step is never hidden
  if (holdsSelection && !userOpen) setUserOpen(true); // and stays open when the detail closes, so the step can take the focus back
  const info = groupInfo(items, live);
  const toggle = (): void => {
    if (holdsSelection) store.clear();
    setUserOpen(!open);
  };
  return (
    <div className="chat-group" data-testid="chat-activity" data-live={info.running ? "" : undefined} data-failed={info.failed ? "" : undefined}>
      <button type="button" className="chat-act-line" aria-expanded={open} onClick={toggle}>
        <span className="chat-act-text" title={info.headline}>{info.headline}</span>
        <ChevronRight size={12} className="chat-chev" aria-hidden="true" />
      </button>
      {open && <ul className="chat-steps">{items.map((i) => <ChatStep key={i.id} item={i} />)}</ul>}
    </div>
  );
}
