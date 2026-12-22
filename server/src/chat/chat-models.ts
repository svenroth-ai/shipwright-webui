/*
 * chat-models.ts — which model each alias of the model menu is right now (FR-01.86).
 *
 * Pure. The answer to the `initialize` request lists `models`: for every alias (`opus`, `sonnet`, ...) the full
 * id it resolves to. ONLY those two strings (and the entry's display name, when plain) are read, strictly checked and clipped; the menu names family and
 * version from them, the way the pill does, so no list of versions lives in the code.
 */
import type { ChatModelChoice } from "./chat-types.js";

const MAX_CHOICES = 12;
/** The CLI's own display name of an entry: short, plain words and digits only. */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 .()-]{0,39}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,79}$/;

export function readModels(response: unknown): ChatModelChoice[] | null {
  const raw = typeof response === "object" && response !== null ? (response as Record<string, unknown>).models : undefined;
  if (!Array.isArray(raw)) return null;
  const out: ChatModelChoice[] = [];
  for (const m of raw.slice(0, 100)) {
    if (typeof m !== "object" || m === null) continue;
    const { value, resolvedModel, displayName } = m as Record<string, unknown>;
    if (typeof value === "string" && typeof resolvedModel === "string" && ID_RE.test(value) && ID_RE.test(resolvedModel) && !out.some((o) => o.value === value)) out.push({ value, model: resolvedModel, ...(typeof displayName === "string" && NAME_RE.test(displayName) ? { name: displayName } : {}) });
    if (out.length >= MAX_CHOICES) break;
  }
  return out;
}
