/*
 * chat-models.ts — which model each alias of the model menu is right now (FR-01.86).
 *
 * Pure. The answer to the `initialize` request lists `models`: for every alias (`opus`, `sonnet`, ...) the full
 * id it resolves to. ONLY those two strings are read, strictly checked and clipped; the menu names family and
 * version from them, the way the pill does, so no list of versions lives in the code.
 */
import type { ChatModelChoice } from "./chat-types.js";

const MAX_CHOICES = 12;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,79}$/;

export function readModels(response: unknown): ChatModelChoice[] | null {
  const raw = typeof response === "object" && response !== null ? (response as Record<string, unknown>).models : undefined;
  if (!Array.isArray(raw)) return null;
  const out: ChatModelChoice[] = [];
  for (const m of raw.slice(0, 100)) {
    if (typeof m !== "object" || m === null) continue;
    const { value, resolvedModel } = m as Record<string, unknown>;
    if (typeof value === "string" && typeof resolvedModel === "string" && ID_RE.test(value) && ID_RE.test(resolvedModel) && !out.some((o) => o.value === value)) out.push({ value, model: resolvedModel });
    if (out.length >= MAX_CHOICES) break;
  }
  return out;
}
