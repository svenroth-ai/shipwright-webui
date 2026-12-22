/*
 * ChatLiveBlock — everything that runs NOW, in one block directly above the message field (FR-01.86, O-8).
 *
 * Row 1 is the status line (sign, step, time), row 2 the running agents and background tasks. The feed holds the past only.
 * One top border, no line between the rows, one font size, one left edge. The polite live region is mounted for the life of the
 * block (empty while idle) so the first step is announced; with nothing to show the block paints nothing.
 */
import type { ChatBackgroundTask, ChatItem } from "../../types/chatWire";
import { ChatRunning, runningEntries } from "./ChatRunning";
import { ChatStatusLine } from "./ChatStatusLine";

interface Props {
  items: ChatItem[];
  background: ChatBackgroundTask[] | undefined;
  /** The status row is shown (a turn or a compaction runs). */
  working: boolean;
  step: string;
  turnStartedAt: number | undefined;
  clockSkew: number | undefined;
}

export function ChatLiveBlock({ items, background, working, step, turnStartedAt, clockSkew }: Props) {
  const empty = !working && runningEntries(items, background).length === 0;
  return (
    <div className="chat-live" data-testid="chat-live" data-empty={empty ? "" : undefined}>
      <div role="status" data-testid="chat-status-live">
        {working && <ChatStatusLine step={step} startedAt={turnStartedAt} skew={clockSkew} />}
      </div>
      <ChatRunning items={items} background={background} />
    </div>
  );
}
