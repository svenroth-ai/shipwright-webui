import type { ReactNode, Ref } from "react";
import { UserText } from "./UserText";
import { ChatText } from "./ChatText";

/** Shared chat layout. Transport, row lifetime and scroll policy belong to each conversation. */
export function ConversationSurface({ appearance, testId, status, children }: {
  appearance:string; testId:string; status?:string; children:ReactNode;
}) {
  return <div className="chat-pane" data-chat-appearance={appearance} data-testid={testId} data-status={status}>{children}</div>;
}

export function ConversationFeed({ scroller, children, live, task }: {
  scroller:Ref<HTMLDivElement>; children:ReactNode; live?:ReactNode; task?:boolean;
}) {
  return <div className="chat-feed-wrap">
    <div ref={scroller} className="chat-feed [&>*]:shrink-0" data-testid={task ? "chat-feed" : "creator-feed"} tabIndex={0} aria-label="Conversation">
      <div className="chat-column" data-testid={task ? "chat-column" : undefined}>{children}</div>
    </div>
    {live}
  </div>;
}

export function ConversationDock({ children, task }: { children:ReactNode; task?:boolean }) {
  return <div className="chat-dock" data-testid={task ? "chat-dock" : undefined}>{children}</div>;
}

export function UserMessage({ text, id, queued, before, after, latest, task }: {
  text:string; id?:string; queued?:boolean; before?:ReactNode; after?:ReactNode; latest?:boolean; task?:boolean;
}) {
  return <div className="chat-row chat-row-user" data-testid={task ? "chat-user" : undefined} data-latest={latest ? "" : undefined}>
    <div className="chat-bubble" data-queued={queued ? "" : undefined}>
      {before}
      {text && <UserText id={id} text={text} />}
      {after}
    </div>
  </div>;
}

export function AssistantMessage({ text, done = true, plain }: { text:string; done?:boolean; plain?:boolean }) {
  return <div className="chat-row chat-row-text">
    {plain ? <p className="chat-text whitespace-pre-wrap">{text}</p> : <ChatText text={text} done={done} />}
  </div>;
}
