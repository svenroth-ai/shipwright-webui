import { normalizeLine } from "../external/org/proposed-grammar.js";

/** Use the same names in the permission editor and at the point of approval. */
export function communicationContacts(assistants: Record<string, { name: string; status?: string }>, sender: string) {
  // Match the chat question: all names can cause ambiguity, even the sender's.
  const entries = Object.entries(assistants).map(([id, a]) => ({ id, name: normalizeLine(a.name), status: a.status }));
  const names = new Set<string>();
  const repeated = new Set<string>();
  const key = (name: string) => name.normalize().toLowerCase();
  for (const { name } of entries) {
    const normalized = key(name);
    if (names.has(normalized)) repeated.add(normalized);
    names.add(normalized);
  }
  return new Map(entries.filter(({ id, status }) => id !== sender && status !== "archived")
    .map(({ id, name }) => [id, !name ? id : repeated.has(key(name)) ? name + " (" + id + ")" : name]));
}
