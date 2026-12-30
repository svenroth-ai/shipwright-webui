/*
 * sw-spec-reader.ts — the text of one Shipwright 2.0 change for its task page,
 * from the document command. It keeps nothing of its own: the last result and
 * why the latest read failed come from core/sw-documents.ts, which answers at
 * once and refreshes behind the answer.
 */

import { getSharedSwDocuments, type SwDocuments } from "./sw-documents.js";

export interface SwSpec {
  /** Null when the catalogue has no text for the change, or the command failed. */
  body: string | null;
  error?: string;
}

export interface SwSpecReader {
  /** `value` is null until the first read has finished; `done` settles with the running read. */
  read(projectPath: string, changeId: string): { value: SwSpec | null; done: Promise<SwSpec> };
}

export function createSwSpecReader(opts: { documents?: SwDocuments } = {}): SwSpecReader {
  return {
    read(projectPath, changeId) {
      const documents = opts.documents ?? getSharedSwDocuments();
      const id = `change:${changeId}`;
      // A failure is kept a minute: the task page asks every few seconds.
      const done = documents.text(projectPath, id, true).then(
        (body): SwSpec => ({ ...(documents.peek(projectPath, id) ?? {}), body }),
        (err: unknown): SwSpec => ({
          body: null,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
        }),
      );
      return { value: documents.peek(projectPath, id), done };
    },
  };
}
