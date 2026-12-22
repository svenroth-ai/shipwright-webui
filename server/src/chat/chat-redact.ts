/*
 * chat-redact.ts — the one redaction every text that may quote a Remote Control address passes
 * before it is shown (FR-01.86, R-5): the detail of a failed Remote Control request, a CLI line
 * that is not JSON, and the stderr tail at an exit.
 *
 * Covers an address with a scheme (`https://...`) and one without (`claude.ai/...`).
 */
const WITH_SCHEME = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const CLAUDE_AI = /(?<![A-Za-z0-9.-])(?:[a-z0-9-]+\.)*claude\.ai(?::\d+)?\/\S*/gi;

export function redactAddresses(text: string): string {
  return text.replace(WITH_SCHEME, "[address]").replace(CLAUDE_AI, "[address]");
}
