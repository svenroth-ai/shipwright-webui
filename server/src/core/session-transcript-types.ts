/*
 * The shapes `SessionWatcher.readChunk` answers with. Split out of
 * `session-watcher.ts` (file-size limit).
 */

import type { JsonlLocation } from "./session-watcher.js";

export interface TranscriptChunk {
  fingerprint: string;
  size: number;
  fromByte: number;
  toByte: number;
  content: string;
  /** Set only when the bound cut the answer to the end of the file. */
  tail?: boolean;
}

/**
 * `location` is REQUIRED on `ok` — deliberately, so every construction site
 * (including test mocks) has to supply a real one. An optional field would let
 * a consumer keep a silent `?? findByUuid()` fallback and re-grow the second
 * walk this shape exists to remove. `rotated` carries none: no caller wants it.
 */
export type TranscriptReadResult =
  | { status: "missing" }
  | { status: "rotated"; currentFingerprint: string }
  | { status: "ok"; chunk: TranscriptChunk; location: JsonlLocation };
