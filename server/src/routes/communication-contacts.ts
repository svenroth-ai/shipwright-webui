/** Use the same names in the permission editor and at the point of approval. */
export function communicationContacts(assistants: Record<string, { name: string; status?: string }>, sender: string) {
  const available = Object.entries(assistants).filter(([id, a]) => id !== sender && a.status !== "archived");
  const names = new Set<string>();
  const repeated = new Set<string>();
  const key = (name: string) => name.trim().normalize().toLowerCase();
  for (const [, { name }] of available) {
    const normalized = key(name);
    if (names.has(normalized)) repeated.add(normalized);
    names.add(normalized);
  }
  return new Map(available.map(([id, a]) => [id, repeated.has(key(a.name)) ? a.name + " (" + id + ")" : a.name]));
}
