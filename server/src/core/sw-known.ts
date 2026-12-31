/*
 * sw-known.ts — the change as the operator was shown it, without reading, so
 * that "Resume" can answer at once. What was kept from before the server start,
 * or is older than a failed read, is not judged on: then a read is waited for.
 */
import type { SwChangeDetail, SwChangeReader } from "./sw-change-reader.js";
import type { SwStatusFreshness, SwStatusReader } from "./sw-status-reader.js";

/** The Inbox shows the project's status, the task page the change. */
export function swKnownChange(
  status: SwStatusReader & Partial<SwStatusFreshness>,
  changes: Partial<Pick<SwChangeReader, "peek" | "kept">>,
  projectPath: string,
  changeId: string,
  fromInbox: boolean,
): SwChangeDetail | null {
  const snapshot = status.read(projectPath);
  const listed = status.kept?.(projectPath) ? undefined : snapshot.status?.changes.find((c) => c.id === changeId);
  const detail = fromInbox ? null : (changes.peek?.(projectPath, changeId) ?? null);
  if (detail && !changes.kept?.(projectPath, changeId)) return detail;
  return (listed as unknown as SwChangeDetail | undefined) ?? null;
}
