/*
 * ChatSentFiles - the pictures of a conversation that are not the user's own (FR-01.86): what Claude sent with its
 * file-send step (a row of its own in the feed) and what a step's result carried (in the step's detail). A thumbnail
 * opens large; it is only asked for when it comes near the view. No motion: it is there or not.
 */
import { File as FileIcon } from "lucide-react";
import { createContext, useContext, useState } from "react";

import type { ChatItem } from "../../types/chatWire";
import { ChatImageViewer } from "./ChatImageViewer";
import { pictureUrl, type ImagePreviews } from "./chatImages";

export const MAX_SENT_THUMBS = 8;

type ToolItem = Extract<ChatItem, { kind: "tool" }>;

/** Is the chat connected? The feed provides it (also to the older sections and a step's detail). */
export const ChatReadyContext = createContext(true);

/** The addresses whose picture could not be loaded: not asked for again, until the chat is ready again after a reconnect. */
function useFailed() {
  const ready = useContext(ChatReadyContext);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [seen, setSeen] = useState(ready);
  if (seen !== ready) {
    setSeen(ready);
    if (ready) setFailed(new Set()); // it may have failed while the server restarted
  }
  return { failed, fail: (url: string) => setFailed((before) => new Set(before).add(url)) };
}

/** Pictures first (at most 8 and "+N"), Claude's caption under them in the text colour, then a line for each file without a picture. */
export function ChatSentFiles({ item, previews }: { item: ToolItem; previews: ImagePreviews }) {
  const { failed, fail } = useFailed();
  const files = (item.sent ?? []).map((f, index) => {
    const url = f.file === undefined ? undefined : previews.pictureUrl(f.file);
    return { index, name: f.name, url: url !== undefined && !failed.has(url) ? url : undefined };
  });
  const pictures = files.filter((f) => f.url !== undefined);
  const more = pictures.length - MAX_SENT_THUMBS;
  return (
    <div className="chat-row chat-sent" data-testid="chat-sent">
      {pictures.length > 0 && (
        <div className="chat-thumbs">
          {pictures.slice(0, MAX_SENT_THUMBS).map((f) => <ChatImageViewer key={f.index} url={f.url!} label={f.name} openLabel={`Open image ${f.name}`} lazy onError={() => fail(f.url!)} />)}
        </div>
      )}
      {more > 0 && <p className="chat-sent-line" data-testid="chat-sent-more">+{more}</p>}
      {item.caption !== undefined && <p className="chat-sent-line chat-sent-caption" data-testid="chat-sent-caption">{item.caption}</p>}
      {files.filter((f) => f.url === undefined).map((f) => (
        <p key={f.index} className="chat-sent-line" data-testid="chat-sent-name"><FileIcon size={14} aria-hidden="true" />{f.name}</p>
      ))}
    </div>
  );
}

/** The pictures a step's result carried, under a label of their own; one that is not (or no longer) held says that a picture was here. */
export function ResultPictures({ pictures, taskId }: { pictures: (string | null)[]; taskId: string | undefined }) {
  const { failed, fail } = useFailed();
  return (
    <>
    <p className="chat-detail-label" data-testid="chat-result-pictures-label">{pictures.length === 1 ? "Picture" : "Pictures"}</p>
    <div className="chat-thumbs chat-result-pictures" data-testid="chat-result-pictures">
      {pictures.map((file, index) => {
        const url = file === null ? undefined : pictureUrl(taskId, file);
        return url !== undefined && !failed.has(url)
          ? <ChatImageViewer key={index} url={url} label={`Returned picture ${index + 1}`} openLabel={`Returned picture ${index + 1}`} lazy onError={() => fail(url)} />
          : <p key={index} className="chat-detail-note" data-testid="chat-picture-gone">A picture was here.</p>;
      })}
    </div>
    </>
  );
}
