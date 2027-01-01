/*
 * ChatPermissionCard — the one pending permission request, directly above the message field
 * (FR-01.86, AC-3). What is asked is wrapped and scrolls inside the card; Deny and Allow, and
 * "allow and accept edits for this session" when the engine offers a suggestion. A Codex card names Codex, and
 * shows what else "Allow" covers (network, folder, environment, write root) in its own lines above the command or
 * the files, so a long command cannot push them out of sight. Codex's reason stands below what is asked.
 */
import type { ChatItem } from "../../types/chatWire";
import { ChatRemoteLabel } from "./ChatRemoteLabel";
import { toolLine } from "./chatToolSummary";

type Permission = Extract<ChatItem, { kind: "permission" }>;

/** What Codex grants "for this session", by the kind of its request. */
const CODEX_REMEMBER: Record<string, string> = {
  command: "Allow this command for this session",
  host: "Allow this host for this session",
  files: "Allow these files for this session",
  folder: "Allow writing under this folder for this session",
};

function codexRemember(item: Permission): string {
  const first = item.suggestions?.[0] as { scope?: string } | undefined;
  return CODEX_REMEMBER[first?.scope ?? ""] ?? "Allow for this session";
}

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
  const keys = item.client === "codex" ? ["command", "file_path"] : ["file_path", "command", "url", "pattern", "description"];
  for (const key of keys) {
    const v = input[key];
    if (typeof v === "string" && v !== "") parts.push(v);
  }
  if (typeof input.content === "string") parts.push(input.content);
  if (typeof input.new_string === "string") parts.push(input.new_string);
  return parts.length > 0 ? parts.join("\n") : JSON.stringify(input, null, 2);
}

/** The title names the client. Codex names no command or file there: both can be long, or several. */
function title(item: Permission): string {
  const short = item.client === "codex" ? ({ Bash: "run a command", Edit: "edit files", Delete: "delete files", Rename: "rename files" } as Record<string, string>)[item.toolName] : undefined;
  return `${item.client === "codex" ? "Codex" : "Claude"} wants to: ${short ?? toolLine({ name: item.toolName, input: item.input, status: "running" })}`;
}

export function ChatPermissionCard({ item, ready, onDecide }: Props) {
  const offersRemember = Array.isArray(item.suggestions) && item.suggestions.length > 0;
  const covers = item.client === "codex" && typeof item.input.description === "string" ? item.input.description : null;
  const codex = item.client === "codex";
  const asked = (
    <>
      {item.remote && <ChatRemoteLabel />}
      {item.description && !codex && <p className="chat-card-desc">{item.description}</p>}
      {covers && <p className="chat-card-desc chat-card-covers" data-testid="chat-permission-covers">{covers}</p>}
      <pre className="chat-card-preview" data-testid="chat-permission-preview" tabIndex={0}>{permissionPreview(item)}</pre>
      {/* Codex's own words come after what is asked: they may not name it at all. */}
      {item.description && codex && <p className="chat-card-desc">{item.description}</p>}
    </>
  );
  return (
    <div className={`chat-card chat-permission${codex ? " chat-permission-codex" : ""}`} role="group" aria-label="Permission request" data-testid="chat-permission-card">
      <div className="chat-card-head">
        <span className="chat-card-title">{title(item)}</span>
      </div>
      {/* On a Codex card only this part scrolls: every choice stays in sight. */}
      {codex ? <div className="chat-permission-body">{asked}</div> : asked}
      <div className="chat-actions">
        <button type="button" className="chat-btn chat-btn-deny" disabled={!ready} onClick={() => onDecide(item.id, "deny", false)} data-testid="chat-permission-deny">Deny</button>
        <button type="button" className="chat-btn chat-btn-primary" disabled={!ready} onClick={() => onDecide(item.id, "allow", false)} data-testid="chat-permission-allow">Allow</button>
        {offersRemember && (
          <button type="button" className="chat-btn chat-btn-quiet" disabled={!ready} onClick={() => onDecide(item.id, "allow", true)} data-testid="chat-permission-remember">
            {codex ? codexRemember(item) : "Allow and accept edits for this session"}
          </button>
        )}
      </div>
    </div>
  );
}
