/*
 * ChatRows — one row of the conversation by its kind (FR-01.86). Shared by the feed and the older sections.
 */
import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";

import type { ChatItem } from "../../types/chatWire";
import { ChatActivity } from "./ChatActivity";
import { ChatFeedNotice } from "./ChatFeedNotice";
import { ChatImageViewer } from "./ChatImageViewer";
import { ChatPlanCard } from "./ChatPlanCard";
import { ChatQuestionCard } from "./ChatQuestionCard";
import { ChatRemoteLabel } from "./ChatRemoteLabel";
import { ChatSentFiles } from "./ChatSentFiles";
import { UserMessage, AssistantMessage } from "../common/ConversationSurface";
import { ChatWaiting } from "./ChatWaiting";
import type { FeedRow } from "./chatGroups";
import type { ImagePreviews } from "./chatImages";


type User = Extract<ChatItem, { kind: "user" }>;

const ImageMarker = ({ gone }: { gone?: boolean }) => (
  <span className="chat-image-marker" data-testid="chat-image-marker" data-gone={gone ? "" : undefined}><ImageIcon size={14} aria-hidden="true" />{gone ? "image no longer kept" : "image"}</span>
);

/** A sent image, which opens large; one that cannot be loaded (no longer kept, refused) turns into the marker once and is not asked for again (R-9, R-10). */
function SentImage({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <ImageMarker gone /> : <ChatImageViewer url={url} onError={() => setFailed(true)} />;
}

function UserBubble({ item, previews }: { item: User; previews: ImagePreviews }) {
  const textId = item.text === "" ? undefined : `chat-msg-text-${item.id}`;
  return (
    <UserMessage task text={item.text} id={textId} queued={item.queued || item.takenBack === "kept"} before={<>
        {item.images && item.images.length > 0 && (
          <div className="chat-thumbs chat-thumbs-sent">
            {item.images.map((name) => {
              const url = previews.urlFor(name);
              return url ? <SentImage key={name} url={url} /> : <ImageMarker key={name} />;
            })}
          </div>
        )}
        {item.remote && <ChatRemoteLabel />}
    </>} after={<ChatWaiting item={item} textId={textId} />} />
  );
}

interface RowProps {
  row: FeedRow;
  running: boolean;
  ready: boolean;
  previews: ImagePreviews;
  onAnswer: (id: string, answers: Record<string, string>) => void;
  onPlan: (id: string, decision: "approve" | "keep_planning") => void;
}

export function ChatRow({ row, running, ready, previews, onAnswer, onPlan }: RowProps) {
  switch (row.type) {
    case "user": return row.item.continued
      ? <div className="chat-notice-line" data-testid="chat-continued">Continued after a restart of the Command Center.</div> // the server's own message
      : <UserBubble item={row.item} previews={previews} />;
    case "text": return <AssistantMessage text={row.item.text} done={row.item.done} />;
    case "notice": return <ChatFeedNotice item={row.item} />;
    case "activity": return <ChatActivity items={row.items} live={running} />;
    case "sent": return <ChatSentFiles item={row.item} previews={previews} />;
    case "question": return <div className="chat-row"><ChatQuestionCard item={row.item} ready={ready} onAnswer={onAnswer} /></div>;
    case "plan": return <div className="chat-row"><ChatPlanCard item={row.item} ready={ready} onDecide={onPlan} /></div>;
  }
}
