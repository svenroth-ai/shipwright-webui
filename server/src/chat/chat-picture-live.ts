/*
 * chat-picture-live.ts — the reducer's sink for pictures (FR-01.86). The result patch goes out first; the copy runs after it
 * and a second patch sets `sent` / `resultPictures`. Kept beside the session (a WeakMap), so the session itself knows nothing
 * about files.
 */
import type { PictureJob } from "./chat-picture-calls.js";
import { resolvePictures } from "./chat-picture-resolve.js";
import type { PictureDeps } from "./chat-pictures.js";
import type { ChatSession } from "./chat-session.js";

type Sink = (jobs: PictureJob[]) => void;
const sinks = new WeakMap<ChatSession, Sink>();

export function bindPictureSink(session: ChatSession, deps: Partial<PictureDeps>): void {
  const { getTask, picturesDir } = deps;
  if (!getTask || !picturesDir) return;
  sinks.set(session, (jobs) => {
    const uuid = session.boundSessionId;
    if (uuid === null) return;
    void resolvePictures({ getTask, picturesDir }, session.taskId, uuid, jobs)
      .then((patches) => { for (const p of patches) session.patch(p.itemId, p.patch); })
      .catch(() => undefined);
  });
}

export function takePictures(session: ChatSession, jobs: PictureJob[]): void {
  if (jobs.length > 0) sinks.get(session)?.(jobs);
}
