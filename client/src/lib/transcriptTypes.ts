/*
 * Wire shapes of GET /api/external/tasks/:id/transcript. Re-exported by
 * `externalApi.ts`; mirrors `server/src/core/session-transcript-types.ts`
 * (no cross-package import, DO-NOT #7).
 */

import type { ExternalTask } from "./externalApi";

export interface TranscriptChunk {
  fingerprint: string;
  size: number;
  fromByte: number;
  toByte: number;
  content: string;
  /** Set when `tailBytes` cut the answer to the end of the file. */
  tail?: boolean;
}

export type TranscriptResponse =
  | { status: "ok"; chunk: TranscriptChunk; task: ExternalTask }
  | { status: "missing"; task: ExternalTask }
  | { status: "rotated"; task: ExternalTask; currentFingerprint: string };
