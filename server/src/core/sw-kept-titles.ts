/* sw-kept-titles.ts — the titles last read, so that a Shipwright 2.0 change that cannot be read keeps its name. In memory only. */
const MAX_TITLES = 500;
const knownTitles = new Map<string, string>();

/** `named`: what the export calls the change now, its id where it names none. */
export function keptTitle(projectPath: string, change: { id: string; unavailable?: string | null }, named: string): string {
  const key = `${projectPath}\0${change.id}`;
  if (!projectPath) return named;
  // A readable change without a title is its id again; only one that cannot be read keeps what it was called.
  if (named === change.id) return change.unavailable ? (knownTitles.get(key) ?? named) : named;
  knownTitles.delete(key);
  knownTitles.set(key, named);
  if (knownTitles.size > MAX_TITLES) knownTitles.delete(knownTitles.keys().next().value as string);
  return named;
}
