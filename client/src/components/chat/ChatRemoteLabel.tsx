/*
 * ChatRemoteLabel - the small note "from another device" on a message, and on a request, that came from the Claude app
 * (FR-01.86, R-8): nobody approves a tool call without seeing where the instruction came from.
 */
export function ChatRemoteLabel() {
  return <div className="chat-remote-label" data-testid="chat-remote-label">from another device</div>;
}
