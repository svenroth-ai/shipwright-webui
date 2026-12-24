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
import { ChatText } from "./ChatText";
import { ChatWaiting } from "./ChatWaiting";
import type { FeedRow } from "./chatGroups";
import type { ImagePreviews } from "./chatImages";
import { UserText } from "./UserText";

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
    <div className="chat-row chat-row-user" data-testid="chat-user">
      <div className="chat-bubble" data-queued={item.queued || item.takenBack === "kept" ? "" : undefined}>
        {item.images && item.images.length > 0 && (
          <div className="chat-thumbs chat-thumbs-sent">
            {item.images.map((name) => {
              const url = previews.urlFor(name);
              return url ? <SentImage key={name} url={url} /> : <ImageMarker key={name} />;
            })}
          </div>
        )}
        {item.remote && <ChatRemoteLabel />}
        {item.text !== "" && <UserText id={textId} text={item.text} />}
        <ChatWaiting item={item} textId={textId} />
      </div>
    </div>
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
    case "text": return <div className="chat-row chat-row-text"><ChatText text={row.item.text} done={row.item.done} /></div>;
    case "notice": return <ChatFeedNotice item={row.item} />;
    case "activity": return <ChatActivity items={row.items} live={running} />;
    case "sent": return <ChatSentFiles item={row.item} previews={previews} />;
    case "question": return <div className="chat-row"><ChatQuestionCard item={row.item} ready={ready} onAnswer={onAnswer} /></div>;
    case "plan": return <div className="chat-row"><ChatPlanCard item={row.item} ready={ready} onDecide={onPlan} /></div>;
  }
}
