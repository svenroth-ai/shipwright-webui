/*
 * sw-spec-reader.ts — the text of one Shipwright 2.0 change for its task page,
 * from the document command. The last result (or why it failed) is kept and
 * answered at once; an older one than a minute is refreshed behind it, so the
 * text never drops out of the page while the command runs again.
 */

import { getSharedSwDocuments, type SwDocuments } from "./sw-documents.js";
import { SW_STATUS_TTL_MS } from "./sw-status-reader.js";

const MAX_ENTRIES = 100;

export interface SwSpec {
  /** Null when the catalogue has no text for the change, or the command failed. */
  body: string | null;
  error?: string;
}

export interface SwSpecReader {
  /** `value` is null until the first read has finished; `done` settles with the running read. */
  read(projectPath: string, changeId: string): { value: SwSpec | null; done: Promise<SwSpec> };
}

export function createSwSpecReader(opts: { documents?: SwDocuments; now?: () => number } = {}): SwSpecReader {
  const now = opts.now ?? Date.now;
  type Entry = { value: SwSpec | null; done: Promise<SwSpec> | null; finishedAt: number };
  const entries = new Map<string, Entry>();

  const load = async (projectPath: string, changeId: string, previous: SwSpec | null): Promise<SwSpec> => {
    try {
      const documents = opts.documents ?? getSharedSwDocuments();
      return { body: await documents.text(projectPath, `change:${changeId}`) };
    } catch (err) {
      const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      return { body: previous?.body ?? null, error };
    }
  };

  return {
    read(projectPath, changeId) {
      const key = `${projectPath}\n${changeId}`;
      let entry = entries.get(key);
      if (!entry) {
        const oldest = [...entries].find(([, e]) => !e.done)?.[0];
        if (entries.size >= MAX_ENTRIES && oldest) entries.delete(oldest);
        entry = { value: null, done: null, finishedAt: 0 };
        entries.set(key, entry);
      }
      const current = entry;
      if (!current.done && (current.value === null || now() >= current.finishedAt + SW_STATUS_TTL_MS)) {
        current.done = load(projectPath, changeId, current.value).then((value) => {
          current.value = value;
          current.finishedAt = now();
          current.done = null;
          return value;
        });
      }
      return { value: current.value, done: current.done ?? Promise.resolve(current.value as SwSpec) };
    },
  };
}
