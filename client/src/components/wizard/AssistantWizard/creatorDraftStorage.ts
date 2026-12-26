type StoredDraft = { revision?: number; submitted?: boolean; text: string };
const PREFIX = "shipwright.creator.unsent:";
export function readCreatorUnsent(scope: string): StoredDraft {
  try {
    const raw = sessionStorage.getItem(PREFIX + scope);
    if (!raw) return { text: "" };
    const value = JSON.parse(raw);
    return typeof value?.text === "string" && value.text.length <= 1800 && (value.revision === undefined || Number.isSafeInteger(value.revision)) ? value : { text: "" };
  } catch { return { text: "" }; }
}
export function storeCreatorUnsent(scope: string, text: string, revision?: number, submitted?: boolean): void {
  try {
    if (text) {
      const existing = readCreatorUnsent(scope);
      const pending = submitted || (existing.submitted === true && existing.text === text);
      sessionStorage.setItem(PREFIX + scope, JSON.stringify({ revision: pending && !submitted ? existing.revision : revision, submitted: pending, text: text.slice(0, 1800) }));
    }
    else sessionStorage.removeItem(PREFIX + scope);
  } catch { /* storage may be disabled; the mounted composer still retains its text */ }
}
