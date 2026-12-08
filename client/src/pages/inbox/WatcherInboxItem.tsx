/*
 * WatcherInboxItem — a watcher's proposed answer in a project group of the Inbox (assistant-sessions WU 12 rework,
 * mockup 01-inbox `ax-pair`): the shared assistant row in its `pair` form right under the row of the question it answers,
 * or in its `plain` form when that row is not in the Inbox (`watcherPlacement.ts`). The title opens the details,
 * which the PAGE renders (keyed by item id), so a proposal that moves between pair and plain keeps its sheet open.
 * Nothing here writes into a session: Approve and Decline go to Leadwright, Discuss only navigates.
 */
import { useDetailHost } from "../../components/common/detailSelection";
import { AssistantItemRow } from "./AssistantItems";
import type { PlacedWatcher } from "./types";

export function WatcherInboxItem({ placed, onOpen }: { placed: PlacedWatcher; onOpen: (itemId: string) => void }) {
  const { item, pairedWith } = placed;
  const selected = useDetailHost()?.selected === `a:${item.itemId}`;
  return <AssistantItemRow item={item} selected={selected} onOpen={() => onOpen(item.itemId)} placement={pairedWith === null ? { kind: "plain" } : { kind: "pair", describedBy: pairedWith.rowId }} />;
}
