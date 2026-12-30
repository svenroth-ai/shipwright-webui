/*
 * ChatPermissionCard — the one pending permission request, directly above the message field
 * (FR-01.86, AC-3). What is asked is wrapped and scrolls inside the card; Deny and Allow, and
 * "allow and accept edits for this session" when the engine offers a suggestion.
 */
import type { ChatItem } from "../../types/chatWire";
import { ChatRemoteLabel } from "./ChatRemoteLabel";
import { toolLine } from "./chatToolSummary";

type Permission = Extract<ChatItem, { kind: "permission" }>;

interface Props {
  item: Permission;
  /** The snapshot of the current socket was applied (E-5). */
  ready: boolean;
  onDecide: (id: string, decision: "allow" | "deny", remember: boolean) => void;
}

/** What is being asked, in the words the user would use. */
export function permissionPreview(item: Permission): string {
  const input = item.input;
  if (item.toolName==="Artifact" || item.toolName==="WebFetch") return JSON.stringify(input,null,2);
  const parts: string[] = [];
  for (const key of ["file_path", "command", "url", "pattern", "description"]) {
    const v = input[key];
    if (typeof v === "string" && v !== "") parts.push(v);
  }
  if (typeof input.content === "string") parts.push(input.content);
  if (typeof input.new_string === "string") parts.push(input.new_string);
  return parts.length > 0 ? parts.join("\n") : JSON.stringify(input, null, 2);
}

export function ChatPermissionCard({ item, ready, onDecide }: Props) {
  const offersRemember = Array.isArray(item.suggestions) && item.suggestions.length > 0;
  return (
    <div className="chat-card chat-permission" role="group" aria-label="Permission request" data-testid="chat-permission-card">
      <div className="chat-card-head">
        <span className="chat-card-title">Claude wants to: {toolLine({ name: item.toolName, input: item.input, status: "running" })}</span>
      </div>
      {item.remote && <ChatRemoteLabel />}
      {item.description && <p className="chat-card-desc">{item.description}</p>}
      <pre className="chat-card-preview" data-testid="chat-permission-preview" tabIndex={0}>{permissionPreview(item)}</pre>
      <div className="chat-actions">
        <button type="button" className="chat-btn chat-btn-deny" disabled={!ready} onClick={() => onDecide(item.id, "deny", false)} data-testid="chat-permission-deny">Deny</button>
        <button type="button" className="chat-btn chat-btn-primary" disabled={!ready} onClick={() => onDecide(item.id, "allow", false)} data-testid="chat-permission-allow">Allow</button>
        {offersRemember && (
          <button type="button" className="chat-btn chat-btn-quiet" disabled={!ready} onClick={() => onDecide(item.id, "allow", true)} data-testid="chat-permission-remember">
            Allow and accept edits for this session
          </button>
        )}
      </div>
    </div>
  );
}
