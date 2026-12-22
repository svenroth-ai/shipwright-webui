/*
 * UserText - the user's own message as plain text with its http(s) addresses as links (FR-01.86, E-5, R-11).
 * Built from React elements only: no HTML parsing, no dangerouslySetInnerHTML. A link opens in a new tab.
 */
import { splitLinks } from "./splitLinks";

export function UserText({ text }: { text: string }) {
  return (
    <div className="chat-user-text">
      {splitLinks(text).map((p, i) =>
        p.kind === "link"
          ? <a key={i} className="chat-user-link" data-testid="chat-user-link" href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>
          : p.text,
      )}
    </div>
  );
}
