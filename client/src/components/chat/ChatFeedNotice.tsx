/*
 * ChatFeedNotice - one quiet notice line of the conversation (FR-01.86). The server decides whether it carries an
 * address; the page checks https once more, shows the whole address as the link's text and marks a GitHub one.
 */
import { Github } from "lucide-react";

import { ChatLink } from "../external/chatMarkdown";
import type { ChatItem } from "../../types/chatWire";

function secureHost(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === "https:" ? url.hostname : null;
  } catch {
    return null;
  }
}

export function ChatFeedNotice({ item }: { item: Extract<ChatItem, { kind: "notice" }> }) {
  const host = item.href === undefined ? null : secureHost(item.href);
  return (
    <div className="chat-notice-line" data-level={item.level} data-testid="chat-feed-notice">
      {host === "github.com" && <span role="img" aria-label="GitHub" data-testid="chat-notice-github"><Github size={14} aria-hidden="true" /></span>}
      {item.text}
      {item.href !== undefined && <> {host === null ? item.href : <ChatLink href={item.href}>{item.href}</ChatLink>}</>}
    </div>
  );
}
