import { decisionKeyOf } from "./proposed-decision-key.js";
import { daemonTail, EVIDENCE_BULLET_RE, fencedParts, firstBullet, parseEvidence, stripInvisible } from "./proposed-grammar.js";

// Keep the typed Leadwright proposal shape in sync with the client display.
const KEY = /^plugin-review\.[0-9a-f]{24}$/;
const LOOKALIKE = /^\s*plugin\s+review\s+only\b/i;
const PREFIX = "Plugin review only (no policy change): ";

export function pluginReviewKind(block: string): "review" | "invalid" | null {
  const key = decisionKeyOf(block);
  const lines = block.split("\n");
  const parts = fencedParts(lines);
  const line = parts ? stripInvisible(parts.proposed.join("\n")).trim() : "";
  if (!key?.toLowerCase().startsWith("plugin-review.") && !LOOKALIKE.test(line)) return null;
  const { source, quote } = parseEvidence(firstBullet(daemonTail(lines), EVIDENCE_BULLET_RE) || null);
  return key !== null && KEY.test(key) && line.startsWith(PREFIX) && line.length > PREFIX.length && source.kind === "known" && quote !== null
    ? "review" : "invalid";
}
