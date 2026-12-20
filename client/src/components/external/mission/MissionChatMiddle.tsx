/*
 * MissionChatMiddle - the middle column of the Mission tab for a task shown as a chat (FR-01.86, R-5, R-8, R-11).
 *
 * Mounted by MissionBody only for view "chat" on a non-phone layout. `missionMiddle` decides: the
 * chat card (an empty positioned box registered as the "mission" place; the chat itself is moved
 * in by chatSlot.tsx, never rendered here) or `fallback` (today's feed or design-gate card).
 * The card is `.ft-card.ft-term` - NOT `.mc-op`, whose dark token set would put light text on the
 * chat's light dock (R-8).
 */
import type { ReactNode } from "react";

import { useSharedChatAppearance } from "../../../hooks/useChatAppearance";
import { useDesignGateLoading } from "../../../hooks/useDesignGateLoading";
import type { ExternalTask } from "../../../lib/externalApi";
import type { TaskView } from "../../../lib/taskViewMode";
import { useChatSlotPlace } from "../chatSlot";
import { missionMiddle } from "./missionMiddle";

function ChatMissionPlace({ shown }: { shown: boolean }) {
  const ref = useChatSlotPlace("mission", shown);
  const appearance = useSharedChatAppearance(); // the page's one resolution: this card and the chat in it always agree (FR-01.86, E-3)
  return (
    <section className="ft-card ft-term mc-chat-place" data-testid="mission-chat-place" data-chat-appearance={appearance}>
      <div ref={ref} className="relative min-h-0 flex-1" data-testid="mission-chat-box" />
    </section>
  );
}

interface Props {
  task: ExternalTask;
  view: TaskView;
  isDesignGate: boolean;
  /** Same rule as the feed's visibility: this middle is on screen, not only mounted. */
  shown: boolean;
  fallback: ReactNode;
}

export function MissionChatMiddle({ task, view, isDesignGate, shown, fallback }: Props) {
  const gateLoading = useDesignGateLoading(task);
  return missionMiddle({ view, isDesignGate, gateLoading, phone: false }) === "chat" ? <ChatMissionPlace shown={shown} /> : <>{fallback}</>;
}
