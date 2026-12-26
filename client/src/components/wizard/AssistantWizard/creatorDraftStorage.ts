type StoredDraft = { revision?: number; text: string };
const PREFIX = "shipwright.creator.unsent:";
export function readCreatorUnsent(scope: string): StoredDraft {
  try {
    const raw = sessionStorage.getItem(PREFIX + scope);
    if (!raw) return { text: "" };
    const value = JSON.parse(raw);
    return typeof value?.text === "string" && value.text.length <= 1800 && (value.revision === undefined || Number.isSafeInteger(value.revision)) ? value : { text: "" };
  } catch { return { text: "" }; }
}
export function storeCreatorUnsent(scope: string, text: string, revision?: number): void {
  try {
    if (text) sessionStorage.setItem(PREFIX + scope, JSON.stringify({ revision, text: text.slice(0, 1800) }));
    else sessionStorage.removeItem(PREFIX + scope);
  } catch { /* storage may be disabled; the mounted composer still retains its text */ }
}
