/** Decorative activity indicator; the surrounding status provides the accessible text. */
export function ChatLoadingDots() {
  return <span className="chat-loading-dots" aria-hidden="true" data-testid="chat-status-sign"><span /><span /><span /></span>;
}

export function CenteredChatLoading({ text }: { text: string }) {
  return <div className="chat-loading-center" role="status"><ChatLoadingDots /><span>{text}</span></div>;
}
