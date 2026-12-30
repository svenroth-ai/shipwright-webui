import { ChevronDown } from "lucide-react";
import type { ChatItem, ChatMeta } from "../../types/chatWire";

type Evidence = NonNullable<ChatMeta["toolAccess"]>;
const serviceStatus: Record<NonNullable<Evidence["services"]>[number]["status"], string> = {
  connected: "Connected",
  pending: "Connecting",
  failed: "Connection failed",
  "needs-auth": "Sign-in required",
  disabled: "Disabled",
  unknown: "Unknown",
};
const outcomes: Record<NonNullable<Evidence["last"]>["outcome"], string> = {
  requested: "Requested", denied: "Permission denied", succeeded: "Call succeeded", failed: "Call failed",
};

/** Only an explicit user message can offer its existing Artifact URL back to the operator. */
function recentArtifactLink(lastUser: ChatItem | undefined): string | undefined {
  if (lastUser?.kind!=="user") return;
  for (const candidate of lastUser.text.match(/https:\/\/[^\s<>"'\])]+/g) ?? []) {
    try {
      const url = new URL(candidate);
      if (["claude.ai","claude.com"].includes(url.hostname) && !url.port && !url.username && !url.password &&
        /^\/(?:public\/)?artifacts?\/[a-zA-Z0-9_-]+(?:\/|$)/.test(url.pathname)) return url.href;
    } catch { /* An arbitrary or malformed URL is not an Artifact target. */ }
  }
}

function isArtifactTool(name: string) { return name === "Artifact" || name.startsWith("mcp__claude-artifacts__"); }
function isDocsTool(name: string) { return name.startsWith("mcp__claude-docs__") || name.startsWith("mcp__claude_ai_Claude_Docs__"); }

export function ChatToolAccess({ ready, meta, items }: { ready: boolean; meta: ChatMeta | null; items: ChatItem[] }) {
  // The prior snapshot remains visible through reconnect elsewhere in the feed.
  // Tool evidence is only current while the socket and process confirm it.
  const evidence = ready && meta && meta.status!=="ended" && meta.status!=="starting" && meta.sessionId!==null ? meta.toolAccess : undefined;
  const last = evidence?.last;
  const failed = last?.outcome==="denied" || last?.outcome==="failed";
  let artifact: string | undefined;
  if (failed && last && (isArtifactTool(last.name) || isDocsTool(last.name))) {
    let observed = false;
    for (let index = items.length - 1; index >= 0; index--) {
      const item = items[index];
      if (item.kind === "user") {
        if (observed) artifact = recentArtifactLink(item);
        break;
      }
      if (item.kind === "tool" && item.name === last.name && item.status === "error" ||
          item.kind === "permission" && item.toolName === last.name && item.state === "denied") observed = true;
    }
  }
  return <div className="chat-tool-access" data-testid="chat-tool-access">
    {artifact && last && <div className="chat-tool-issue" role="status">
      <span className="chat-notice-text">{isDocsTool(last.name)
        ? "Claude Docs call failed. Artifact access is unverified."
        : "Artifact tool call failed. Check access in Claude."}</span>
      <a className="chat-notice-btn chat-tool-link" href={artifact} target="_blank" rel="noopener noreferrer">Open in Claude</a>
    </div>}
    <details>
      <summary className="chat-tool-summary">
        <span>Tools</span>
        <span className="chat-tool-summary-state">{!evidence ? "Not checked" : evidence.restricted ? "Discussion only" : failed ? "Access issue" : "Details"} <ChevronDown size={14} aria-hidden="true"/></span>
      </summary>
      <div className="chat-tool-details">
        {!evidence ? <p>This Claude session has not reported its tools yet.</p> :
          <>
            {evidence.restricted ? <p>This discussion does not use external or local tools.</p> : <p>Reported by this Claude session. Access to a particular item depends on your permission mode and account rights.</p>}
            {evidence.partial && <p>Discovery information is incomplete.</p>}
            {evidence.services?.length ? <section aria-label="Service connections">
              <h3>Service connections</h3>
              <p>Last reported by Claude.</p>
              <ul>{evidence.services.map(service=><li key={service.name}><span>{service.name}</span><span>{serviceStatus[service.status] ?? "Unknown"}</span></li>)}</ul>
              {evidence.services.some(service=>service.status==="needs-auth") && <p>Sign in through Claude Code on the host before trying an affected service again.</p>}
            </section> : <p>Service connection details have not been reported.</p>}
            <ReportedList title="Reported tools" values={evidence.tools}/>
            <ReportedList title="Reported skills" values={evidence.skills}/>
            <ReportedList title="Reported plugins" values={evidence.plugins}/>
            {last && <section aria-label="Last tool call"><h3>Last tool call</h3><p>{last.name} · {outcomes[last.outcome]}</p><p>Access can change between calls.</p></section>}
          </>}
      </div>
    </details>
  </div>;
}

function ReportedList({title,values}: {title:string;values?:string[]}) {
  if (!values?.length) return null;
  return <section aria-label={title}><h3>{title}</h3><ul>{values.map(value=><li key={value}>{value}</li>)}</ul></section>;
}
